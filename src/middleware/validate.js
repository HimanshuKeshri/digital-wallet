import { z } from 'zod';
import { HttpError } from '../utils/httpError.js';

const amount = z
  .string()
  .regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/, 'Amount must be a decimal string with at most 2 places')
  .refine((value) => value !== '0' && value !== '0.0' && value !== '0.00', 'Amount must be greater than 0');

const currency = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'Currency must be a 3-letter code');

const credentials = {
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(72),
};

export const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(80),
    currency,
    ...credentials,
  }),
});

export const loginSchema = z.object({
  body: z.object(credentials),
});

export const moneySchema = z.object({
  body: z.object({
    amount,
    currency: currency.optional(),
  }),
});

export const transferSchema = z.object({
  body: moneySchema.shape.body.extend({
    recipientEmail: z.string().trim().email().max(254),
  }),
});

export const currencySchema = z.object({
  body: z.object({ currency }),
});

export const historySchema = z.object({
  query: z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  }),
});

export function validate(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse({
      body: req.body ?? {},
      query: req.query ?? {},
    });

    if (!parsed.success) {
      return next(
        new HttpError(
          400,
          'VALIDATION_ERROR',
          'Request validation failed',
          parsed.error.flatten()
        )
      );
    }

    // Store validated data separately
    req.validated = {
      body: parsed.data.body ?? {},
      query: parsed.data.query ?? {},
    };

    next();
  };
}
