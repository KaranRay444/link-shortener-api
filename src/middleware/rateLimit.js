/**
 * Fixed-window, per-client rate limiter for link creation.
 *
 * Link creation is the one unauthenticated write in this API, so it is
 * the endpoint an abuser would hammer to mint spam links. Redirects
 * and reads are not limited here: they are cheap and limiting them
 * would break legitimate visitors following a shared link.
 *
 * State is in memory, per process. That is enough for a single
 * instance; a multi-instance deployment would need a shared store
 * (for example Redis) so the limit is global rather than per node.
 *
 * A `max` of 0 disables limiting, which is useful behind a gateway
 * that already enforces its own limit.
 */

const DEFAULT_MAX = 30;
const DEFAULT_WINDOW_MS = 60 * 1000;
// Bound memory if many distinct clients show up inside one window:
// expired entries are pruned first, then the oldest are dropped.
const MAX_TRACKED_CLIENTS = 10000;

function parsePositiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * Resolve limiter settings from explicit options first, then the
 * RATE_LIMIT_MAX / RATE_LIMIT_WINDOW_MS environment variables.
 */
function resolveRateLimitOptions(options = {}) {
  return {
    max:
      options.max !== undefined
        ? parsePositiveInt(options.max, DEFAULT_MAX)
        : parsePositiveInt(process.env.RATE_LIMIT_MAX, DEFAULT_MAX),
    windowMs:
      options.windowMs !== undefined
        ? parsePositiveInt(options.windowMs, DEFAULT_WINDOW_MS) || DEFAULT_WINDOW_MS
        : parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, DEFAULT_WINDOW_MS) ||
          DEFAULT_WINDOW_MS,
    now: typeof options.now === 'function' ? options.now : Date.now,
  };
}

function createRateLimiter(options = {}) {
  const { max, windowMs, now } = resolveRateLimitOptions(options);
  const clients = new Map(); // key -> { count, resetAt }

  function prune(currentTime) {
    for (const [key, entry] of clients) {
      if (entry.resetAt <= currentTime) clients.delete(key);
    }
    while (clients.size >= MAX_TRACKED_CLIENTS) {
      // Map preserves insertion order, so the first key is the oldest.
      clients.delete(clients.keys().next().value);
    }
  }

  return function rateLimit(req, res, next) {
    if (max === 0) return next();

    const currentTime = now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let entry = clients.get(key);
    if (!entry || entry.resetAt <= currentTime) {
      if (clients.size >= MAX_TRACKED_CLIENTS) prune(currentTime);
      entry = { count: 0, resetAt: currentTime + windowMs };
      clients.set(key, entry);
    }
    entry.count += 1;

    const remaining = Math.max(max - entry.count, 0);
    const retryAfterSeconds = Math.max(
      Math.ceil((entry.resetAt - currentTime) / 1000),
      1
    );
    res.set({
      'RateLimit-Limit': String(max),
      'RateLimit-Remaining': String(remaining),
      'RateLimit-Reset': String(retryAfterSeconds),
    });

    if (entry.count > max) {
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: {
          code: 'rate_limited',
          message: `Too many links created. Try again in ${retryAfterSeconds} seconds.`,
        },
      });
    }
    return next();
  };
}

module.exports = {
  createRateLimiter,
  resolveRateLimitOptions,
  DEFAULT_MAX,
  DEFAULT_WINDOW_MS,
};
