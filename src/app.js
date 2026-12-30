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

  app.get('/', (req, res) => {
    res.json({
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
