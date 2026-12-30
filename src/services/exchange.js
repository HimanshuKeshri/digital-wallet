import { HttpError } from '../utils/httpError.js';

export async function listCurrencies(pool) {
  const { rows } = await pool.query(
    `SELECT currency, usd_per_unit
     FROM exchange_rates
     ORDER BY currency`
  );
  return rows.map((row) => ({
    currency: row.currency,
    usdPerUnit: Number(row.usd_per_unit).toFixed(8),
  }));
}

export async function assertCurrency(client, currency) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM exchange_rates WHERE currency = $1`,
    [currency]
  );
  if (!rowCount) {
    throw new HttpError(400, 'UNSUPPORTED_CURRENCY', 'Choose USD, EUR, GBP, or INR');
  }
}

export async function toUsdMinor(client, amountMinor, fromCurrency) {
  if (fromCurrency === 'USD') {
    return amountMinor;
  }
  const { rows } = await client.query(
    `SELECT ROUND($1::numeric * usd_per_unit)::bigint AS minor
     FROM exchange_rates
     WHERE currency = $2`,
    [amountMinor.toString(), fromCurrency]
  );
  if (rows.length === 0) {
    throw new HttpError(400, 'UNSUPPORTED_CURRENCY', 'Choose USD, EUR, GBP, or INR');
  }
  return BigInt(rows[0].minor);
}

export async function convertMinor(client, amountMinor, fromCurrency, toCurrency) {
  if (fromCurrency === toCurrency) {
    return amountMinor;
  }

  const { rows } = await client.query(
    `SELECT ROUND($1::numeric * source.usd_per_unit / target.usd_per_unit)::bigint AS minor
     FROM exchange_rates source
     JOIN exchange_rates target ON target.currency = $3
     WHERE source.currency = $2`,
    [amountMinor.toString(), fromCurrency, toCurrency]
  );

  if (rows.length === 0) {
    throw new HttpError(400, 'UNSUPPORTED_CURRENCY', 'Currency is not supported');
  }

  const converted = BigInt(rows[0].minor);
  if (converted <= 0n) {
    throw new HttpError(
      400,
      'AMOUNT_TOO_SMALL',
      'Converted amount is smaller than 0.01 in the wallet currency'
    );
  }
  return converted;
}
