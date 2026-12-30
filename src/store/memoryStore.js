/**
 * In-memory store with the same interface as the PostgreSQL store.
 * Used by the test suite and for local runs without a database.
 * Data does not survive a restart.
 */
class MemoryStore {
  constructor() {
    this.linksByCode = new Map();
    this.nextId = 1;
  }

  async createLink({ code, originalUrl }) {
    if (this.linksByCode.has(code)) {
      const err = new Error(`Short code "${code}" is already taken.`);
      err.code = 'CODE_TAKEN';
      throw err;
    }
    const link = {
      id: this.nextId,
      code,
      originalUrl,
      createdAt: new Date(),
      clicks: [],
    };
    this.nextId += 1;
    this.linksByCode.set(code, link);
    return toPublicLink(link);
  }

  async getLinkByCode(code) {
    const link = this.linksByCode.get(code);
    return link ? toPublicLink(link) : null;
  }

  async listLinks(limit = 20) {
    return [...this.linksByCode.values()]
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map(toPublicLink);
  }

  async recordClick(code, { referrer = null, userAgent = null } = {}) {
    const link = this.linksByCode.get(code);
    if (!link) return false;
    link.clicks.push({ referrer, userAgent, clickedAt: new Date() });
    return true;
  }

  async healthCheck() {
    return true;
  }
}

function toPublicLink(link) {
  return {
    id: link.id,
    code: link.code,
    originalUrl: link.originalUrl,
    createdAt: link.createdAt,
    clicks: link.clicks.length,
  };
}

module.exports = MemoryStore;
