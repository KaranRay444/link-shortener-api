const request = require('supertest');
const createApp = require('../src/app');
const MemoryStore = require('../src/store/memoryStore');
const { validateAlias, parseExpiresAt } = require('../src/utils/linkOptions');

function buildApp(options) {
  const store = new MemoryStore();
  return { store, app: createApp(store, options) };
}

describe('custom aliases', () => {
  test('creates a link with the requested alias and redirects through it', async () => {
    const { app } = buildApp();
    const created = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/launch', alias: 'launch-day' })
      .expect(201);
    expect(created.body.code).toBe('launch-day');
    expect(created.body.short_url).toContain('/launch-day');
    expect(created.body.expires_at).toBeNull();
    expect(created.body.expired).toBe(false);

    const redirect = await request(app).get('/launch-day').expect(302);
    expect(redirect.headers.location).toBe('https://example.com/launch');
  });

  test('returns 409 when the alias is already taken', async () => {
    const { app } = buildApp();
    await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/first', alias: 'promo' })
      .expect(201);
    const res = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/second', alias: 'promo' })
      .expect(409);
    expect(res.body.error.code).toBe('alias_taken');
  });

  test('rejects malformed and reserved aliases', async () => {
    const { app } = buildApp();
    for (const alias of ['ab', '-bad', 'has space', 'health', 'API', 'a'.repeat(33)]) {
      const res = await request(app)
        .post('/api/links')
        .send({ url: 'https://example.com', alias })
        .expect(400);
      expect(res.body.error.code).toBe('validation_error');
    }
    expect(validateAlias(undefined)).toBeNull();
    expect(validateAlias('ok_alias-1')).toBe('ok_alias-1');
  });
});

describe('link expiry', () => {
  test('stores expires_at and reports it in details', async () => {
    const { app } = buildApp();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const created = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/soon', alias: 'soon', expires_at: expiresAt })
      .expect(201);
    expect(created.body.expires_at).toBe(expiresAt);
    expect(created.body.expired).toBe(false);
    await request(app).get('/soon').expect(302);
  });

  test('expired links return 410 and record no click', async () => {
    const { app, store } = buildApp();
    await store.createLink({
      code: 'gone',
      originalUrl: 'https://example.com/gone',
      expiresAt: new Date(Date.now() - 1000),
    });
    const res = await request(app).get('/gone').expect(410);
    expect(res.body.error.code).toBe('link_expired');

    const details = await request(app).get('/api/links/gone').expect(200);
    expect(details.body.expired).toBe(true);
    expect(details.body.clicks).toBe(0);
  });

  test('rejects past, invalid and far-future expiry values', async () => {
    const { app } = buildApp();
    const bad = [
      new Date(Date.now() - 1000).toISOString(),
      'not-a-date',
      new Date(Date.now() + 6 * 365 * 24 * 60 * 60 * 1000).toISOString(),
      12345,
    ];
    for (const expires_at of bad) {
      await request(app)
        .post('/api/links')
        .send({ url: 'https://example.com', expires_at })
        .expect(400);
    }
    expect(parseExpiresAt(undefined)).toBeNull();
  });
});

describe('GET /api/links/:code/analytics', () => {
  test('returns totals, a continuous daily series and top sources', async () => {
    const { app, store } = buildApp();
    await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/report', alias: 'report' })
      .expect(201);

    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    await store.recordClick('report', {
      referrer: 'https://news.example.com/',
      userAgent: 'TestBrowser/1.0',
      clickedAt: yesterday,
    });
    await store.recordClick('report', {
      referrer: 'https://news.example.com/',
      userAgent: 'TestBrowser/1.0',
      clickedAt: now,
    });
    await store.recordClick('report', {
      referrer: null,
      userAgent: 'OtherBrowser/2.0',
      clickedAt: now,
    });

    const res = await request(app).get('/api/links/report/analytics?days=7').expect(200);
    expect(res.body.code).toBe('report');
    expect(res.body.total_clicks).toBe(3);
    expect(res.body.clicks_in_range).toBe(3);
    expect(res.body.range_days).toBe(7);
    expect(res.body.clicks_by_day).toHaveLength(7);
    expect(res.body.clicks_by_day[6].clicks).toBe(2);
    expect(res.body.clicks_by_day[5].clicks).toBe(1);
    expect(res.body.clicks_by_day[0].clicks).toBe(0);
    expect(res.body.top_referrers[0]).toEqual({
      referrer: 'https://news.example.com/',
      clicks: 2,
    });
    expect(res.body.top_user_agents[0]).toEqual({
      user_agent: 'TestBrowser/1.0',
      clicks: 2,
    });
    expect(res.body.last_clicked_at).toBeTruthy();
  });

  test('defaults to 30 days, validates days and 404s unknown codes', async () => {
    const { app } = buildApp();
    await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/x', alias: 'xyz' })
      .expect(201);

    const res = await request(app).get('/api/links/xyz/analytics').expect(200);
    expect(res.body.clicks_by_day).toHaveLength(30);
    expect(res.body.total_clicks).toBe(0);
    expect(res.body.last_clicked_at).toBeNull();

    await request(app).get('/api/links/xyz/analytics?days=0').expect(400);
    await request(app).get('/api/links/xyz/analytics?days=91').expect(400);
    await request(app).get('/api/links/nope123/analytics').expect(404);
  });
});
