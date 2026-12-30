import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { applyLimits } from '../middleware/rateLimit.js';
import {
  currencySchema,
  historySchema,
  loginSchema,
  moneySchema,
  registerSchema,
  transferSchema,
  validate,
} from '../middleware/validate.js';
import { listCurrencies } from '../services/exchange.js';
import { authenticateUser, getAccount, registerUser } from '../services/users.js';
import {
  addFunds,
  changeCurrency,
  getWallet,
  listTransactions,
  transferFunds,
  withdrawFunds,
} from '../services/wallet.js';

export const api = Router();

const limitByIp = applyLimits((req) => req.app.locals.ipLimits);
const limitByUser = applyLimits((req) => req.app.locals.userLimits);

api.get('/currencies', limitByIp, async (req, res, next) => {
  try {
    res.json({ currencies: await listCurrencies(req.app.locals.pool) });
  } catch (error) {
    next(error);
  }
});

api.post('/auth/register', limitByIp, validate(registerSchema), async (req, res, next) => {
  try {
    const account = await registerUser(req.app.locals.pool, req.app.locals.config, req.body);
    res.status(201).json(account);
  } catch (error) {
    next(error);
  }
});

api.post('/auth/login', limitByIp, validate(loginSchema), async (req, res, next) => {
  try {
    res.json(await authenticateUser(req.app.locals.pool, req.app.locals.config, req.body));
  } catch (error) {
    next(error);
  }
});

const authed = Router();
authed.use(requireAuth);
authed.use(limitByUser);

authed.get('/auth/me', async (req, res, next) => {
  try {
    res.json(await getAccount(req.app.locals.pool, req.user.id));
  } catch (error) {
    next(error);
  }
});

authed.get('/wallet', async (req, res, next) => {
  try {
    res.json({ wallet: await getWallet(req.app.locals.pool, req.user.id) });
  } catch (error) {
    next(error);
  }
});

authed.post('/wallet/add-funds', validate(moneySchema), async (req, res, next) => {
  try {
    res.status(201).json(await addFunds(req.app.locals.pool, req.app.locals.config, req.user.id, req.body));
  } catch (error) {
    next(error);
  }
});

authed.post('/wallet/withdraw', validate(moneySchema), async (req, res, next) => {
  try {
    res.status(201).json(
      await withdrawFunds(req.app.locals.pool, req.app.locals.config, req.user.id, req.body)
    );
  } catch (error) {
    next(error);
  }
});

authed.post('/wallet/transfer', validate(transferSchema), async (req, res, next) => {
  try {
    res.status(201).json(
      await transferFunds(req.app.locals.pool, req.app.locals.config, req.user.id, req.body)
    );
  } catch (error) {
    next(error);
  }
});

authed.patch('/wallet/currency', validate(currencySchema), async (req, res, next) => {
  try {
    res.json({ wallet: await changeCurrency(req.app.locals.pool, req.user.id, req.body.currency) });
  } catch (error) {
    next(error);
  }
});

authed.get('/transactions', validate(historySchema), async (req, res, next) => {
  try {
    const transactions = await listTransactions(req.app.locals.pool, req.user.id, req.query);
    res.json({ transactions });
  } catch (error) {
    next(error);
  }
});

api.use(authed);
