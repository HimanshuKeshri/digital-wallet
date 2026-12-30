const AMOUNT_PATTERN = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;

export function assertAmount(value) {
  if (typeof value !== 'string' || !AMOUNT_PATTERN.test(value)) {
    throw new Error('Amount must be a positive decimal string with at most 2 places');
  }
  return value;
}

export function toMinor(value) {
  const amount = assertAmount(value);
  const [whole, fraction = ''] = amount.split('.');
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (minor <= 0n) {
    throw new Error('Amount must be greater than 0');
  }
  return minor;
}

export function fromMinor(value) {
  const minor = BigInt(value);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

export function parseUsdLimit(value) {
  const raw = String(value).trim();
  if (!AMOUNT_PATTERN.test(raw)) {
    throw new Error('DAILY_LIMIT_USD must be a positive amount with at most 2 decimal places');
  }
  return toMinor(raw);
}
