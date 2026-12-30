const request = require('supertest');
const createApp = require('../src/app');
const MemoryStore = require('../src/store/memoryStore');

function buildApp(options) {
  const store = new MemoryStore();
  return { store, app: createApp(store, options) };
}

describe('POST /api/links', () => {
  test('creates a short link and returns 201 with its details', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/some/long/page?ref=newsletter' })
      .expect(201);

    expect(res.body.code).toMatch(/^[A-Za-z0-9]{7}$/);
    expect(res.body.short_url).toContain(`/${res.body.code}`);
    expect(res.body.original_url).toBe(
      'https://example.com/some/long/page?ref=newsletter'
    );
    expect(res.body.clicks).toBe(0);
    expect(res.body.created_at).toBeTruthy();
  });

  test('rejects an invalid URL with the standard error shape', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/api/links')
      .send({ url: 'not-a-url' })
      .expect(400);
    expect(res.body.error.code).toBe('validation_error');
    expect(res.body.error.message).toBeTruthy();
  });

  test('rejects a missing url and non-http schemes', async () => {
    const { app } = buildApp();
    await request(app).post('/api/links').send({}).expect(400);
    await request(app)
      .post('/api/links')
      .send({ url: 'javascript:alert(1)' })
      .expect(400);
  });

  test('rejects malformed JSON with a 400, not a 500', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/api/links')
      .set('Content-Type', 'application/json')
      .send('{not json')
      .expect(400);
    expect(res.body.error.code).toBe('validation_error');
  });

  test('retries with a fresh code when the generated code collides', async () => {
    const codes = ['takenAA', 'takenAA', 'freshBB'];
    let index = 0;
    const { app, store } = buildApp({
      generateCode: () => codes[Math.min(index++, codes.length - 1)],
    });
    await store.createLink({ code: 'takenAA', originalUrl: 'https://example.com/first' });

    const res = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/second' })
      .expect(201);
    expect(res.body.code).toBe('freshBB');
  });

  test('gives up after repeated collisions instead of looping forever', async () => {
    const { app, store } = buildApp({ generateCode: () => 'always1' });
    await store.createLink({ code: 'always1', originalUrl: 'https://example.com/first' });

    const res = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/second' })
      .expect(500);
    expect(res.body.error.code).toBe('code_generation_failed');
  });
});

describe('GET /:code', () => {
  test('redirects to the destination and records the click', async () => {
    const { app } = buildApp();
    const created = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/destination' })
      .expect(201);
    const { code } = created.body;

    const redirect = await request(app)
      .get(`/${code}`)
      .set('Referer', 'https://news.example.com/')
      .expect(302);
    expect(redirect.headers.location).toBe('https://example.com/destination');
    expect(redirect.headers['cache-control']).toBe('no-store');

    const details = await request(app).get(`/api/links/${code}`).expect(200);
    expect(details.body.clicks).toBe(1);

    await request(app).get(`/${code}`).expect(302);
    const afterSecond = await request(app).get(`/api/links/${code}`).expect(200);
    expect(afterSecond.body.clicks).toBe(2);
  });

  test('returns 404 for an unknown or malformed code', async () => {
    const { app } = buildApp();
    const unknown = await request(app).get('/zzzzzzz').expect(404);
    expect(unknown.body.error.code).toBe('link_not_found');
    await request(app).get('/ab').expect(404);
    await request(app).get('/api/links/zzzzzzz').expect(404);
  });

  test('still redirects when click recording fails', async () => {
    const { app, store } = buildApp();
    const created = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/destination' })
      .expect(201);
    store.recordClick = async () => {
      throw new Error('database unavailable');
    };

    const redirect = await request(app).get(`/${created.body.code}`).expect(302);
    expect(redirect.headers.location).toBe('https://example.com/destination');
  });
});

describe('GET /api/links', () => {
  test('lists links newest first and honours the limit', async () => {
    const { app } = buildApp();
    for (const n of [1, 2, 3]) {
      await request(app)
        .post('/api/links')
        .send({ url: `https://example.com/${n}` })
        .expect(201);
    }

    const all = await request(app).get('/api/links').expect(200);
    expect(all.body.links).toHaveLength(3);
    expect(all.body.links[0].original_url).toBe('https://example.com/3');

    const limited = await request(app).get('/api/links?limit=2').expect(200);
    expect(limited.body.links).toHaveLength(2);
  });

  test('rejects an invalid limit', async () => {
    const { app } = buildApp();
    await request(app).get('/api/links?limit=0').expect(400);
    await request(app).get('/api/links?limit=abc').expect(400);
  });
});

describe('service endpoints', () => {
  test('GET / describes the API and GET /health reports ok', async () => {
    const { app } = buildApp();
    const root = await request(app).get('/').expect(200);
    expect(root.body.name).toBe('link-shortener-api');
    await request(app).get('/health').expect(200, { status: 'ok' });
  });

  test('unknown API routes return the standard 404 shape', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/nope').expect(404);
    expect(res.body.error.code).toBe('not_found');
  });
});
