'use strict';

/**
 * Sync routes — the heart of offline-first operation.
 *
 * POST /sync/push
 *   Device sends an array of "change records" (its local queue).
 *   The server applies each with conflict resolution and returns results.
 *
 * GET  /sync/pull?since=ISO&device_id=xxx
 *   Device requests everything that changed server-side since its last pull.
 *   Returns records grouped by entity type.
 */

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query, withTransaction } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// ─────────────────────────────────────────────────────────────────────────────
// Supported entity types and their table names
// ─────────────────────────────────────────────────────────────────────────────
const ENTITY_TABLES = {
  products:           'products',
  clients:            'clients',
  pets:               'pets',
  sales:              'sales',
  sale_items:         'sale_items',
  prescriptions:      'prescriptions',
  whatsapp_templates: 'whatsapp_templates',
  stock_history:      'stock_history',
};

// ─────────────────────────────────────────────────────────────────────────────
// POST /sync/push
// Body: { device_id: string, changes: SyncChange[] }
//
// SyncChange: {
//   entity_type: string,
//   entity_id:   uuid,
//   operation:   'create' | 'update' | 'delete',
//   payload:     object,      // full record data
//   updated_at:  ISO string,  // client-side timestamp for conflict detection
// }
// ─────────────────────────────────────────────────────────────────────────────
router.post('/push', async (req, res) => {
  const { device_id, changes = [] } = req.body || {};

  if (!device_id) return res.status(400).json({ error: 'device_id is required.' });
  if (!Array.isArray(changes) || changes.length === 0) {
    return res.json({ applied: 0, results: [] });
  }

  const results = [];

  for (const change of changes) {
    const { entity_type, entity_id, operation, payload, updated_at: clientUpdatedAt } = change;

    if (!ENTITY_TABLES[entity_type]) {
      results.push({ entity_id, status: 'error', reason: `Unknown entity_type: ${entity_type}` });
      continue;
    }

    try {
      let outcome;

      // ── stock_history is append-only (delta ledger) ───────────────────────
      if (entity_type === 'stock_history') {
        outcome = await applyStockHistoryEntry(payload, device_id, req.user);
        results.push({ entity_id: outcome.id, status: 'applied', entity_type });
        continue;
      }

      // ── sale_items are append-only ────────────────────────────────────────
      if (entity_type === 'sale_items') {
        outcome = await applySaleItemEntry(payload, device_id);
        results.push({ entity_id: outcome.id, status: 'applied', entity_type });
        continue;
      }

      // ── All other entities: last-write-wins on updated_at ─────────────────
      if (operation === 'delete') {
        outcome = await applyDelete(entity_type, entity_id, clientUpdatedAt, device_id);
      } else {
        // create or update → upsert with conflict check
        outcome = await applyUpsert(entity_type, entity_id, payload, clientUpdatedAt, device_id, req.user);
      }

      results.push({
        entity_id,
        entity_type,
        status: outcome.conflict ? 'conflict' : 'applied',
        current: outcome.conflict ? outcome.current : undefined,
      });

      // Log to sync_log
      await query(
        `INSERT INTO sync_log
           (id, device_id, entity_type, entity_id, operation, payload, status, synced_at)
         VALUES ($1,$2,$3,$4,$5,$6,'synced',NOW())`,
        [
          uuidv4(), device_id, entity_type, entity_id,
          operation, JSON.stringify(payload),
        ]
      );

    } catch (err) {
      console.error(`[sync/push] ${entity_type}/${entity_id}:`, err.message);
      results.push({ entity_id, entity_type, status: 'error', reason: err.message });

      // Log failure
      await query(
        `INSERT INTO sync_log
           (id, device_id, entity_type, entity_id, operation, payload, status, error_text)
         VALUES ($1,$2,$3,$4,$5,$6,'failed',$7)`,
        [
          uuidv4(), device_id, entity_type, entity_id,
          operation, JSON.stringify(payload), err.message,
        ]
      ).catch(() => {}); // best-effort
    }
  }

  const applied = results.filter((r) => r.status === 'applied').length;
  return res.json({ applied, total: changes.length, results });
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /sync/pull?since=ISO&device_id=xxx
// Returns all records across all entity types that were updated after `since`.
// ─────────────────────────────────────────────────────────────────────────────
router.get('/pull', async (req, res) => {
  const { since, device_id } = req.query;

  if (!since) return res.status(400).json({ error: 'since (ISO timestamp) is required.' });
  if (!device_id) return res.status(400).json({ error: 'device_id is required.' });

  try {
    const sinceDate = new Date(since);
    if (isNaN(sinceDate.getTime())) {
      return res.status(400).json({ error: 'since must be a valid ISO timestamp.' });
    }

    const clinicFilter = req.user.clinic_id
      ? `AND clinic_id = '${req.user.clinic_id}'`
      : '';

    // Fetch changed rows from each entity table in parallel
    // We exclude rows that originated from this device (no echo)
    const [
      products,
      clients,
      pets,
      sales,
      saleItems,
      prescriptions,
      waTemplates,
      stockHistory,
    ] = await Promise.all([

      query(
        `SELECT * FROM products
          WHERE updated_at > $1
            AND (updated_by_device_id IS NULL OR updated_by_device_id != $2)
            ${clinicFilter}
          ORDER BY updated_at ASC`,
        [sinceDate, device_id]
      ),

      query(
        `SELECT * FROM clients
          WHERE updated_at > $1
            AND (updated_by_device_id IS NULL OR updated_by_device_id != $2)
            ${clinicFilter}
          ORDER BY updated_at ASC`,
        [sinceDate, device_id]
      ),

      query(
        `SELECT * FROM pets
          WHERE updated_at > $1
            AND (updated_by_device_id IS NULL OR updated_by_device_id != $2)
            ${clinicFilter}
          ORDER BY updated_at ASC`,
        [sinceDate, device_id]
      ),

      query(
        `SELECT * FROM sales
          WHERE updated_at > $1
            AND (updated_by_device_id IS NULL OR updated_by_device_id != $2)
            ${clinicFilter}
          ORDER BY updated_at ASC`,
        [sinceDate, device_id]
      ),

      // sale_items: join to sales for the clinic filter
      query(
        `SELECT si.* FROM sale_items si
          JOIN sales s ON s.id = si.sale_id
          WHERE si.created_at > $1
            AND s.deleted_at IS NULL
            ${clinicFilter.replace('AND clinic_id', 'AND s.clinic_id')}
          ORDER BY si.created_at ASC`,
        [sinceDate]
      ),

      query(
        `SELECT * FROM prescriptions
          WHERE updated_at > $1
            AND (updated_by_device_id IS NULL OR updated_by_device_id != $2)
            ${clinicFilter}
          ORDER BY updated_at ASC`,
        [sinceDate, device_id]
      ),

      query(
        `SELECT * FROM whatsapp_templates
          WHERE updated_at > $1
            AND (updated_by_device_id IS NULL OR updated_by_device_id != $2)
            ${clinicFilter}
          ORDER BY updated_at ASC`,
        [sinceDate, device_id]
      ),

      // stock_history: append-only, pull everything newer
      query(
        `SELECT * FROM stock_history
          WHERE created_at > $1
            AND (updated_by_device_id IS NULL OR updated_by_device_id != $2)
            ${clinicFilter}
          ORDER BY created_at ASC`,
        [sinceDate, device_id]
      ),
    ]);

    return res.json({
      pulled_at: new Date().toISOString(),
      since,
      data: {
        products:           products.rows,
        clients:            clients.rows,
        pets:               pets.rows,
        sales:              sales.rows,
        sale_items:         saleItems.rows,
        prescriptions:      prescriptions.rows,
        whatsapp_templates: waTemplates.rows,
        stock_history:      stockHistory.rows,
      },
    });
  } catch (err) {
    console.error('[GET /sync/pull]', err.message);
    return res.status(500).json({ error: 'Sync pull failed.' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Helper: generic upsert with last-write-wins conflict resolution
// ─────────────────────────────────────────────────────────────────────────────
async function applyUpsert(entityType, entityId, payload, clientUpdatedAt, deviceId, user) {
  const table = ENTITY_TABLES[entityType];

  // Check if a newer version already exists on the server
  if (clientUpdatedAt) {
    const check = await query(
      `SELECT id, updated_at FROM ${table} WHERE id = $1`,
      [entityId]
    );

    if (check.rows[0]) {
      const serverUpdatedAt = check.rows[0].updated_at;
      const clientTs = new Date(clientUpdatedAt);
      const serverTs = new Date(serverUpdatedAt);

      if (serverTs > clientTs) {
        // Server wins — return current server record
        const current = await query(`SELECT * FROM ${table} WHERE id = $1`, [entityId]);
        return { conflict: true, current: current.rows[0] };
      }
    }
  }

  // Build a safe upsert using only the payload keys
  // We whitelist known safe columns to prevent SQL injection
  const SAFE_COLUMNS = getSafeColumns(entityType);
  const filteredPayload = {};
  for (const col of SAFE_COLUMNS) {
    if (col in payload) filteredPayload[col] = payload[col];
  }

  filteredPayload.id = entityId;
  filteredPayload.updated_by_device_id = deviceId;
  if (user.clinic_id && !filteredPayload.clinic_id) {
    filteredPayload.clinic_id = user.clinic_id;
  }

  const columns = Object.keys(filteredPayload);
  const values  = Object.values(filteredPayload);
  const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
  const updateSet = columns
    .filter((c) => c !== 'id')
    .map((c, i) => `${c} = EXCLUDED.${c}`)
    .join(', ');

  const sql = `
    INSERT INTO ${table} (${columns.join(', ')})
    VALUES (${placeholders})
    ON CONFLICT (id) DO UPDATE SET ${updateSet}, updated_at = NOW()
    RETURNING *
  `;

  const result = await query(sql, values);
  return { conflict: false, row: result.rows[0] };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: soft delete with conflict guard
// ─────────────────────────────────────────────────────────────────────────────
async function applyDelete(entityType, entityId, clientUpdatedAt, deviceId) {
  const table = ENTITY_TABLES[entityType];
  if (!table) throw new Error(`Unknown entity type: ${entityType}`);

  // stock_history and sale_items are append-only — cannot be deleted via sync
  if (['stock_history', 'sale_items'].includes(entityType)) {
    return { conflict: false };
  }

  await query(
    `UPDATE ${table}
        SET deleted_at = NOW(), updated_by_device_id = $1
      WHERE id = $2 AND deleted_at IS NULL`,
    [deviceId, entityId]
  );

  return { conflict: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: append stock_history entry and reconcile product.stock_qty
// ─────────────────────────────────────────────────────────────────────────────
async function applyStockHistoryEntry(payload, deviceId, user) {
  return withTransaction(async (client) => {
    const id = payload.id || uuidv4();

    // Idempotent — skip if already applied
    const exists = await client.query(
      `SELECT id FROM stock_history WHERE id = $1`,
      [id]
    );
    if (exists.rows[0]) return exists.rows[0];

    const { rows: [entry] } = await client.query(
      `INSERT INTO stock_history
         (id, clinic_id, product_id, change_type, quantity_delta, notes,
          staff_id, staff_name_snapshot, updated_by_device_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        id,
        user.clinic_id || payload.clinic_id || null,
        payload.product_id,
        payload.change_type || 'adjustment',
        parseInt(payload.quantity_delta) || 0,
        payload.notes || null,
        payload.staff_id || user.id,
        payload.staff_name_snapshot || user.name,
        deviceId,
        payload.created_at || new Date().toISOString(),
      ]
    );

    // Recompute product stock from ledger (prevents drift)
    await client.query(
      `UPDATE products
          SET stock_qty = GREATEST(
                (SELECT COALESCE(SUM(quantity_delta), 0)
                   FROM stock_history
                  WHERE product_id = $1),
                0
              ),
              updated_at = NOW()
        WHERE id = $1`,
      [payload.product_id]
    );

    return entry;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: append sale_item (idempotent)
// ─────────────────────────────────────────────────────────────────────────────
async function applySaleItemEntry(payload, deviceId) {
  const id = payload.id || uuidv4();
  const { rows: [item] } = await query(
    `INSERT INTO sale_items
       (id, sale_id, product_id, product_name_snapshot, quantity, unit_price)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (id) DO NOTHING
     RETURNING *`,
    [
      id,
      payload.sale_id,
      payload.product_id || null,
      payload.product_name_snapshot || '',
      parseInt(payload.quantity) || 1,
      parseFloat(payload.unit_price) || 0,
    ]
  );
  return item || { id };
}

// ─────────────────────────────────────────────────────────────────────────────
// Whitelisted columns per entity (protects against payload injection)
// ─────────────────────────────────────────────────────────────────────────────
function getSafeColumns(entityType) {
  const MAP = {
    products: [
      'id', 'clinic_id', 'name', 'category', 'price', 'cost_price',
      'stock_qty', 'expiry_date', 'applies_to', 'updated_by_device_id',
      'created_at', 'deleted_at',
    ],
    clients: [
      'id', 'clinic_id', 'name', 'phone', 'notes',
      'updated_by_device_id', 'created_at', 'deleted_at',
    ],
    pets: [
      'id', 'clinic_id', 'client_id', 'name', 'species', 'breed', 'age',
      'notes', 'updated_by_device_id', 'created_at', 'deleted_at',
    ],
    sales: [
      'id', 'clinic_id', 'owner_name', 'patient_name', 'patient_number',
      'client_id', 'subtotal', 'discount', 'delivery_charge', 'extra_charges',
      'total', 'amount_paid', 'amount_outstanding', 'payment_method',
      'split_details', 'status', 'staff_id', 'staff_name_snapshot',
      'updated_by_device_id', 'created_at', 'deleted_at',
    ],
    prescriptions: [
      'id', 'clinic_id', 'client_id', 'patient_info', 'service',
      'doctor_name', 'medications', 'document_ref',
      'updated_by_device_id', 'created_at', 'deleted_at',
    ],
    whatsapp_templates: [
      'id', 'clinic_id', 'name', 'body', 'type',
      'updated_by_device_id', 'created_at', 'deleted_at',
    ],
  };
  return MAP[entityType] || [];
}

module.exports = router;
