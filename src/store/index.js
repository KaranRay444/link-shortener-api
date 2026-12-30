const MemoryStore = require('./memoryStore');
const PostgresStore = require('./postgresStore');

/**
 * Pick the store for this run: PostgreSQL when DATABASE_URL is set,
 * otherwise the in-memory store (tests, quick local runs).
 */
function createStore() {
  if (process.env.DATABASE_URL) {
    return new PostgresStore(process.env.DATABASE_URL);
  }
  return new MemoryStore();
}

module.exports = { createStore, MemoryStore, PostgresStore };
