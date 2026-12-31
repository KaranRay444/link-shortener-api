const express = require('express');
const { generateShortCode, isValidCode } = require('../utils/shortCode');
const { validateUrl, ValidationError } = require('../utils/validateUrl');
const { validateAlias, parseExpiresAt, isExpired } = require('../utils/linkOptions');
const { createRateLimiter } = require('../middleware/rateLimit');

const MAX_CODE_ATTEMPTS = 5;
const MAX_LIST_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 20;

function baseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/+$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

function serializeLink(req, link) {
  return {
    code: link.code,
    short_url: `${baseUrl(req)}/${link.code}`,
    original_url: link.originalUrl,
    clicks: link.clicks,
    created_at: new Date(link.createdAt).toISOString(),
    expires_at: link.expiresAt ? new Date(link.expiresAt).toISOString() : null,
    expired: isExpired(link),
  };
}

function linkNotFound(res) {
  return res.status(404).json({
    error: { code: 'link_not_found', message: 'No link exists for this short code.' },
  });
}

/**
 * Link routes. `generateCode` is injectable so tests can force
 * collisions and verify the retry path deterministically, and
 * `rateLimit` overrides the creation limiter settings.
 */
function createLinksRouter(store, { generateCode = generateShortCode, rateLimit } = {}) {
  const router = express.Router();
  const limitCreation = createRateLimiter(rateLimit);

  // Create a short link. Rate-limited per client: this is the only
  // unauthenticated write, so it is where abuse would land.
  router.post('/api/links', limitCreation, async (req, res, next) => {
    try {
      const originalUrl = validateUrl(req.body && req.body.url);
      const alias = validateAlias(req.body && req.body.alias);
      const expiresAt = parseExpiresAt(req.body && req.body.expires_at);

      if (alias) {
        try {
          const link = await store.createLink({ code: alias, originalUrl, expiresAt });
          return res.status(201).json(serializeLink(req, link));
        } catch (err) {
          if (err.code === 'CODE_TAKEN') {
            return res.status(409).json({
              error: {
                code: 'alias_taken',
                message: `Alias "${alias}" is already in use. Choose another one.`,
              },
            });
          }
          throw err;
        }
      }

      // Insert-first collision handling: try to claim a code, and only
      // generate a new one if the unique constraint says it is taken.
      // This stays correct under concurrent requests, unlike a
      // check-then-insert sequence.
      let link = null;
      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS && !link; attempt += 1) {
        try {
          link = await store.createLink({ code: generateCode(), originalUrl, expiresAt });
        } catch (err) {
          if (err.code !== 'CODE_TAKEN') throw err;
        }
      }
      if (!link) {
        return res.status(500).json({
          error: {
            code: 'code_generation_failed',
            message: 'Could not allocate a short code. Please try again.',
          },
        });
      }
      return res.status(201).json(serializeLink(req, link));
    } catch (err) {
      return next(err);
    }
  });

  // Recent links, newest first.
  router.get('/api/links', async (req, res, next) => {
    try {
      let limit = DEFAULT_LIST_LIMIT;
      if (req.query.limit !== undefined) {
        limit = Number(req.query.limit);
        if (!Number.isInteger(limit) || limit < 1) {
          throw new ValidationError('Query parameter "limit" must be a positive integer.');
        }
        limit = Math.min(limit, MAX_LIST_LIMIT);
      }
      const links = await store.listLinks(limit);
      return res.json({ links: links.map((link) => serializeLink(req, link)) });
    } catch (err) {
      return next(err);
    }
  });

  // Per-link click analytics for the last N UTC days (default 30).
  router.get('/api/links/:code/analytics', async (req, res, next) => {
    try {
      if (!isValidCode(req.params.code)) return linkNotFound(res);
      let days = 30;
      if (req.query.days !== undefined) {
        days = Number(req.query.days);
        if (!Number.isInteger(days) || days < 1 || days > 90) {
          throw new ValidationError(
            'Query parameter "days" must be an integer between 1 and 90.'
          );
        }
      }
      const link = await store.getLinkByCode(req.params.code);
      if (!link) return linkNotFound(res);

      const todayUtc = new Date();
      todayUtc.setUTCHours(0, 0, 0, 0);
      const since = new Date(todayUtc.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
      const analytics = await store.getLinkAnalytics(link.code, { since });
      if (!analytics) return linkNotFound(res);

      // Fill days with no clicks so charts get a continuous series.
      const clicksByDate = new Map(analytics.byDay.map((row) => [row.date, row.clicks]));
      const clicksByDay = [];
      for (let i = 0; i < days; i += 1) {
        const date = new Date(since.getTime() + i * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10);
        clicksByDay.push({ date, clicks: clicksByDate.get(date) || 0 });
      }

      return res.json({
        code: link.code,
        original_url: link.originalUrl,
        expires_at: link.expiresAt ? new Date(link.expiresAt).toISOString() : null,
        expired: isExpired(link),
        total_clicks: analytics.totalClicks,
        clicks_in_range: analytics.clicksInRange,
        range_days: days,
        last_clicked_at: analytics.lastClickedAt
          ? new Date(analytics.lastClickedAt).toISOString()
          : null,
        clicks_by_day: clicksByDay,
        top_referrers: analytics.topReferrers,
        top_user_agents: analytics.topUserAgents.map((row) => ({
          user_agent: row.userAgent,
          clicks: row.clicks,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  // One link's details, including its click count.
  router.get('/api/links/:code', async (req, res, next) => {
    try {
      if (!isValidCode(req.params.code)) return linkNotFound(res);
      const link = await store.getLinkByCode(req.params.code);
      if (!link) return linkNotFound(res);
      return res.json(serializeLink(req, link));
    } catch (err) {
      return next(err);
    }
  });

  // Redirect a short code to its destination and record the click.
  // Registered last so /api/* and /health always win over /:code.
  router.get('/:code', async (req, res, next) => {
    try {
      if (!isValidCode(req.params.code)) return linkNotFound(res);
      const link = await store.getLinkByCode(req.params.code);
      if (!link) return linkNotFound(res);
      if (isExpired(link)) {
        return res.status(410).json({
          error: {
            code: 'link_expired',
            message: 'This link has expired and no longer redirects.',
          },
        });
      }

      // A click-recording failure must never break the redirect for
      // the visitor; log it and carry on. No IP address is stored.
      try {
        await store.recordClick(link.code, {
          referrer: truncate(req.get('referer'), 512),
          userAgent: truncate(req.get('user-agent'), 512),
        });
      } catch (err) {
        console.error(`Failed to record click for ${link.code}:`, err.message);
      }

      // 302 + no-store: browsers must come back here on every visit so
      // clicks keep being counted.
      res.set('Cache-Control', 'no-store');
      return res.redirect(302, link.originalUrl);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

function truncate(value, maxLength) {
  if (!value) return null;
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

module.exports = createLinksRouter;
