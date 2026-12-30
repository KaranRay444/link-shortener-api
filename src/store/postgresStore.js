const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

/**
 * PostgreSQL store. Every query is parameterized; the unique
 * constraint on links.code is what makes short-code collision
 * handling race-free (the caller retries when it fires).
 */
class PostgresStore {
  constructor(connectionString) {
    // Hosted Postgres providers (Neon, Supabase, Render external URL)
    // require SSL. Local and Docker databases do not, so SSL stays off
    // unless the connection string asks for it or PGSSL=true is set.
    const useSsl =
      process.env.PGSSL === 'true' ||
      (connectionString && connectionString.includes('sslmode=require'));

    this.pool = new Pool({
      connectionString,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });
    this.pool.on('error', (err) => {
      console.error('Unexpected error on idle database client:', err.message);
    });
    this.schemaPromise = null;
  }

  // The schema is idempotent, so creating it on first use is safe and
  // removes a separate migration step for small deployments.
  ensureSchema() {
    if (!this.schemaPromise) {
      const sql = fs.readFileSync(
        path.join(__dirname, '..', '..', 'db', 'schema.sql'),
        'utf8'
      );
      this.schemaPromise = this.pool.query(sql).catch((err) => {
        this.schemaPromise = null;
        throw err;
      });
    }
    return this.schemaPromise;
  }

  async createLink({ code, originalUrl }) {
    await this.ensureSchema();
    try {
      const { rows } = await this.pool.query(
        `INSERT INTO links (code, original_url)
         VALUES ($1, $2)
         RETURNING id, code, original_url, created_at`,
        [code, originalUrl]
      );
      return { ...rowToLink(rows[0]), clicks: 0 };
    } catch (err) {
      // 23505 = unique_violation. The code collided with an existing
      // link; signal the caller to generate a fresh one and retry.
      if (err.code === '23505') {
        const taken = new Error(`Short code "${code}" is already taken.`);
        taken.code = 'CODE_TAKEN';
        throw taken;
      }
      throw err;
    }
  }

  async getLinkByCode(code) {
    await this.ensureSchema();
    const { rows } = await this.pool.query(
      `SELECT l.id, l.code, l.original_url, l.created_at,
              COUNT(c.id)::int AS clicks
       FROM links l
       LEFT JOIN clicks c ON c.link_id = l.id
       WHERE l.code = $1
       GROUP BY l.id`,
      [code]
    );
    return rows.length ? rowToLink(rows[0]) : null;
  }

  async listLinks(limit = 20) {
    await this.ensureSchema();
    const { rows } = await this.pool.query(
      `SELECT l.id, l.code, l.original_url, l.created_at,
              COUNT(c.id)::int AS clicks
       FROM links l
       LEFT JOIN clicks c ON c.link_id = l.id
       GROUP BY l.id
       ORDER BY l.id DESC
       LIMIT $1`,
      [limit]
    );
    return rows.map(rowToLink);
  }

  async recordClick(code, { referrer = null, userAgent = null } = {}) {
    await this.ensureSchema();
    const { rowCount } = await this.pool.query(
      `INSERT INTO clicks (link_id, referrer, user_agent)
       SELECT id, $2, $3 FROM links WHERE code = $1`,
      [code, referrer, userAgent]
    );
    return rowCount > 0;
  }

  async healthCheck() {
    await this.pool.query('SELECT 1');
    return true;
  }

  async close() {
    await this.pool.end();
  }
}

function rowToLink(row) {
  return {
    id: Number(row.id),
    code: row.code,
    originalUrl: row.original_url,
    createdAt: row.created_at,
    clicks: row.clicks === undefined ? 0 : Number(row.clicks),
  };
}

module.exports = PostgresStore;
