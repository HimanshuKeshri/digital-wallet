import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import EmbeddedPostgres from 'embedded-postgres';

const port = 54329;
const databaseDir = await mkdtemp(join(tmpdir(), 'digital-wallet-'));
const postgres = new EmbeddedPostgres({
  databaseDir,
  user: 'postgres',
  password: 'postgres',
  port,
  persistent: false,
});

process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${port}/digital_wallet`;
process.env.JWT_SECRET = 'test-secret-test-secret';
process.env.JWT_EXPIRES_IN = '1h';
process.env.DAILY_LIMIT_USD = '10000';
process.env.RATE_LIMIT_PER_MINUTE = '1000';
process.env.RATE_LIMIT_PER_HOUR = '10000';
process.env.PORT = '3000';

const { createApp } = await import('../src/app.js');

let server;
let pool;
let baseConfig;

async function request(method, path, { token, body, target = server } = {}) {
  const address = target.address();
  const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    json: text ? JSON.parse(text) : null,
  };
}

before(async () => {
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase('digital_wallet');
  const created = await createApp();
  pool = created.pool;
  baseConfig = created.config;
  server = created.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (pool) {
    await pool.end();
  }
  await postgres.stop();
  await rm(databaseDir, { recursive: true, force: true });
});

describe('wallet API', { concurrency: false }, () => {
  const sender = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    password: 'password123',
    currency: 'USD',
  };
  const recipient = {
    name: 'Grace Hopper',
    email: 'grace@example.com',
    password: 'password123',
    currency: 'INR',
  };
  let senderToken;
  let recipientToken;

  test('reports health and seeded currencies', async () => {
    const health = await request('GET', '/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'ok');

    const currencies = await request('GET', '/api/currencies');
    assert.equal(currencies.status, 200);
    assert.deepEqual(
      currencies.json.currencies.map((item) => item.currency),
      ['EUR', 'GBP', 'INR', 'USD']
    );
  });

  test('registers a user with an empty wallet and rejects duplicates', async () => {
    const invalid = await request('POST', '/api/auth/register', {
      body: { ...sender, password: 'short', currency: 'JPY' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.error.code, 'VALIDATION_ERROR');

    const created = await request('POST', '/api/auth/register', { body: sender });
    assert.equal(created.status, 201);
    assert.equal(created.json.user.email, sender.email);
    assert.equal(created.json.wallet.currency, 'USD');
    assert.equal(created.json.wallet.balance, '0.00');
    assert.equal(typeof created.json.token, 'string');
    senderToken = created.json.token;

    const duplicate = await request('POST', '/api/auth/register', { body: sender });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.json.error.code, 'EMAIL_TAKEN');

    const unsupported = await request('POST', '/api/auth/register', {
      body: { ...recipient, email: 'other@example.com', currency: 'JPY' },
    });
    assert.equal(unsupported.status, 400);
    assert.equal(unsupported.json.error.code, 'UNSUPPORTED_CURRENCY');
  });

  test('authenticates and returns the current account', async () => {
    const missing = await request('GET', '/api/auth/me');
    assert.equal(missing.status, 401);

    const rejected = await request('POST', '/api/auth/login', {
      body: { email: sender.email, password: 'wrong-password' },
    });
    assert.equal(rejected.status, 401);

    const loggedIn = await request('POST', '/api/auth/login', {
      body: { email: sender.email, password: sender.password },
    });
    assert.equal(loggedIn.status, 200);
    senderToken = loggedIn.json.token;

    const me = await request('GET', '/api/auth/me', { token: senderToken });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.name, sender.name);
    assert.equal(me.json.wallet.balance, '0.00');
  });

  test('converts added funds, transfers, withdraws, and records history', async () => {
    const created = await request('POST', '/api/auth/register', { body: recipient });
    assert.equal(created.status, 201);
    recipientToken = created.json.token;

    const added = await request('POST', '/api/wallet/add-funds', {
      token: senderToken,
      body: { amount: '10.00', currency: 'EUR' },
    });
    assert.equal(added.status, 201);
    assert.equal(added.json.transaction.type, 'credit');
    assert.equal(added.json.transaction.category, 'add_funds');
    assert.equal(added.json.transaction.amount, '10.80');
    assert.equal(added.json.transaction.amountUsd, '10.80');
    assert.equal(added.json.wallet.balance, '10.80');

    const selfTransfer = await request('POST', '/api/wallet/transfer', {
      token: senderToken,
      body: { recipientEmail: sender.email, amount: '1.00' },
    });
    assert.equal(selfTransfer.status, 400);

    const transferred = await request('POST', '/api/wallet/transfer', {
      token: senderToken,
      body: { recipientEmail: recipient.email, amount: '5.00', currency: 'USD' },
    });
    assert.equal(transferred.status, 201);
    assert.equal(transferred.json.transaction.type, 'debit');
    assert.equal(transferred.json.wallet.balance, '5.80');

    const recipientWallet = await request('GET', '/api/wallet', { token: recipientToken });
    assert.equal(recipientWallet.json.wallet.balance, '416.67');
    assert.equal(recipientWallet.json.wallet.currency, 'INR');

    const tooMuch = await request('POST', '/api/wallet/withdraw', {
      token: senderToken,
      body: { amount: '100.00' },
    });
    assert.equal(tooMuch.status, 409);
    assert.equal(tooMuch.json.error.code, 'INSUFFICIENT_FUNDS');

    const withdrawn = await request('POST', '/api/wallet/withdraw', {
      token: senderToken,
      body: { amount: '1.00' },
    });
    assert.equal(withdrawn.status, 201);
    assert.equal(withdrawn.json.transaction.type, 'debit');
    assert.equal(withdrawn.json.wallet.balance, '4.80');

    const history = await request('GET', '/api/transactions', { token: senderToken });
    assert.equal(history.status, 200);
    assert.deepEqual(
      history.json.transactions.map((item) => item.type),
      ['debit', 'debit', 'credit']
    );

    const changed = await request('PATCH', '/api/wallet/currency', {
      token: recipientToken,
      body: { currency: 'USD' },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.json.wallet.currency, 'USD');
    assert.equal(changed.json.wallet.balance, '5.00');
  });

  test('blocks activity past the daily USD limit', async () => {
    const tight = await createApp({
      ...baseConfig,
      dailyLimitMinorUsd: 1000n,
    });
    const tightServer = tight.app.listen(0, '127.0.0.1');
    await new Promise((resolve) => tightServer.once('listening', resolve));
    try {
      const registered = await request('POST', '/api/auth/register', {
        target: tightServer,
        body: {
          name: 'Limit User',
          email: 'limit@example.com',
          password: 'password123',
          currency: 'USD',
        },
      });
      assert.equal(registered.status, 201);
      const first = await request('POST', '/api/wallet/add-funds', {
        target: tightServer,
        token: registered.json.token,
        body: { amount: '6.00' },
      });
      assert.equal(first.status, 201);
      const second = await request('POST', '/api/wallet/add-funds', {
        target: tightServer,
        token: registered.json.token,
        body: { amount: '6.00' },
      });
      assert.equal(second.status, 403);
      assert.equal(second.json.error.code, 'DAILY_LIMIT_EXCEEDED');
    } finally {
      await new Promise((resolve) => tightServer.close(resolve));
      await tight.pool.end();
    }
  });

  test('throttles an authenticated user by the minute', async () => {
    const throttled = await createApp({
      ...baseConfig,
      rateLimitPerMinute: 2,
      rateLimitPerHour: 100,
    });
    const throttledServer = throttled.app.listen(0, '127.0.0.1');
    await new Promise((resolve) => throttledServer.once('listening', resolve));
    try {
      const first = await request('GET', '/api/wallet', {
        target: throttledServer,
        token: senderToken,
      });
      const second = await request('GET', '/api/wallet', {
        target: throttledServer,
        token: senderToken,
      });
      const third = await request('GET', '/api/wallet', {
        target: throttledServer,
        token: senderToken,
      });
      assert.equal(first.status, 200);
      assert.equal(second.status, 200);
      assert.equal(third.status, 429);
      assert.equal(third.json.error.code, 'RATE_LIMITED');
    } finally {
      await new Promise((resolve) => throttledServer.close(resolve));
      await throttled.pool.end();
    }
  });
});
