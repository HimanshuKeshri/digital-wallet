# digital-wallet

Node.js wallet API. Each user gets one wallet, a JWT, and a transaction history. Balances are stored in the wallet's currency. Seeded rates convert USD, EUR, GBP, and INR. A daily limit and per-user request limits are read from the environment.

## Setup

PostgreSQL 13 or newer is required. Copy the environment file and set `DATABASE_URL` and `JWT_SECRET`:

```bash
cp .env.example .env
npm install
npm run migrate
npm start
```

If PostgreSQL is not installed locally, `npm run db` starts a development server on `127.0.0.1:5432` and creates the `digital_wallet` database. Use the `DATABASE_URL` from `.env.example` with that process, then run `npm start` in another terminal.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `3000` |
| `DATABASE_URL` | PostgreSQL connection string | required |
| `JWT_SECRET` | HMAC secret for access tokens | required |
| `JWT_EXPIRES_IN` | Token lifetime | `1d` |
| `DAILY_LIMIT_USD` | Max initiated volume per UTC day | `10000` |
| `RATE_LIMIT_PER_MINUTE` | Requests per minute | `60` |
| `RATE_LIMIT_PER_HOUR` | Requests per hour | `1000` |

The daily limit counts add-funds, withdrawals, and outgoing transfers in USD. Incoming transfers do not count against the recipient. Anonymous auth routes use the same limits, keyed by IP. Authenticated routes are keyed by user id.

Seeded USD value of one unit: USD `1`, EUR `1.08`, GBP `1.27`, INR `0.012`.

## API

`Authorization: Bearer <token>` is required except for health, currencies, register, and login.

| Method | Path | Body |
| --- | --- | --- |
| `GET` | `/health` | |
| `GET` | `/api/currencies` | |
| `POST` | `/api/auth/register` | `name`, `email`, `password`, `currency` |
| `POST` | `/api/auth/login` | `email`, `password` |
| `GET` | `/api/auth/me` | |
| `GET` | `/api/wallet` | |
| `POST` | `/api/wallet/add-funds` | `amount`, optional `currency` |
| `POST` | `/api/wallet/withdraw` | `amount`, optional `currency` |
| `POST` | `/api/wallet/transfer` | `recipientEmail`, `amount`, optional `currency` |
| `PATCH` | `/api/wallet/currency` | `currency` |
| `GET` | `/api/transactions?limit=20&offset=0` | |

Send amounts as decimal strings with at most two places, for example `"10.50"`. When `currency` is omitted, the wallet currency is used. A different currency is converted with the seeded rates before the balance changes.

```bash
curl -s -X POST http://localhost:3000/api/auth/register \
  -H "content-type: application/json" \
  -d "{\"name\":\"Ada\",\"email\":\"ada@example.com\",\"password\":\"password123\",\"currency\":\"USD\"}"
```

Errors use `{ "error": { "code", "message" } }`.
