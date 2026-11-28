'use strict';

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// All product routes require a valid JWT
router.use(requireAuth);

// ── GET /products ─────────────────────────────────────────────────────────────
// Query params: ?applies_to=clinic|store|both  &category=medicine  &low_stock=1  &expiring_days=30
router.get('/', async (req, res) => {
  try {
    const conditions = ['deleted_at IS NULL'];
    const params = [];

    if (req.query.applies_to) {
      params.push(req.query.applies_to);
      conditions.push(`(applies_to = $${params.length} OR applies_to = 'both')`);
    }

    if (req.query.category) {
      params.push(req.query.category);
      conditions.push(`category = $${params.length}`);
    }

    if (req.query.low_stock) {
      params.push(parseInt(req.query.low_stock_threshold || '10'));
      conditions.push(`stock_qty <= $${params.length}`);
    }

    if (req.query.expiring_days) {
      params.push(parseInt(req.query.expiring_days));
      conditions.push(
        `expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + ($${params.length} || ' days')::INTERVAL`
      );
    }

    const where = conditions.join(' AND ');
    const result = await query(
      `SELECT id, clinic_id, name, category, price, cost_price,
              stock_qty, expiry_date, applies_to,
              updated_by_device_id, created_at, updated_at
         FROM products
        WHERE ${where}
        ORDER BY name ASC`,
      params
    );

    return res.json(result.rows);
  } catch (err) {
    console.error('[GET /products]', err.message);
    return res.status(500).json({ error: 'Failed to fetch products.' });
  }
});

// ── POST /products ────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const {
    id,           // optional — allow client to supply a deterministic UUID for sync
    name, category, price, cost_price, stock_qty,
    expiry_date, applies_to, updated_by_device_id,
  } = req.body || {};

  if (!name) return res.status(400).json({ error: 'Product name is required.' });

  try {
    const productId = id || uuidv4();
    const result = await query(
      `INSERT INTO products
         (id, clinic_id, name, category, price, cost_price, stock_qty,
          expiry_date, applies_to, updated_by_device_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         name                 = EXCLUDED.name,
         category             = EXCLUDED.category,
         price                = EXCLUDED.price,
         cost_price           = EXCLUDED.cost_price,
         stock_qty            = EXCLUDED.stock_qty,
         expiry_date          = EXCLUDED.expiry_date,
         applies_to           = EXCLUDED.applies_to,
         updated_by_device_id = EXCLUDED.updated_by_device_id,
         updated_at           = NOW()
       RETURNING *`,
      [
        productId,
        req.user.clinic_id || null,
        name,
        category || 'general',
        parseFloat(price) || 0,
        parseFloat(cost_price) || 0,
        parseInt(stock_qty) || 0,
        expiry_date || null,
        applies_to || 'both',
        updated_by_device_id || null,
      ]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('[POST /products]', err.message);
    return res.status(500).json({ error: 'Failed to create product.' });
  }
});

// ── GET /products/:id ─────────────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const result = await query(
      `SELECT * FROM products WHERE id = $1 AND deleted_at IS NULL`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Product not found.' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('[GET /products/:id]', err.message);
    return res.status(500).json({ error: 'Failed to fetch product.' });
  }
});

// ── PATCH /products/:id ───────────────────────────────────────────────────────
// Last-write-wins: only applies the update if the incoming updated_at is newer
// than the stored one (or if no stored updated_at exists).
router.patch('/:id', async (req, res) => {
  const allowed = [
    'name', 'category', 'price', 'cost_price', 'stock_qty',
    'expiry_date', 'applies_to', 'updated_by_device_id',
  ];

  const fields = [];
  const values = [];

  for (const key of allowed) {
    if (key in req.body) {
      values.push(req.body[key]);
      fields.push(`${key} = $${values.length}`);
    }
  }

  if (fields.length === 0) {
    return res.status(400).json({ error: 'No valid fields to update.' });
  }

  // Conflict guard — only apply if incoming is newer
  const incomingUpdatedAt = req.body.updated_at;
  if (incomingUpdatedAt) {
    values.push(incomingUpdatedAt);
    const guard = `AND (updated_at IS NULL OR updated_at <= $${values.length})`;
    values.push(req.params.id);
    const sql = `UPDATE products SET ${fields.join(', ')}, updated_at = NOW()
                  WHERE id = $${values.length} AND deleted_at IS NULL ${guard}
                  RETURNING *`;
    try {
      const result = await query(sql, values);
      if (!result.rows[0]) {
        // Either not found or update was skipped due to conflict
        const check = await query(
          `SELECT id FROM products WHERE id = $1 AND deleted_at IS NULL`,
          [req.params.id]
        );
        if (!check.rows[0]) return res.status(404).json({ error: 'Product not found.' });
        // Record exists but remote is newer — return current state
        const current = await query(`SELECT * FROM products WHERE id = $1`, [req.params.id]);
        return res.json({ conflict: true, current: current.rows[0] });
      }
      return res.json(result.rows[0]);
    } catch (err) {
      console.error('[PATCH /products/:id]', err.message);
      return res.status(500).json({ error: 'Failed to update product.' });
    }
  }

  // No conflict guard — straightforward update
  values.push(req.params.id);
  const sql = `UPDATE products SET ${fields.join(', ')}, updated_at = NOW()
                WHERE id = $${values.length} AND deleted_at IS NULL
                RETURNING *`;
  try {
    const result = await query(sql, values);
    if (!result.rows[0]) return res.status(404).json({ error: 'Product not found.' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('[PATCH /products/:id]', err.message);
    return res.status(500).json({ error: 'Failed to update product.' });
  }
});

// ── DELETE /products/:id (soft delete, admin only) ────────────────────────────
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const result = await query(
      `UPDATE products SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Product not found.' });
    return res.json({ message: 'Product deleted.', id: result.rows[0].id });
  } catch (err) {
    console.error('[DELETE /products/:id]', err.message);
    return res.status(500).json({ error: 'Failed to delete product.' });
  }
});

module.exports = router;
