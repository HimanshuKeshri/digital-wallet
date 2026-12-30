import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { loadConfig } from '../config.js';

const { Pool } = pg;

const schemaPath = join(dirname(fileURLToPath(import.meta.url)), 'schema.sql');

export async function migrate(pool) {
  const schema = readFileSync(schemaPath, 'utf8');
  await pool.query(schema);
  const seeded = await pool.query(
    `SELECT currency FROM exchange_rates WHERE currency = 'USD'`
  );
  if (seeded.rowCount === 0) {
    throw new Error('USD exchange rate is missing after migration');
  }
}

const isDirectRun = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const config = loadConfig();
  const pool = new Pool({ connectionString: config.databaseUrl });
  try {
    await migrate(pool);
    console.log('Database schema is ready');
  } finally {
    await pool.end();
  }
}
