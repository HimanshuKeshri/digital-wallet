import express from 'express';
import helmet from 'helmet';
import pg from 'pg';
import { loadConfig } from './config.js';
import { migrate } from './db/migrate.js';
import { errorHandler } from './middleware/errors.js';
import { ipRateLimits, userRateLimits } from './middleware/rateLimit.js';
import { api } from './routes/api.js';

const { Pool } = pg;

export async function createApp(config = loadConfig()) {
  const pool = new Pool({ connectionString: config.databaseUrl });
  await migrate(pool);

  const app = express();
  app.disable('x-powered-by');
  app.locals.pool = pool;
  app.locals.config = config;
  app.locals.ipLimits = ipRateLimits(config);
  app.locals.userLimits = userRateLimits(config);

  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));

  app.get('/health', async (req, res, next) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', api);
  app.use(errorHandler);
  return { app, pool, config };
}
