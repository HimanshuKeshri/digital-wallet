import { createApp } from './app.js';

const { app, pool, config } = await createApp();
const server = app.listen(config.port, () => {
  console.log(`Digital wallet API listening on port ${config.port}`);
});

async function shutdown() {
  server.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
