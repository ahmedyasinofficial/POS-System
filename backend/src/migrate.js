'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { pool } = require('./db');

async function runMigration() {
  if (!process.env.DATABASE_URL) {
    console.error('❌ Error: DATABASE_URL is not set in environment or .env file.');
    process.exit(1);
  }

  const migrationFile = path.join(__dirname, 'migrations', '001_initial_schema.sql');
  console.log(`📄 Reading migration file: ${migrationFile}`);
  const sql = fs.readFileSync(migrationFile, 'utf8');

  console.log('🔄 Connecting to Postgres database...');
  const client = await pool.connect();
  try {
    console.log('⚡ Executing schema migration...');
    await client.query(sql);
    console.log('✅ Migration executed successfully!\n');

    // Query and list all created tables
    console.log('📋 Verifying tables in database (public schema):');
    const tableRes = await client.query(`
      SELECT 
        table_name,
        (SELECT count(*) FROM information_schema.columns WHERE table_name = t.table_name AND table_schema = 'public') as column_count
      FROM information_schema.tables t
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);

    console.table(tableRes.rows);

    // Verify seed admin
    const staffRes = await client.query('SELECT id, name, email, role, created_at FROM staff');
    console.log('👤 Seeded Staff Accounts:');
    console.table(staffRes.rows);

  } catch (err) {
    console.error('❌ Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();
