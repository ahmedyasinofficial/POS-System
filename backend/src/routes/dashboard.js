'use strict';

const express = require('express');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// ── GET /dashboard/summary ────────────────────────────────────────────────────
// Returns the same KPIs that the desktop app shows on its dashboard screen.
// All monetary values are returned as numbers (not strings).
router.get('/summary', async (req, res) => {
  try {
    const clinicId = req.user.clinic_id;
    // clinic_id filter — if null (single-location) we fetch everything
    const clinicFilter = clinicId ? `AND clinic_id = '${clinicId}'` : '';

    // Run all queries in parallel for speed
    const [
      revenueTodayResult,
      revenueMonthResult,
      revenueAllTimeResult,
      salesTodayResult,
      outstandingResult,
      paymentBreakdownResult,
      stockAlertsResult,
      expiryAlertsResult,
      recentSalesResult,
      monthlySalesResult,
    ] = await Promise.all([

      // ── Today's revenue (paid + partial sales, amount_paid portion) ──────────
      query(
        `SELECT COALESCE(SUM(amount_paid), 0) AS value
           FROM sales
          WHERE deleted_at IS NULL
            AND status IN ('paid','partial')
            AND created_at >= CURRENT_DATE
            ${clinicFilter}`
      ),

      // ── This month's revenue ──────────────────────────────────────────────────
      query(
        `SELECT COALESCE(SUM(amount_paid), 0) AS value
           FROM sales
          WHERE deleted_at IS NULL
            AND status IN ('paid','partial')
            AND created_at >= date_trunc('month', CURRENT_DATE)
            ${clinicFilter}`
      ),

      // ── All-time revenue ──────────────────────────────────────────────────────
      query(
        `SELECT COALESCE(SUM(amount_paid), 0) AS value
           FROM sales
          WHERE deleted_at IS NULL
            AND status IN ('paid','partial')
            ${clinicFilter}`
      ),

      // ── Today's sale count ────────────────────────────────────────────────────
      query(
        `SELECT COUNT(*) AS value
           FROM sales
          WHERE deleted_at IS NULL
            AND created_at >= CURRENT_DATE
            ${clinicFilter}`
      ),

      // ── Total outstanding dues ────────────────────────────────────────────────
      query(
        `SELECT COALESCE(SUM(amount_outstanding), 0) AS value
           FROM sales
          WHERE deleted_at IS NULL
            AND status IN ('partial','unpaid')
            ${clinicFilter}`
      ),

      // ── Payment method breakdown (all time) ───────────────────────────────────
      query(
        `SELECT payment_method,
                COUNT(*)                     AS sale_count,
                COALESCE(SUM(amount_paid),0) AS total_paid
           FROM sales
          WHERE deleted_at IS NULL
            AND status IN ('paid','partial')
            ${clinicFilter}
          GROUP BY payment_method`
      ),

      // ── Low stock alerts ──────────────────────────────────────────────────────
      query(
        `SELECT id, name, category, stock_qty, applies_to
           FROM products
          WHERE deleted_at IS NULL
            AND stock_qty <= 10
            ${clinicFilter}
          ORDER BY stock_qty ASC
          LIMIT 50`
      ),

      // ── Expiry alerts (within 30 days or already expired) ────────────────────
      query(
        `SELECT id, name, category, stock_qty, expiry_date
           FROM products
          WHERE deleted_at IS NULL
            AND expiry_date IS NOT NULL
            AND expiry_date <= CURRENT_DATE + INTERVAL '30 days'
            ${clinicFilter}
          ORDER BY expiry_date ASC
          LIMIT 50`
      ),

      // ── Recent transactions (last 20) ─────────────────────────────────────────
      query(
        `SELECT id, owner_name, patient_name, total, amount_paid,
                amount_outstanding, payment_method, status,
                staff_name_snapshot, created_at
           FROM sales
          WHERE deleted_at IS NULL
            ${clinicFilter}
          ORDER BY created_at DESC
          LIMIT 20`
      ),

      // ── Monthly revenue for the last 12 months ────────────────────────────────
      query(
        `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
                COALESCE(SUM(amount_paid), 0)                        AS revenue,
                COUNT(*)                                             AS sale_count
           FROM sales
          WHERE deleted_at IS NULL
            AND status IN ('paid','partial')
            AND created_at >= date_trunc('month', CURRENT_DATE) - INTERVAL '11 months'
            ${clinicFilter}
          GROUP BY date_trunc('month', created_at)
          ORDER BY month ASC`
      ),
    ]);

    return res.json({
      revenue: {
        today:    parseFloat(revenueTodayResult.rows[0].value),
        month:    parseFloat(revenueMonthResult.rows[0].value),
        all_time: parseFloat(revenueAllTimeResult.rows[0].value),
      },
      sales_today:    parseInt(salesTodayResult.rows[0].value),
      outstanding:    parseFloat(outstandingResult.rows[0].value),
      payment_breakdown: paymentBreakdownResult.rows.map((r) => ({
        method:     r.payment_method,
        count:      parseInt(r.sale_count),
        total_paid: parseFloat(r.total_paid),
      })),
      stock_alerts:  stockAlertsResult.rows,
      expiry_alerts: expiryAlertsResult.rows,
      recent_sales:  recentSalesResult.rows,
      monthly_sales: monthlySalesResult.rows.map((r) => ({
        month:      r.month,
        revenue:    parseFloat(r.revenue),
        sale_count: parseInt(r.sale_count),
      })),
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[GET /dashboard/summary]', err.message);
    return res.status(500).json({ error: 'Failed to build dashboard summary.' });
  }
});

module.exports = router;
