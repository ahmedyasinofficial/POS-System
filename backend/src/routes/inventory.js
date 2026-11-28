'use strict';

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query, withTransaction } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// ── GET /inventory/history ────────────────────────────────────────────────────
// Query params: ?product_id=  &change_type=restock|sale|adjustment
//               &from=ISO  &to=ISO  &limit=100  &offset=0
router.get('/history', async (req, res) => {
  try {
    const conditions = [];
    const params = [];

    if (req.query.product_id) {
      params.push(req.query.product_id);
      conditions.push(`sh.product_id = $${params.length}`);
    }

    if (req.query.change_type) {
      params.push(req.query.change_type);
      conditions.push(`sh.change_type = $${params.length}`);
    }

    if (req.query.from) {
      params.push(req.query.from);
      conditions.push(`sh.created_at >= $${params.length}`);
    }

    if (req.query.to) {
      params.push(req.query.to);
      conditions.push(`sh.created_at <= $${params.length}`);
    }

    const limit  = Math.min(parseInt(req.query.limit  || '200'), 1000);
    const offset = parseInt(req.query.offset || '0');
    params.push(limit, offset);

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await query(
      `SELECT sh.*,
              p.name AS product_name
         FROM stock_history sh
    LEFT JOIN products p ON p.id = sh.product_id
        ${where}
        ORDER BY sh.created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return res.json(result.rows);
  } catch (err) {
    console.error('[GET /inventory/history]', err.message);
    return res.status(500).json({ error: 'Failed to fetch stock history.' });
  }
});

// ── POST /inventory/restock ───────────────────────────────────────────────────
// Adds stock to a product and records the history entry.
// Stock quantities are deltas (append-only ledger), not absolute overwrites.
router.post('/restock', requireRole('admin'), async (req, res) => {
  const {
    product_id, quantity, notes,
    updated_by_device_id,
  } = req.body || {};

  if (!product_id) return res.status(400).json({ error: 'product_id is required.' });
  const qty = parseInt(quantity);
  if (!qty || qty <= 0) return res.status(400).json({ error: 'quantity must be a positive integer.' });

  try {
    const result = await withTransaction(async (client) => {
      // Update product stock
      const { rows: [product] } = await client.query(
        `UPDATE products
            SET stock_qty = stock_qty + $1, updated_at = NOW()
          WHERE id = $2 AND deleted_at IS NULL
          RETURNING *`,
        [qty, product_id]
      );

      if (!product) throw Object.assign(new Error('Product not found.'), { status: 404 });

      // Record history entry
      const { rows: [history] } = await client.query(
        `INSERT INTO stock_history
           (id, clinic_id, product_id, change_type, quantity_delta, notes,
            staff_id, staff_name_snapshot, updated_by_device_id)
         VALUES ($1,$2,$3,'restock',$4,$5,$6,$7,$8)
         RETURNING *`,
        [
          uuidv4(),
          req.user.clinic_id || null,
          product_id,
          qty,
          notes || null,
          req.user.id,
          req.user.name,
          updated_by_device_id || null,
        ]
      );

      return { product, history };
    });

    return res.status(201).json(result);
  } catch (err) {
    console.error('[POST /inventory/restock]', err.message);
    const status = err.status || 500;
    return res.status(status).json({ error: err.message || 'Failed to restock.' });
  }
});

// ── POST /inventory/adjustment ────────────────────────────────────────────────
// Manual stock adjustment (positive or negative delta), admin only.
router.post('/adjustment', requireRole('admin'), async (req, res) => {
  const {
    product_id, quantity_delta, notes,
    updated_by_device_id,
  } = req.body || {};

  if (!product_id) return res.status(400).json({ error: 'product_id is required.' });
  const delta = parseInt(quantity_delta);
  if (delta === undefined || isNaN(delta)) {
    return res.status(400).json({ error: 'quantity_delta must be an integer.' });
  }

  try {
    const result = await withTransaction(async (client) => {
      const { rows: [product] } = await client.query(
        `UPDATE products
            SET stock_qty = GREATEST(stock_qty + $1, 0), updated_at = NOW()
          WHERE id = $2 AND deleted_at IS NULL
          RETURNING *`,
        [delta, product_id]
      );

      if (!product) throw Object.assign(new Error('Product not found.'), { status: 404 });

      const { rows: [history] } = await client.query(
        `INSERT INTO stock_history
           (id, clinic_id, product_id, change_type, quantity_delta, notes,
            staff_id, staff_name_snapshot, updated_by_device_id)
         VALUES ($1,$2,$3,'adjustment',$4,$5,$6,$7,$8)
         RETURNING *`,
        [
          uuidv4(),
          req.user.clinic_id || null,
          product_id,
          delta,
          notes || 'Manual adjustment',
          req.user.id,
          req.user.name,
          updated_by_device_id || null,
        ]
      );

      return { product, history };
    });

    return res.status(201).json(result);
  } catch (err) {
    console.error('[POST /inventory/adjustment]', err.message);
    const status = err.status || 500;
    return res.status(status).json({ error: err.message || 'Failed to apply adjustment.' });
  }
});

module.exports = router;
