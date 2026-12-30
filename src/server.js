import { createApp } from './app.js';

const { app, pool, config } = await createApp();

const server = app.listen(config.port, () => {
  console.log(`Digital wallet API listening on port ${config.port}`);
});

server.on('error', async (error) => {
  console.error('Failed to start server:', error);
  await pool.end();
  process.exit(1);
});

async function shutdown() {
  console.log('Shutting down server...');

  server.close(async () => {
    await pool.end();
    console.log('Database pool closed');
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);