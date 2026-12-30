const fs = require('fs');
const path = require('path');

// Load a local .env when present (Node >= 20.12). Hosted platforms
// inject environment variables directly, so this is a no-op there.
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const createApp = require('./app');
const { createStore } = require('./store');

const port = Number(process.env.PORT) || 3000;
const store = createStore();

if (!process.env.DATABASE_URL) {
  console.warn(
    'DATABASE_URL is not set. Running on the in-memory store; ' +
      'links will be lost when the process restarts.'
  );
}

const app = createApp(store);
app.listen(port, () => {
  console.log(`link-shortener-api listening on port ${port}`);
});
