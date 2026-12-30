import dotenv from 'dotenv';
import { parseUsdLimit } from './utils/money.js';

dotenv.config();

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

function positiveInt(name, fallback) {
  const raw = process.env[name] ?? String(fallback);
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new Error(`${name} must be a positive integer`);
  }
  return Number(raw);
}

export function loadConfig() {
  return {
    port: positiveInt('PORT', 3000),
    databaseUrl: required('DATABASE_URL'),
    jwtSecret: required('JWT_SECRET'),
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
    dailyLimitMinorUsd: parseUsdLimit(process.env.DAILY_LIMIT_USD || '10000'),
    rateLimitPerMinute: positiveInt('RATE_LIMIT_PER_MINUTE', 60),
    rateLimitPerHour: positiveInt('RATE_LIMIT_PER_HOUR', 1000),
  };
}
