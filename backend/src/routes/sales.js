'use strict';

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query, withTransaction } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// ── GET /sales ────────────────────────────────────────────────────────────────
// Query params: ?status=paid|partial|unpaid  &from=ISO  &to=ISO  &limit=50  &offset=0
router.get('/', async (req, res) => {
  try {
    const conditions = ['s.deleted_at IS NULL'];
    const params = [];

    if (req.query.status) {
      params.push(req.query.status);
      conditions.push(`s.status = $${params.length}`);
    }

    if (req.query.from) {
      params.push(req.query.from);
      conditions.push(`s.created_at >= $${params.length}`);
    }

    if (req.query.to) {
      params.push(req.query.to);
      conditions.push(`s.created_at <= $${params.length}`);
    }

    const limit  = Math.min(parseInt(req.query.limit  || '100'), 500);
    const offset = parseInt(req.query.offset || '0');
    params.push(limit, offset);

    const where = conditions.join(' AND ');

    const salesResult = await query(
      `SELECT s.*,
              COALESCE(
                json_agg(
                  json_build_object(
                    'id', si.id,
                    'product_id', si.product_id,
                    'product_name_snapshot', si.product_name_snapshot,
                    'quantity', si.quantity,
                    'unit_price', si.unit_price,
                    'line_total', si.line_total
                  )
                ) FILTER (WHERE si.id IS NOT NULL),
                '[]'
              ) AS items
         FROM sales s
    LEFT JOIN sale_items si ON si.sale_id = s.id
        WHERE ${where}
        GROUP BY s.id
        ORDER BY s.created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return res.json(salesResult.rows);
  } catch (err) {
    console.error('[GET /sales]', err.message);
    return res.status(500).json({ error: 'Failed to fetch sales.' });
  }
});

// ── GET /sales/:id ────────────────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const saleResult = await query(
      `SELECT s.*,
              COALESCE(
                json_agg(
                  json_build_object(
                    'id', si.id,
                    'product_id', si.product_id,
                    'product_name_snapshot', si.product_name_snapshot,
                    'quantity', si.quantity,
                    'unit_price', si.unit_price,
                    'line_total', si.line_total
                  )
                ) FILTER (WHERE si.id IS NOT NULL),
                '[]'
              ) AS items
         FROM sales s
    LEFT JOIN sale_items si ON si.sale_id = s.id
        WHERE s.id = $1 AND s.deleted_at IS NULL
        GROUP BY s.id`,
      [req.params.id]
    );
    if (!saleResult.rows[0]) return res.status(404).json({ error: 'Sale not found.' });
    return res.json(saleResult.rows[0]);
  } catch (err) {
    console.error('[GET /sales/:id]', err.message);
    return res.status(500).json({ error: 'Failed to fetch sale.' });
  }
});

// ── POST /sales ───────────────────────────────────────────────────────────────
// Creates sale + line items + stock deduction + stock_history entries atomically.
router.post('/', async (req, res) => {
  const {
    id,
    owner_name, patient_name, patient_number, client_id,
    subtotal, discount, delivery_charge, extra_charges, total,
    amount_paid, amount_outstanding,
    payment_method, split_details, status,
    items = [],               // [{ product_id, product_name_snapshot, quantity, unit_price }]
    updated_by_device_id,
    created_at,               // allow client to supply timestamp (for sync)
  } = req.body || {};

  if (!items.length) return res.status(400).json({ error: 'Sale must have at least one item.' });

  try {
    const result = await withTransaction(async (client) => {
      const saleId = id || uuidv4();

      // Insert sale
      const { rows: [sale] } = await client.query(
        `INSERT INTO sales
           (id, clinic_id, owner_name, patient_name, patient_number, client_id,
            subtotal, discount, delivery_charge, extra_charges, total,
            amount_paid, amount_outstanding, payment_method, split_details,
            status, staff_id, staff_name_snapshot, updated_by_device_id, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
         ON CONFLICT (id) DO UPDATE SET
           status               = EXCLUDED.status,
           amount_paid          = EXCLUDED.amount_paid,
           amount_outstanding   = EXCLUDED.amount_outstanding,
           updated_by_device_id = EXCLUDED.updated_by_device_id,
           updated_at           = NOW()
         RETURNING *`,
        [
          saleId,
          req.user.clinic_id || null,
          owner_name || null, patient_name || null, patient_number || null,
          client_id || null,
          parseFloat(subtotal) || 0,
          parseFloat(discount) || 0,
          parseFloat(delivery_charge) || 0,
          parseFloat(extra_charges) || 0,
          parseFloat(total) || 0,
          parseFloat(amount_paid) || 0,
          parseFloat(amount_outstanding) || 0,
          payment_method || 'cash',
          split_details ? JSON.stringify(split_details) : null,
          status || 'paid',
          req.user.id,
          req.user.name,
          updated_by_device_id || null,
          created_at || new Date().toISOString(),
        ]
      );

      // Insert line items (only if this is a fresh insert, not an update)
      // Check if items already exist for this sale
      const { rows: existingItems } = await client.query(
        `SELECT COUNT(*) AS cnt FROM sale_items WHERE sale_id = $1`,
        [saleId]
      );

      if (parseInt(existingItems[0].cnt) === 0) {
        for (const item of items) {
          const itemId = item.id || uuidv4();
          await client.query(
            `INSERT INTO sale_items
               (id, sale_id, product_id, product_name_snapshot, quantity, unit_price)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (id) DO NOTHING`,
            [
              itemId,
              saleId,
              item.product_id || null,
              item.product_name_snapshot || item.name || '',
              parseInt(item.quantity) || 1,
              parseFloat(item.unit_price) || parseFloat(item.price) || 0,
            ]
          );

          // Deduct stock and record history
          if (item.product_id) {
            await client.query(
              `UPDATE products
                  SET stock_qty = GREATEST(stock_qty - $1, 0),
                      updated_at = NOW()
                WHERE id = $2 AND deleted_at IS NULL`,
              [parseInt(item.quantity) || 1, item.product_id]
            );

            await client.query(
              `INSERT INTO stock_history
                 (id, clinic_id, product_id, change_type, quantity_delta, notes,
                  staff_id, staff_name_snapshot, updated_by_device_id)
               VALUES ($1,$2,$3,'sale',$4,$5,$6,$7,$8)`,
              [
                uuidv4(),
                req.user.clinic_id || null,
                item.product_id,
                -(parseInt(item.quantity) || 1),
                `Sale ${saleId}`,
                req.user.id,
                req.user.name,
                updated_by_device_id || null,
              ]
            );
          }
        }
      }

      return sale;
    });

    return res.status(201).json(result);
  } catch (err) {
    console.error('[POST /sales]', err.message);
    return res.status(500).json({ error: 'Failed to create sale.' });
  }
});

// ── PATCH /sales/:id ──────────────────────────────────────────────────────────
// Only status / payment updates are allowed after creation.
router.patch('/:id', async (req, res) => {
  const allowed = ['status', 'amount_paid', 'amount_outstanding', 'updated_by_device_id'];
  const fields = [];
  const values = [];

  for (const key of allowed) {
    if (key in req.body) {
      values.push(req.body[key]);
      fields.push(`${key} = $${values.length}`);
    }
  }

  if (!fields.length) return res.status(400).json({ error: 'No valid fields to update.' });

  values.push(req.params.id);
  try {
    const result = await query(
      `UPDATE sales SET ${fields.join(', ')}, updated_at = NOW()
        WHERE id = $${values.length} AND deleted_at IS NULL
        RETURNING *`,
      values
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Sale not found.' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('[PATCH /sales/:id]', err.message);
    return res.status(500).json({ error: 'Failed to update sale.' });
  }
});

// ── DELETE /sales/:id (soft, admin only) ─────────────────────────────────────
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const result = await query(
      `UPDATE sales SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Sale not found.' });
    return res.json({ message: 'Sale deleted.', id: result.rows[0].id });
  } catch (err) {
    console.error('[DELETE /sales/:id]', err.message);
    return res.status(500).json({ error: 'Failed to delete sale.' });
  }
});

module.exports = router;
