import { randomUUID } from 'node:crypto';
import { withTransaction } from '../db/transaction.js';
import { HttpError } from '../utils/httpError.js';
import { fromMinor, toMinor } from '../utils/money.js';
import { assertCurrency, convertMinor, toUsdMinor } from './exchange.js';

const LIMITED_CATEGORIES = ['add_funds', 'withdraw', 'transfer_out'];

function mapWallet(row) {
  return {
    id: row.id,
    currency: row.currency,
    balance: fromMinor(row.balance_minor),
  };
}

function mapTransaction(row) {
  return {
    id: row.id,
    type: row.type,
    category: row.category,
    amount: fromMinor(row.amount_minor),
    currency: row.currency,
    sourceAmount: fromMinor(row.source_amount_minor),
    sourceCurrency: row.source_currency,
    amountUsd: fromMinor(row.amount_usd_minor),
    transferId: row.transfer_id,
    counterpartyUserId: row.counterparty_user_id,
    description: row.description,
    createdAt: row.created_at,
  };
}

async function lockWallets(client, walletIds) {
  const ordered = [...new Set(walletIds)].sort();
  const locked = new Map();
  for (const walletId of ordered) {
    const { rows } = await client.query(
      `SELECT id, user_id, currency, balance_minor
       FROM wallets
       WHERE id = $1
       FOR UPDATE`,
      [walletId]
    );
    if (rows.length === 0) {
      throw new HttpError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
    }
    locked.set(rows[0].id, rows[0]);
  }
  return locked;
}

async function getUserWallet(client, userId) {
  const { rows } = await client.query(
    `SELECT id, user_id, currency, balance_minor
     FROM wallets
     WHERE user_id = $1`,
    [userId]
  );
  if (rows.length === 0) {
    throw new HttpError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
  }
  return rows[0];
}

async function assertDailyLimit(client, config, userId, amountUsdMinor) {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(amount_usd_minor), 0)::bigint AS used
     FROM transactions
     WHERE user_id = $1
       AND category = ANY($2::text[])
       AND created_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`,
    [userId, LIMITED_CATEGORIES]
  );
  const used = BigInt(rows[0].used);
  if (used + amountUsdMinor > config.dailyLimitMinorUsd) {
    throw new HttpError(
      403,
      'DAILY_LIMIT_EXCEEDED',
      `Daily transaction limit of ${fromMinor(config.dailyLimitMinorUsd)} USD exceeded`,
      {
        limitUsd: fromMinor(config.dailyLimitMinorUsd),
        usedUsd: fromMinor(used),
        attemptedUsd: fromMinor(amountUsdMinor),
      }
    );
  }
}

async function insertTransaction(client, entry) {
  const { rows } = await client.query(
    `INSERT INTO transactions (
       user_id, wallet_id, type, category, amount_minor, currency,
       source_amount_minor, source_currency, amount_usd_minor,
       transfer_id, counterparty_user_id, description
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING *`,
    [
      entry.userId,
      entry.walletId,
      entry.type,
      entry.category,
      entry.amountMinor.toString(),
      entry.currency,
      entry.sourceAmountMinor.toString(),
      entry.sourceCurrency,
      entry.amountUsdMinor.toString(),
      entry.transferId ?? null,
      entry.counterpartyUserId ?? null,
      entry.description ?? null,
    ]
  );
  return mapTransaction(rows[0]);
}

async function setBalance(client, walletId, balanceMinor) {
  const { rows } = await client.query(
    `UPDATE wallets
     SET balance_minor = $2
     WHERE id = $1
     RETURNING id, currency, balance_minor`,
    [walletId, balanceMinor.toString()]
  );
  return mapWallet(rows[0]);
}

export async function getWallet(pool, userId) {
  const wallet = await getUserWallet(pool, userId);
  return mapWallet(wallet);
}

export async function addFunds(pool, config, userId, input) {
  return withTransaction(pool, async (client) => {
    const current = await getUserWallet(client, userId);
    const sourceCurrency = (input.currency || current.currency).toUpperCase();
    const sourceAmountMinor = toMinor(input.amount);
    const locked = await lockWallets(client, [current.id]);
    const wallet = locked.get(current.id);
    const creditMinor = await convertMinor(client, sourceAmountMinor, sourceCurrency, wallet.currency);
    const amountUsdMinor = await toUsdMinor(client, sourceAmountMinor, sourceCurrency);
    await assertDailyLimit(client, config, userId, amountUsdMinor);
    const transaction = await insertTransaction(client, {
      userId,
      walletId: wallet.id,
      type: 'credit',
      category: 'add_funds',
      amountMinor: creditMinor,
      currency: wallet.currency,
      sourceAmountMinor,
      sourceCurrency,
      amountUsdMinor,
      description: `Added ${fromMinor(sourceAmountMinor)} ${sourceCurrency}`,
    });
    const updated = await setBalance(client, wallet.id, BigInt(wallet.balance_minor) + creditMinor);
    return { transaction, wallet: updated };
  });
}

export async function withdrawFunds(pool, config, userId, input) {
  return withTransaction(pool, async (client) => {
    const current = await getUserWallet(client, userId);
    const sourceCurrency = (input.currency || current.currency).toUpperCase();
    const sourceAmountMinor = toMinor(input.amount);
    const locked = await lockWallets(client, [current.id]);
    const wallet = locked.get(current.id);
    const debitMinor = await convertMinor(client, sourceAmountMinor, sourceCurrency, wallet.currency);
    const amountUsdMinor = await toUsdMinor(client, sourceAmountMinor, sourceCurrency);
    if (BigInt(wallet.balance_minor) < debitMinor) {
      throw new HttpError(409, 'INSUFFICIENT_FUNDS', 'Wallet balance is too low');
    }
    await assertDailyLimit(client, config, userId, amountUsdMinor);
    const transaction = await insertTransaction(client, {
      userId,
      walletId: wallet.id,
      type: 'debit',
      category: 'withdraw',
      amountMinor: debitMinor,
      currency: wallet.currency,
      sourceAmountMinor,
      sourceCurrency,
      amountUsdMinor,
      description: `Withdrew ${fromMinor(sourceAmountMinor)} ${sourceCurrency}`,
    });
    const updated = await setBalance(client, wallet.id, BigInt(wallet.balance_minor) - debitMinor);
    return { transaction, wallet: updated };
  });
}

export async function transferFunds(pool, config, userId, input) {
  const recipientEmail = input.recipientEmail.toLowerCase();
  return withTransaction(pool, async (client) => {
    const sender = await getUserWallet(client, userId);
    const senderProfile = await client.query(`SELECT email FROM users WHERE id = $1`, [userId]);
    const recipientResult = await client.query(
      `SELECT u.id AS user_id, u.email, w.id AS wallet_id
       FROM users u
       JOIN wallets w ON w.user_id = u.id
       WHERE u.email = $1`,
      [recipientEmail]
    );
    const recipient = recipientResult.rows[0];
    if (!recipient) {
      throw new HttpError(404, 'RECIPIENT_NOT_FOUND', 'Recipient wallet was not found');
    }
    if (recipient.user_id === userId) {
      throw new HttpError(400, 'INVALID_TRANSFER', 'You cannot transfer funds to yourself');
    }

    const sourceCurrency = (input.currency || sender.currency).toUpperCase();
    const sourceAmountMinor = toMinor(input.amount);
    const locked = await lockWallets(client, [sender.id, recipient.wallet_id]);
    const senderWallet = locked.get(sender.id);
    const recipientWallet = locked.get(recipient.wallet_id);
    const debitMinor = await convertMinor(
      client,
      sourceAmountMinor,
      sourceCurrency,
      senderWallet.currency
    );
    const creditMinor = await convertMinor(
      client,
      sourceAmountMinor,
      sourceCurrency,
      recipientWallet.currency
    );
    const amountUsdMinor = await toUsdMinor(client, sourceAmountMinor, sourceCurrency);
    if (BigInt(senderWallet.balance_minor) < debitMinor) {
      throw new HttpError(409, 'INSUFFICIENT_FUNDS', 'Wallet balance is too low');
    }
    await assertDailyLimit(client, config, userId, amountUsdMinor);

    const transferId = randomUUID();
    const transaction = await insertTransaction(client, {
      userId,
      walletId: senderWallet.id,
      type: 'debit',
      category: 'transfer_out',
      amountMinor: debitMinor,
      currency: senderWallet.currency,
      sourceAmountMinor,
      sourceCurrency,
      amountUsdMinor,
      transferId,
      counterpartyUserId: recipient.user_id,
      description: `Transfer to ${recipient.email}`,
    });
    await insertTransaction(client, {
      userId: recipient.user_id,
      walletId: recipientWallet.id,
      type: 'credit',
      category: 'transfer_in',
      amountMinor: creditMinor,
      currency: recipientWallet.currency,
      sourceAmountMinor,
      sourceCurrency,
      amountUsdMinor,
      transferId,
      counterpartyUserId: userId,
      description: `Transfer from ${senderProfile.rows[0].email}`,
    });
    const wallet = await setBalance(
      client,
      senderWallet.id,
      BigInt(senderWallet.balance_minor) - debitMinor
    );
    await setBalance(
      client,
      recipientWallet.id,
      BigInt(recipientWallet.balance_minor) + creditMinor
    );
    return { transaction, wallet };
  });
}

export async function changeCurrency(pool, userId, currency) {
  const nextCurrency = currency.toUpperCase();
  return withTransaction(pool, async (client) => {
    const current = await getUserWallet(client, userId);
    const locked = await lockWallets(client, [current.id]);
    const wallet = locked.get(current.id);
    await assertCurrency(client, nextCurrency);
    if (wallet.currency === nextCurrency) {
      return mapWallet(wallet);
    }
    const balance = BigInt(wallet.balance_minor);
    const converted = balance === 0n
      ? 0n
      : await convertMinor(client, balance, wallet.currency, nextCurrency);
    const { rows } = await client.query(
      `UPDATE wallets
       SET currency = $2, balance_minor = $3
       WHERE id = $1
       RETURNING id, currency, balance_minor`,
      [wallet.id, nextCurrency, converted.toString()]
    );
    return mapWallet(rows[0]);
  });
}

export async function listTransactions(pool, userId, { limit, offset }) {
  const { rows } = await pool.query(
    `SELECT *
     FROM transactions
     WHERE user_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2 OFFSET $3`,
    [userId, limit, offset]
  );
  return rows.map(mapTransaction);
}
