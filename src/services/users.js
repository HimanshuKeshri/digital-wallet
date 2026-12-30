import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { withTransaction } from '../db/transaction.js';
import { HttpError } from '../utils/httpError.js';
import { fromMinor } from '../utils/money.js';
import { assertCurrency } from './exchange.js';

function mapUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
}

function mapWallet(row) {
  return {
    id: row.id,
    currency: row.currency,
    balance: fromMinor(row.balance_minor),
  };
}

async function findAccount(queryable, userId) {
  const { rows } = await queryable.query(
    `SELECT u.id, u.name, u.email, u.created_at,
            w.id AS wallet_id, w.currency, w.balance_minor
     FROM users u
     JOIN wallets w ON w.user_id = u.id
     WHERE u.id = $1`,
    [userId]
  );
  return rows[0] ?? null;
}

export function signToken(user, config) {
  return jwt.sign({ sub: user.id, email: user.email }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

export function accountPayload(row, token) {
  const body = {
    user: mapUser(row),
    wallet: mapWallet({
      id: row.wallet_id,
      currency: row.currency,
      balance_minor: row.balance_minor,
    }),
  };
  if (token) {
    body.token = token;
  }
  return body;
}

export async function registerUser(pool, config, input) {
  const currency = input.currency.toUpperCase();
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    return await withTransaction(pool, async (client) => {
      await assertCurrency(client, currency);
      const inserted = await client.query(
        `INSERT INTO users (name, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, name, email, created_at`,
        [input.name.trim(), input.email.toLowerCase(), passwordHash]
      );
      const user = inserted.rows[0];
      const wallet = await client.query(
        `INSERT INTO wallets (user_id, currency)
         VALUES ($1, $2)
         RETURNING id, currency, balance_minor`,
        [user.id, currency]
      );
      const row = {
        ...user,
        wallet_id: wallet.rows[0].id,
        currency: wallet.rows[0].currency,
        balance_minor: wallet.rows[0].balance_minor,
      };
      return accountPayload(row, signToken(user, config));
    });
  } catch (error) {
    if (error.code === '23505') {
      throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw error;
  }
}

export async function authenticateUser(pool, config, input) {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.password_hash, u.created_at,
            w.id AS wallet_id, w.currency, w.balance_minor
     FROM users u
     JOIN wallets w ON w.user_id = u.id
     WHERE u.email = $1`,
    [input.email.toLowerCase()]
  );
  const row = rows[0];
  const matches = row ? await bcrypt.compare(input.password, row.password_hash) : false;
  if (!row || !matches) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  return accountPayload(row, signToken(row, config));
}

export async function getAccount(pool, userId) {
  const row = await findAccount(pool, userId);
  if (!row) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Account not found');
  }
  return accountPayload(row);
}

export function verifyToken(token, config) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired token');
  }
}
