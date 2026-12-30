# Link Shortener API

A REST API that turns long URLs into short codes, redirects each code
to its destination, and records every click. Built with Node.js,
Express and PostgreSQL. No ORM — the SQL is written by hand and every
query is parameterized.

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
- Only `http` and `https` destinations are accepted, and URLs with
  embedded credentials are rejected.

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
  "created_at": "2026-12-29T15:20:00.000Z"
}
```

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

## Tests

```bash
npm test
```

The suite runs against the in-memory store, which implements the same
interface as the PostgreSQL store, so no database is needed to run it.
It covers code generation, URL validation, creation, collision retry,
redirects, click counting, and the error shape.

## Project structure

```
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
  middleware/
    errorHandler.js      Single error shape, 404 handling
db/schema.sql            links and clicks tables
tests/                   Jest + Supertest suite
```

## Roadmap

- Custom aliases and link expiry
- Per-link click analytics (by day, referrer, user agent)
- Rate limiting on link creation and abuse checks
- A minimal page to create and inspect links
- Deployment on a subdomain
