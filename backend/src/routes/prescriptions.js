'use strict';

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// ── GET /prescriptions ────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const conditions = ['deleted_at IS NULL'];
    const params = [];

    if (req.query.client_id) {
      params.push(req.query.client_id);
      conditions.push(`client_id = $${params.length}`);
    }

    if (req.query.from) {
      params.push(req.query.from);
      conditions.push(`created_at >= $${params.length}`);
    }

    const limit  = Math.min(parseInt(req.query.limit  || '100'), 500);
    const offset = parseInt(req.query.offset || '0');
    params.push(limit, offset);

    const result = await query(
      `SELECT * FROM prescriptions
        WHERE ${conditions.join(' AND ')}
        ORDER BY created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return res.json(result.rows);
  } catch (err) {
    console.error('[GET /prescriptions]', err.message);
    return res.status(500).json({ error: 'Failed to fetch prescriptions.' });
  }
});

// ── GET /prescriptions/:id ────────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const result = await query(
      `SELECT * FROM prescriptions WHERE id = $1 AND deleted_at IS NULL`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Prescription not found.' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('[GET /prescriptions/:id]', err.message);
    return res.status(500).json({ error: 'Failed to fetch prescription.' });
  }
});

// ── POST /prescriptions ───────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const {
    id,
    client_id, patient_info, service, doctor_name,
    medications, document_ref,
    updated_by_device_id,
    created_at,
  } = req.body || {};

  try {
    const rxId = id || uuidv4();

    const result = await query(
      `INSERT INTO prescriptions
         (id, clinic_id, client_id, patient_info, service, doctor_name,
          medications, document_ref, updated_by_device_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         patient_info         = EXCLUDED.patient_info,
         service              = EXCLUDED.service,
         doctor_name          = EXCLUDED.doctor_name,
         medications          = EXCLUDED.medications,
         document_ref         = EXCLUDED.document_ref,
         updated_by_device_id = EXCLUDED.updated_by_device_id,
         updated_at           = NOW()
       RETURNING *`,
      [
        rxId,
        req.user.clinic_id || null,
        client_id || null,
        patient_info ? JSON.stringify(patient_info) : null,
        service || null,
        doctor_name || null,
        medications ? JSON.stringify(medications) : null,
        document_ref || null,
        updated_by_device_id || null,
        created_at || new Date().toISOString(),
      ]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('[POST /prescriptions]', err.message);
    return res.status(500).json({ error: 'Failed to create prescription.' });
  }
});

// ── PATCH /prescriptions/:id ──────────────────────────────────────────────────
router.patch('/:id', async (req, res) => {
  const allowed = [
    'patient_info', 'service', 'doctor_name',
    'medications', 'document_ref', 'updated_by_device_id',
  ];
  const fields = [];
  const values = [];

  for (const key of allowed) {
    if (key in req.body) {
      const val = ['patient_info', 'medications'].includes(key)
        ? JSON.stringify(req.body[key])
        : req.body[key];
      values.push(val);
      fields.push(`${key} = $${values.length}`);
    }
  }

  if (!fields.length) return res.status(400).json({ error: 'No valid fields to update.' });

  values.push(req.params.id);
  try {
    const result = await query(
      `UPDATE prescriptions SET ${fields.join(', ')}, updated_at = NOW()
        WHERE id = $${values.length} AND deleted_at IS NULL
        RETURNING *`,
      values
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Prescription not found.' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('[PATCH /prescriptions/:id]', err.message);
    return res.status(500).json({ error: 'Failed to update prescription.' });
  }
});

module.exports = router;
