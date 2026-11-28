'use strict';

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// ── GET /clients ──────────────────────────────────────────────────────────────
// Query params: ?search=name_or_phone  &limit=100  &offset=0
router.get('/', async (req, res) => {
  try {
    const conditions = ['c.deleted_at IS NULL'];
    const params = [];

    if (req.query.search) {
      params.push(`%${req.query.search}%`);
      conditions.push(
        `(c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length})`
      );
    }

    const limit  = Math.min(parseInt(req.query.limit  || '200'), 1000);
    const offset = parseInt(req.query.offset || '0');
    params.push(limit, offset);

    const result = await query(
      `SELECT c.*,
              COALESCE(
                json_agg(
                  json_build_object(
                    'id', p.id, 'name', p.name, 'species', p.species,
                    'breed', p.breed, 'age', p.age, 'notes', p.notes
                  )
                ) FILTER (WHERE p.id IS NOT NULL AND p.deleted_at IS NULL),
                '[]'
              ) AS pets
         FROM clients c
    LEFT JOIN pets p ON p.client_id = c.id
        WHERE ${conditions.join(' AND ')}
        GROUP BY c.id
        ORDER BY c.name ASC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return res.json(result.rows);
  } catch (err) {
    console.error('[GET /clients]', err.message);
    return res.status(500).json({ error: 'Failed to fetch clients.' });
  }
});

// ── GET /clients/:id ──────────────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const result = await query(
      `SELECT c.*,
              COALESCE(
                json_agg(
                  json_build_object(
                    'id', p.id, 'name', p.name, 'species', p.species,
                    'breed', p.breed, 'age', p.age, 'notes', p.notes
                  )
                ) FILTER (WHERE p.id IS NOT NULL AND p.deleted_at IS NULL),
                '[]'
              ) AS pets
         FROM clients c
    LEFT JOIN pets p ON p.client_id = c.id
        WHERE c.id = $1 AND c.deleted_at IS NULL
        GROUP BY c.id`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Client not found.' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('[GET /clients/:id]', err.message);
    return res.status(500).json({ error: 'Failed to fetch client.' });
  }
});

// ── POST /clients ─────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const {
    id, name, phone, notes,
    pets: petsPayload = [],
    updated_by_device_id,
  } = req.body || {};

  if (!name) return res.status(400).json({ error: 'Client name is required.' });

  try {
    const clientId = id || uuidv4();

    const clientResult = await query(
      `INSERT INTO clients (id, clinic_id, name, phone, notes, updated_by_device_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET
         name                 = EXCLUDED.name,
         phone                = EXCLUDED.phone,
         notes                = EXCLUDED.notes,
         updated_by_device_id = EXCLUDED.updated_by_device_id,
         updated_at           = NOW()
       RETURNING *`,
      [
        clientId,
        req.user.clinic_id || null,
        name,
        phone || null,
        notes || null,
        updated_by_device_id || null,
      ]
    );

    // Upsert pets if provided
    const savedPets = [];
    for (const pet of petsPayload) {
      if (!pet.name) continue;
      const petId = pet.id || uuidv4();
      const { rows: [savedPet] } = await query(
        `INSERT INTO pets (id, clinic_id, client_id, name, species, breed, age, notes, updated_by_device_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           name                 = EXCLUDED.name,
           species              = EXCLUDED.species,
           breed                = EXCLUDED.breed,
           age                  = EXCLUDED.age,
           notes                = EXCLUDED.notes,
           updated_by_device_id = EXCLUDED.updated_by_device_id,
           updated_at           = NOW()
         RETURNING *`,
        [
          petId, req.user.clinic_id || null, clientId,
          pet.name, pet.species || null, pet.breed || null,
          pet.age || null, pet.notes || null, updated_by_device_id || null,
        ]
      );
      savedPets.push(savedPet);
    }

    return res.status(201).json({ ...clientResult.rows[0], pets: savedPets });
  } catch (err) {
    console.error('[POST /clients]', err.message);
    return res.status(500).json({ error: 'Failed to create client.' });
  }
});

// ── PATCH /clients/:id ────────────────────────────────────────────────────────
router.patch('/:id', async (req, res) => {
  const allowed = ['name', 'phone', 'notes', 'updated_by_device_id'];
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
      `UPDATE clients SET ${fields.join(', ')}, updated_at = NOW()
        WHERE id = $${values.length} AND deleted_at IS NULL
        RETURNING *`,
      values
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Client not found.' });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('[PATCH /clients/:id]', err.message);
    return res.status(500).json({ error: 'Failed to update client.' });
  }
});

// ── DELETE /clients/:id (soft) ────────────────────────────────────────────────
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const result = await query(
      `UPDATE clients SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Client not found.' });
    return res.json({ message: 'Client deleted.', id: result.rows[0].id });
  } catch (err) {
    console.error('[DELETE /clients/:id]', err.message);
    return res.status(500).json({ error: 'Failed to delete client.' });
  }
});

// ── GET /clients/:id/pets ─────────────────────────────────────────────────────
router.get('/:id/pets', async (req, res) => {
  try {
    const result = await query(
      `SELECT * FROM pets WHERE client_id = $1 AND deleted_at IS NULL ORDER BY name`,
      [req.params.id]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('[GET /clients/:id/pets]', err.message);
    return res.status(500).json({ error: 'Failed to fetch pets.' });
  }
});

module.exports = router;
