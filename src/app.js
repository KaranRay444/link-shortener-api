const path = require('path');
const express = require('express');
const { createStore } = require('./store');
const createLinksRouter = require('./routes/links');
const { errorHandler, notFound } = require('./middleware/errorHandler');

/**
 * Build the Express app around a store. Tests inject an in-memory
 * store; production uses PostgreSQL when DATABASE_URL is set.
 */
function createApp(store = createStore(), options = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  // The root serves the web page to browsers and the API index as JSON
  // to everything else, so existing API clients see no change. The page
  // is a single self-contained file; its inline script and styles are
  // why the CSP allows 'unsafe-inline' for those two directives only.
  app.get('/', (req, res) => {
    if (req.accepts(['json', 'html']) === 'html') {
      res.set(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'unsafe-inline'; " +
          "style-src 'unsafe-inline'; img-src 'self' data:; " +
          "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; " +
          "form-action 'self'"
      );
      return res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
    }
    return res.json({
      name: 'link-shortener-api',
      description: 'Shorten URLs, redirect short codes, record clicks.',
      endpoints: {
        create_link: 'POST /api/links',
        list_links: 'GET /api/links',
        link_details: 'GET /api/links/:code',
        link_analytics: 'GET /api/links/:code/analytics?days=30',
        redirect: 'GET /:code',
        health: 'GET /health',
      },
    });
  });

  // Liveness plus store connectivity, used by hosting platforms.
  app.get('/health', async (req, res) => {
    try {
      await store.healthCheck();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'error', message: 'Store is not reachable.' });
    }
  });

  app.use(createLinksRouter(store, options));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
