import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

function rejected(req, res) {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Try again later.',
    },
  });
}

export function buildRateLimits(config, keyGenerator) {
  const shared = {
    keyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    handler: rejected,
  };

  return [
    rateLimit({
      ...shared,
      windowMs: 60 * 1000,
      limit: config.rateLimitPerMinute,
      requestPropertyName: 'rateLimitMinute',
    }),
    rateLimit({
      ...shared,
      windowMs: 60 * 60 * 1000,
      limit: config.rateLimitPerHour,
      requestPropertyName: 'rateLimitHour',
    }),
  ];
}

export function applyLimits(selectLimits) {
  return (req, res, next) => {
    const limits = selectLimits(req);
    let index = 0;

    function run(error) {
      if (error) {
        next(error);
        return;
      }
      const layer = limits[index];
      index += 1;
      if (!layer) {
        next();
        return;
      }
      layer(req, res, run);
    }

    run();
  };
}

export function ipRateLimits(config) {
  return buildRateLimits(config, (req) => ipKeyGenerator(req.ip));
}

export function userRateLimits(config) {
  return buildRateLimits(config, (req) => req.user.id);
}
