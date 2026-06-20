'use strict';

require('dotenv').config();

const fs   = require('fs');
const path = require('path');
const { Pool } = require('pg');

const schemaPath = path.join(__dirname, 'schema.sql');

async function migrate() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('[migrate] ERROR: DATABASE_URL is not set.');
    process.exit(1);
  }

  const pool = new Pool({ connectionString: dbUrl });

  console.log('[migrate] Reading schema from:', schemaPath);
  let sql;
  try {
    sql = fs.readFileSync(schemaPath, 'utf8');
  } catch (err) {
    console.error('[migrate] Could not read schema.sql:', err.message);
    process.exit(1);
  }

  const client = await pool.connect();
  try {
    console.log('[migrate] Applying schema to database...');
    await client.query(sql);
    console.log('[migrate] ✅  Schema applied successfully.');
  } catch (err) {
    console.error('[migrate] ❌  Migration failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();