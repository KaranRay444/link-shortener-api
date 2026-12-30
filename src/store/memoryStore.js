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

  async createLink({ code, originalUrl, expiresAt = null }) {
    if (this.linksByCode.has(code)) {
      const err = new Error(`Short code "${code}" is already taken.`);
      err.code = 'CODE_TAKEN';
      throw err;
    }
    const link = {
      id: this.nextId,
      code,
      originalUrl,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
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

  async recordClick(code, { referrer = null, userAgent = null, clickedAt = null } = {}) {
    const link = this.linksByCode.get(code);
    if (!link) return false;
    link.clicks.push({
      referrer,
      userAgent,
      clickedAt: clickedAt ? new Date(clickedAt) : new Date(),
    });
    return true;
  }

  async getLinkAnalytics(code, { since } = {}) {
    const link = this.linksByCode.get(code);
    if (!link) return null;
    const inRange = link.clicks.filter((click) => !since || click.clickedAt >= since);
    const byDay = new Map();
    const referrers = new Map();
    const userAgents = new Map();
    for (const click of inRange) {
      const day = click.clickedAt.toISOString().slice(0, 10);
      byDay.set(day, (byDay.get(day) || 0) + 1);
      referrers.set(click.referrer, (referrers.get(click.referrer) || 0) + 1);
      userAgents.set(click.userAgent, (userAgents.get(click.userAgent) || 0) + 1);
    }
    const top = (map, key) =>
      [...map.entries()]
        .map(([value, clicks]) => ({ [key]: value, clicks }))
        .sort((a, b) => b.clicks - a.clicks)
        .slice(0, 10);
    return {
      totalClicks: link.clicks.length,
      clicksInRange: inRange.length,
      lastClickedAt: link.clicks.length
        ? new Date(Math.max(...link.clicks.map((c) => c.clickedAt.getTime())))
        : null,
      byDay: [...byDay.entries()]
        .map(([date, clicks]) => ({ date, clicks }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      topReferrers: top(referrers, 'referrer'),
      topUserAgents: top(userAgents, 'userAgent'),
    };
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
    expiresAt: link.expiresAt || null,
    createdAt: link.createdAt,
    clicks: link.clicks.length,
  };
}

module.exports = MemoryStore;
