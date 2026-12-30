CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS exchange_rates (
  currency VARCHAR(3) PRIMARY KEY,
  usd_per_unit NUMERIC(18, 8) NOT NULL CHECK (usd_per_unit > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO exchange_rates (currency, usd_per_unit)
VALUES
  ('USD', 1.00000000),
  ('EUR', 1.08000000),
  ('GBP', 1.27000000),
  ('INR', 0.01200000)
ON CONFLICT (currency) DO NOTHING;

CREATE TABLE IF NOT EXISTS wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users (id),
  currency VARCHAR(3) NOT NULL REFERENCES exchange_rates (currency),
  balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (balance_minor >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id),
  wallet_id UUID NOT NULL REFERENCES wallets (id),
  type TEXT NOT NULL CHECK (type IN ('credit', 'debit')),
  category TEXT NOT NULL CHECK (category IN ('add_funds', 'withdraw', 'transfer_in', 'transfer_out')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency VARCHAR(3) NOT NULL,
  source_amount_minor BIGINT NOT NULL CHECK (source_amount_minor > 0),
  source_currency VARCHAR(3) NOT NULL,
  amount_usd_minor BIGINT NOT NULL CHECK (amount_usd_minor >= 0),
  transfer_id UUID,
  counterparty_user_id UUID REFERENCES users (id),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS transactions_user_created_idx
  ON transactions (user_id, created_at DESC);
