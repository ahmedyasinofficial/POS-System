'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { query } = require('../db');
const { signToken } = require('../middleware/auth');

const router = express.Router();

// ── Rate limiter (login brute-force protection) ───────────────────────────────
const loginLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'), // 15 min
  max: parseInt(process.env.RATE_LIMIT_MAX || '5'),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

// ── POST /auth/login ──────────────────────────────────────────────────────────
router.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = req.body || {};

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const result = await query(
      `SELECT id, name, email, password_hash, role, clinic_id
         FROM staff
        WHERE email = $1
          AND deleted_at IS NULL
        LIMIT 1`,
      [email.toLowerCase().trim()]
    );

    const user = result.rows[0];

    // Use a dummy comparison if user not found to prevent timing attacks
    const hashToCompare = user ? user.password_hash : '$2a$12$invalidhashfortimingprotection';
    const valid = await bcrypt.compare(password, hashToCompare);

    if (!user || !valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      clinic_id: user.clinic_id,
    });

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        clinic_id: user.clinic_id,
      },
    });
  } catch (err) {
    console.error('[auth/login]', err.message);
    return res.status(500).json({ error: 'Server error during login.' });
  }
});

// ── POST /auth/reset-password ─────────────────────────────────────────────────
// Verifies security questions, then sets a new password.
router.post('/reset-password', loginLimiter, async (req, res) => {
  const { email, answer1, answer2, new_password } = req.body || {};

  if (!email || !answer1 || !answer2 || !new_password) {
    return res.status(400).json({
      error: 'email, answer1, answer2, and new_password are required.',
    });
  }

  if (new_password.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }

  try {
    const result = await query(
      `SELECT id, security_answer_1_hash, security_answer_2_hash
         FROM staff
        WHERE email = $1
          AND deleted_at IS NULL
        LIMIT 1`,
      [email.toLowerCase().trim()]
    );

    const user = result.rows[0];

    // Always compare (prevent user-enumeration)
    const dummyHash = '$2a$12$invalidhashfortimingprotection';
    const hash1 = user ? user.security_answer_1_hash : dummyHash;
    const hash2 = user ? user.security_answer_2_hash : dummyHash;

    const [ok1, ok2] = await Promise.all([
      bcrypt.compare(answer1.trim().toLowerCase(), hash1),
      bcrypt.compare(answer2.trim().toLowerCase(), hash2),
    ]);

    if (!user || !ok1 || !ok2) {
      return res.status(401).json({ error: 'Security answers are incorrect.' });
    }

    const newHash = await bcrypt.hash(new_password, parseInt(process.env.BCRYPT_ROUNDS || '12'));
    await query(
      `UPDATE staff SET password_hash = $1 WHERE id = $2`,
      [newHash, user.id]
    );

    return res.json({ message: 'Password reset successfully.' });
  } catch (err) {
    console.error('[auth/reset-password]', err.message);
    return res.status(500).json({ error: 'Server error during password reset.' });
  }
});

// ── POST /auth/change-password ────────────────────────────────────────────────
// Authenticated user changes their own password.
const { requireAuth } = require('../middleware/auth');

router.post('/change-password', requireAuth, async (req, res) => {
  const { current_password, new_password } = req.body || {};

  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'current_password and new_password are required.' });
  }

  if (new_password.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }

  try {
    const result = await query(
      `SELECT id, password_hash FROM staff WHERE id = $1 AND deleted_at IS NULL`,
      [req.user.id]
    );

    const user = result.rows[0];
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const valid = await bcrypt.compare(current_password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect.' });

    const newHash = await bcrypt.hash(new_password, parseInt(process.env.BCRYPT_ROUNDS || '12'));
    await query(`UPDATE staff SET password_hash = $1 WHERE id = $2`, [newHash, user.id]);

    return res.json({ message: 'Password changed successfully.' });
  } catch (err) {
    console.error('[auth/change-password]', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});

// ── GET /auth/me ──────────────────────────────────────────────────────────────
router.get('/me', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT id, name, email, role, clinic_id,
              security_question_1, security_question_2,
              created_at, updated_at
         FROM staff
        WHERE id = $1 AND deleted_at IS NULL`,
      [req.user.id]
    );
    const user = result.rows[0];
    if (!user) return res.status(404).json({ error: 'User not found.' });
    return res.json(user);
  } catch (err) {
    console.error('[auth/me]', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});

// ── POST /auth/setup-security-questions ───────────────────────────────────────
router.post('/setup-security-questions', requireAuth, async (req, res) => {
  const { question1, answer1, question2, answer2 } = req.body || {};
  if (!question1 || !answer1 || !question2 || !answer2) {
    return res.status(400).json({ error: 'All four fields are required.' });
  }

  try {
    const rounds = parseInt(process.env.BCRYPT_ROUNDS || '12');
    const [hash1, hash2] = await Promise.all([
      bcrypt.hash(answer1.trim().toLowerCase(), rounds),
      bcrypt.hash(answer2.trim().toLowerCase(), rounds),
    ]);

    await query(
      `UPDATE staff
          SET security_question_1 = $1, security_answer_1_hash = $2,
              security_question_2 = $3, security_answer_2_hash = $4
        WHERE id = $5`,
      [question1, hash1, question2, hash2, req.user.id]
    );

    return res.json({ message: 'Security questions saved.' });
  } catch (err) {
    console.error('[auth/setup-security-questions]', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;
