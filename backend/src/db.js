'use strict';

require('dotenv').config();
const { Pool } = require('pg');

// ── Connection pool ───────────────────────────────────────────────────────────
// Supabase requires SSL. We configure rejectUnauthorized: false so that
// connection poolers and cloud certificates connect seamlessly.
const connectionString = (process.env.DATABASE_URL || '').split('?')[0];

const isRemoteDb = connectionString.includes('supabase.com') ||
  connectionString.includes('render.com') ||
  process.env.NODE_ENV === 'production';

const pool = new Pool({
  connectionString: connectionString,
  ssl: isRemoteDb ? { rejectUnauthorized: false } : false,
  max: 10,                 // max connections in the pool
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected pool error:', err.message);
});

// ── Lightweight query helper ──────────────────────────────────────────────────
/**
 * query(text, params?) → { rows, rowCount }
 * Throws on database error; caller handles it.
 */
async function query(text, params) {
  const start = Date.now();
  try {
    const result = await pool.query(text, params);
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[db] ${Date.now() - start}ms — ${text.slice(0, 80)}`);
    }
    return result;
  } catch (err) {
    console.error('[db] Query error:', err.message, '\nSQL:', text);
    throw err;
  }
}

/**
 * withTransaction(callback) → result
 * Runs callback(client) inside a BEGIN/COMMIT/ROLLBACK block.
 */
async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * ping() → boolean
 * Used by the health-check endpoint.
 */
async function ping() {
  const result = await query('SELECT 1 AS ok');
  return result.rows[0].ok === 1;
}

module.exports = { query, withTransaction, ping, pool };
