import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.DB_PORT || 5432);
const user = process.env.DB_USER || 'postgres';
const password = process.env.DB_PASSWORD || 'postgres';
const database = process.env.DB_NAME || 'digital_wallet';
const databaseDir = join(process.cwd(), 'data', 'postgres');

await mkdir(databaseDir, { recursive: true });

const server = new EmbeddedPostgres({
  databaseDir,
  user,
  password,
  port,
  persistent: true,
});

await server.initialise();
await server.start();
try {
  await server.createDatabase(database);
} catch (error) {
  const message = String(error?.message || error);
  if (!/already exists/i.test(message)) {
    throw error;
  }
}

const databaseUrl = `postgres://${user}:${password}@127.0.0.1:${port}/${database}`;
console.log(`PostgreSQL listening on 127.0.0.1:${port}`);
console.log(`DATABASE_URL=${databaseUrl}`);

async function shutdown() {
  await server.stop();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
