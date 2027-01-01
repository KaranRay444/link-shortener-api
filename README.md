# Link Shortener API

A link shortener with a small web page and a REST API: it turns long
URLs into short codes, redirects each code to its destination, and
records every click. Built with Node.js, Express and PostgreSQL.
No ORM — the SQL is written by hand and every query is parameterized.

Opening `/` in a browser serves the page — create a link (with an
optional custom alias and expiry), copy the short URL, see recent
links, and inspect any link's clicks with a 30-day chart. API clients
asking for JSON get the API index at the same path, so the page and
the API share one service with no build step.

## How it works

- Short codes are 7 characters of base62 (about 3.5 trillion possible
  codes), generated with `crypto.randomInt` so every code is equally
  likely.
- Collisions are handled insert-first: the unique constraint on
  `links.code` decides whether a code is free, and the API retries
  with a fresh code when it is not. This stays correct under
  concurrent requests, unlike a check-then-insert sequence.
- Redirects are `302` with `Cache-Control: no-store`, so browsers come
  back on every visit and clicks keep being counted.
- A click records the time, referrer and user agent. No IP address is
  stored. If recording a click fails, the visitor is still redirected.
- Only `http` and `https` destinations are accepted, URLs with
  embedded credentials are rejected, and destinations on loopback,
  private or link-local addresses (including odd spellings such as
  `0x7f000001`) cannot be shortened.
- Link creation is rate-limited per client IP (30 per minute by
  default): it is the only unauthenticated write, so it is where
  abuse would land. Reads and redirects are not limited.
- A link can use a custom alias (`launch-day`) instead of a generated
  code, and can carry an expiry time. Expired links answer `410 Gone`
  and record no click.

## API

### Create a link

```http
POST /api/links
Content-Type: application/json

{ "url": "https://example.com/some/long/page?ref=newsletter" }
```

```json
{
  "code": "aB3x9Qz",
  "short_url": "http://localhost:3000/aB3x9Qz",
  "original_url": "https://example.com/some/long/page?ref=newsletter",
  "clicks": 0,
  "created_at": "2026-12-29T15:20:00.000Z",
  "expires_at": null,
  "expired": false
}
```

Two optional fields change how a link is created:

```json
{ "url": "https://example.com/launch", "alias": "launch-day",
  "expires_at": "2027-01-15T00:00:00.000Z" }
```

`alias` is 3-32 characters (letters, digits, hyphens, underscores) and
must be free — a taken alias returns `409` with code `alias_taken`.
`expires_at` is an ISO 8601 timestamp in the future, at most five
years out; after it passes, the short link returns `410` with code
`link_expired` instead of redirecting.

Creation responses carry `RateLimit-Limit`, `RateLimit-Remaining` and
`RateLimit-Reset` headers. Past the limit, creation returns `429` with
code `rate_limited` and a `Retry-After` header. The limit is per
client IP and per process, so a multi-instance deployment would need
a shared store to make it global.

### Redirect

```http
GET /aB3x9Qz        ->  302 Location: https://example.com/some/long/page?ref=newsletter
```

### Link details and recent links

```http
GET /api/links/aB3x9Qz     one link, including its click count
GET /api/links?limit=20    recent links, newest first (max 100)
GET /health                liveness and store connectivity
```

### Click analytics

```http
GET /api/links/aB3x9Qz/analytics?days=30
```

Returns total clicks, clicks in the requested range (1-90 UTC days,
default 30), a continuous `clicks_by_day` series with zero-filled
days, the last click time, and the top referrers and user agents in
range.

Errors use one shape everywhere:

```json
{ "error": { "code": "validation_error", "message": "Only http and https URLs can be shortened." } }
```

## Running locally

Requires Node.js 18 or newer.

```bash
npm install
cp .env.example .env   # set DATABASE_URL to your PostgreSQL
npm start
```

Without `DATABASE_URL` the server runs on an in-memory store and all
links are lost on restart — useful for a quick look, not for real use.
The database schema in `db/schema.sql` is applied automatically on
first use; it is idempotent, so there is no separate migration step.

With Docker:

```bash
docker compose up --build
```

This starts the API on port 3000 with a PostgreSQL 16 container.

## Configuration

| Variable       | Purpose                                                        |
| -------------- | -------------------------------------------------------------- |
| `DATABASE_URL` | PostgreSQL connection string. Unset means in-memory store.     |
| `BASE_URL`     | Public base URL used in `short_url` responses. Defaults to the request host. |
| `PORT`         | Port to listen on. Defaults to 3000.                           |
| `PGSSL`        | Set to `true` to force SSL to PostgreSQL. SSL is also enabled when the connection string contains `sslmode=require`. |
| `RATE_LIMIT_MAX` | Links one client IP may create per window. Defaults to 30; `0` disables limiting. |
| `RATE_LIMIT_WINDOW_MS` | Rate-limit window in milliseconds. Defaults to 60000. |

## Tests

```bash
npm test
```

The suite runs against the in-memory store, which implements the same
interface as the PostgreSQL store, so no database is needed to run it.
It covers code generation, URL validation (including private-address
rejection), creation, collision retry, custom aliases, expiry,
redirects, click counting, analytics, rate limiting, the error shape,
and the web page (HTML for browsers, JSON for API clients).

## Project structure

```
public/index.html        Web page (create, recent links, click chart)
src/
  app.js                 Express app factory (store injected)
  server.js              Entry point, environment loading
  routes/links.js        Create, list, details, redirect
  store/
    index.js             Store selection (PostgreSQL or in-memory)
    postgresStore.js     PostgreSQL implementation
    memoryStore.js       In-memory implementation (tests, local runs)
  utils/
    shortCode.js         Base62 code generation and validation
    validateUrl.js       Destination URL validation
    linkOptions.js       Custom alias and expiry validation
  middleware/
    errorHandler.js      Single error shape, 404 handling
    rateLimit.js         Per-client creation rate limit
db/schema.sql            links and clicks tables
tests/                   Jest + Supertest suite
```

## Roadmap

- Deployment on a subdomain
