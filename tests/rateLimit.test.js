const request = require('supertest');
const createApp = require('../src/app');
const MemoryStore = require('../src/store/memoryStore');
const { resolveRateLimitOptions } = require('../src/middleware/rateLimit');

function buildApp(rateLimit) {
  return createApp(new MemoryStore(), { rateLimit });
}

const payload = { url: 'https://example.com/page' };

describe('rate limiting on POST /api/links', () => {
  test('allows up to the limit, then answers 429 with Retry-After', async () => {
    const app = buildApp({ max: 2, windowMs: 60000 });

    const first = await request(app).post('/api/links').send(payload).expect(201);
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(first.headers['ratelimit-remaining']).toBe('1');

    const second = await request(app).post('/api/links').send(payload).expect(201);
    expect(second.headers['ratelimit-remaining']).toBe('0');

    const third = await request(app).post('/api/links').send(payload).expect(429);
    expect(third.body.error.code).toBe('rate_limited');
    expect(third.body.error.message).toMatch(/Too many links created/);
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
    expect(third.headers['ratelimit-remaining']).toBe('0');
  });

  test('creation works again once the window has passed', async () => {
    let currentTime = 1_000_000;
    const app = buildApp({ max: 1, windowMs: 60000, now: () => currentTime });

    await request(app).post('/api/links').send(payload).expect(201);
    await request(app).post('/api/links').send(payload).expect(429);

    currentTime += 60001;
    await request(app).post('/api/links').send(payload).expect(201);
  });

  test('limits are per client, not global', async () => {
    const app = buildApp({ max: 1, windowMs: 60000 });

    await request(app)
      .post('/api/links')
      .set('X-Forwarded-For', '203.0.113.10')
      .send(payload)
      .expect(201);
    await request(app)
      .post('/api/links')
      .set('X-Forwarded-For', '203.0.113.10')
      .send(payload)
      .expect(429);
    // A different client still has its own allowance.
    await request(app)
      .post('/api/links')
      .set('X-Forwarded-For', '203.0.113.11')
      .send(payload)
      .expect(201);
  });

  test('reads and redirects are not rate-limited', async () => {
    const app = buildApp({ max: 1, windowMs: 60000 });
    const created = await request(app).post('/api/links').send(payload).expect(201);
    await request(app).post('/api/links').send(payload).expect(429);

    await request(app).get('/api/links').expect(200);
    await request(app).get(`/${created.body.code}`).expect(302);
    await request(app).get('/health').expect(200);
  });

  test('max 0 disables the limiter', async () => {
    const app = buildApp({ max: 0, windowMs: 60000 });
    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await request(app).post('/api/links').send(payload).expect(201);
    }
  });

  test('invalid options fall back to the defaults', () => {
    const resolved = resolveRateLimitOptions({ max: 'lots', windowMs: -5 });
    expect(resolved.max).toBe(30);
    expect(resolved.windowMs).toBe(60000);
  });
});
