const request = require('supertest');
const createApp = require('../src/app');
const MemoryStore = require('../src/store/memoryStore');

function buildApp() {
  return createApp(new MemoryStore());
}

describe('GET / (web page)', () => {
  test('serves the HTML page to browsers', async () => {
    const res = await request(buildApp())
      .get('/')
      .set('Accept', 'text/html')
      .expect(200)
      .expect('Content-Type', /text\/html/);

    expect(res.text).toContain('<title>ShortURL — Link Shortener</title>');
    // The page must offer the three things it exists for: create,
    // recent links, and per-link click inspection.
    expect(res.text).toContain('id="create-form"');
    expect(res.text).toContain('id="recent-list"');
    expect(res.text).toContain('id="inspect-form"');
  });

  test('sends a content security policy with the page', async () => {
    const res = await request(buildApp())
      .get('/')
      .set('Accept', 'text/html')
      .expect(200);

    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  test('still returns the JSON API index to API clients', async () => {
    const res = await request(buildApp())
      .get('/')
      .set('Accept', 'application/json')
      .expect(200);

    expect(res.body.name).toBe('link-shortener-api');
    expect(res.body.endpoints.create_link).toBe('POST /api/links');
  });

  test('defaults to JSON when the client expresses no preference', async () => {
    const res = await request(buildApp()).get('/').expect(200);
    expect(res.body.name).toBe('link-shortener-api');
  });

  test('the page does not shadow short-code redirects', async () => {
    const app = buildApp();
    const created = await request(app)
      .post('/api/links')
      .send({ url: 'https://example.com/landing' })
      .expect(201);

    await request(app)
      .get(`/${created.body.code}`)
      .set('Accept', 'text/html')
      .expect(302)
      .expect('Location', 'https://example.com/landing');
  });
});
