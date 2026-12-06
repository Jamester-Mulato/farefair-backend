<div align="center">

# FareFair API

**The fare authority, evidence store, and LGU console behind FareFair.**

PostgreSQL schema, seed pipeline, fare engine, trip-evidence API, AI ordinance
reader, and admin console for a commuter fare-transparency system in
Cabadbaran City.

[![Node](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![CI](https://github.com/Jamester-Mulato/farefair-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/Jamester-Mulato/farefair-backend/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-2F6F4E.svg)](LICENSE)
[![App](https://img.shields.io/badge/Flutter-farefair--app-02569B?logo=flutter&logoColor=white)](https://github.com/Jamester-Mulato/farefair-app)

</div>

| Facilities workspace | Fare matrix | Ordinance review |
| --- | --- | --- |
| ![Admin overview](docs/screenshots/admin-overview.png) | ![Admin fares](docs/screenshots/admin-fares.png) | ![Admin ordinances](docs/screenshots/admin-ordinances.png) |

## What it is

One Node process serves three surfaces:

| Surface | Path | Audience |
| --- | --- | --- |
| Mobile API | `/v1/*` | The Flutter app |
| Admin console | `/admin/` | LGU and transport-office staff |
| OpenAPI UI | `/docs` | Developers |

Production uses PostgreSQL (Neon). Local development and the test suite run on
**PGlite**, the official PostgreSQL build compiled to WASM, against the same
SQL.

- **Fare authority.** Amounts come from the published fare rows, never from a
  model or a distance guess. The app treats the rows as a closed table; the
  API's `/v1/fare/estimate` also has a documented distance fallback for road
  classes.
- **Trip evidence.** Every synced trip keeps all printed basis rows, the basis
  text, the instrument id, a composed flag, the quoted amount, and the reported
  payment.
- **Seed governance.** Validate, compile, publish, roll back. Every version is
  hashed and audited; rollback publishes the older payload as a **new** version
  so clients cannot ignore it.
- **AI ordinance reader.** Typed PDFs, DOCX tables, and scanned PDFs are
  classified and read; every row goes to admin review before apply.
- **Admin.** Bearer sessions, role/city scope, and an append-only audit trail.

## Architecture

```text
 Flutter app (Cabadbaran tricycle)
   ├─ POST /v1/sync            save trips, fetch a newer fare seed
   ├─ POST /v1/trips/status    ask which local trip ids the DB already holds
   └─ GET  /health             keep-alive

 Admin console  ──►  Express 5 API  ──►  PostgreSQL (Neon) / PGlite
 Swagger UI     ──►        │
                           ├─ seed pipeline (official tariff)
                           └─ ordinance upload → AI read → review → apply
```

## Quick start

Requires **Node 20+**.

```bash
npm install
npm run db:reset     # create the schema and seed Cabadbaran
npm start            # http://localhost:4000
```

Then open:

- <http://localhost:4000/admin/> — admin console
- <http://localhost:4000/docs> — Swagger UI
- <http://localhost:4000/health> — liveness + database check

PGlite persists to `.pglite/` (git-ignored), so the seed survives restarts.
`npm run db:reset` drops and recreates only the `farefair` schema; stop the API
before resetting because PGlite holds a lock on its directory.

### Demo accounts

Set `SEED_DEMO_PASSWORD` (or the per-person overrides) before the first seed. No
password is committed; the API stores only a salted scrypt hash.

| Login | Role |
| --- | --- |
| `jamestermulato@csucc.eu.ph` | administrator |
| `airasandigan@csucc.eu.ph` | administrator |
| `samyangao@csucc.eu.ph` | administrator |

### Real PostgreSQL

```bash
docker compose up -d          # PostgreSQL 17 on :5432
# .env
DB_DRIVER=pg
DATABASE_URL=postgres://farefair:your-local-password@localhost:5432/farefair
npm run db:reset:pg
```

A single pgAdmin-ready SQL file can be generated with `npm run db:sql`.

## API surface

All reads are public. `/v1/admin/*`, `/v1/auth/accounts`, and the write
endpoints require `Authorization: Bearer <token>`; each write is recorded in
`audit_events` by the server.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness + database check |
| `POST` | `/v1/sync` | Push saved trips, receive a newer fare seed |
| `POST` | `/v1/trips/status` | Which client trip ids the database already has |
| `GET` | `/v1/meta` | API metadata, focus city, row counts, endpoint index |
| `GET` | `/v1/cities/:cityId/fare-routes` | Published point-to-point rows |
| `POST` | `/v1/fare/estimate` | Published row first, documented distance fallback |
| `GET` | `/v1/trips/:tripId/analysis` | Rule-based analysis, optionally reworded |
| `GET` | `/v1/analytics/overview` | Totals, daily series, mix, top routes |
| `GET` | `/v1/audit` | Append-only audit trail |
| `POST` | `/v1/auth/login` | 8-hour bearer token |
| `PATCH` | `/v1/admin/cities/:cityId/fare-matrix/:vehicleId` | Update a tariff |
| `PUT` | `/v1/admin/cities/:cityId/fare-routes/:rowNumber` | Replace one published row |
| `GET` | `/admin/` | Admin console |
| `GET` | `/openapi.json` | OpenAPI 3.1 |
| `GET` | `/docs` | Swagger UI |

Full input contracts are in [`docs/API_INPUTS.md`](docs/API_INPUTS.md) and
[`docs/openapi.json`](docs/openapi.json).

## Repository layout

```text
db/
  001_schema.sql              DDL, fare engine functions, ML tables, views
  002_security.sql            roles, grants, RLS decision
  data/                       official Cabadbaran tariff fixture
  migrations/                 incremental schema changes
src/
  app.js                      Express application and static surfaces
  server.js                   bootstrap, auto-migrate / auto-seed
  seed.js                     official dataset -> PostgreSQL
  data/vehicle-catalog.js     global vehicle classes
  lib/                        auth, fare, ML, overcharge, serialization, validation
  routes/                     catalog, fares, trips, analytics, auth, admin
  services/                   model training, LLM client, ordinance reader
  scripts/                    reset, train, docs, security check
test/                         integration, auth, analysis, overcharge, seed
web/admin/                    console (HTML/CSS/JS, no build step)
docs/                         API inputs, OpenAPI, security, screenshots
render.yaml                   Render blueprint
```

## Fare engine

1. Resolve the trip to a printed origin–destination row.
2. If no row applies, the estimate endpoint may use the documented distance
   fallback; the mobile assessment reports "no printed row" instead.
3. Apply the statutory or printed discount and the passenger count.
4. Compare with the reported payment using the coin-rounding tolerance.

Composed amounts (two rides through a hub, or three rides through Poblacion and
the terminal) are published alternatives. They are stored with
`is_composed = true`; they are not a compliance threshold.

The seeded tariff is the 17 July 2026 posting of **Special City Ordinance No.
2020-012**: ₱9.00 regular / ₱7.20 discounted minimum, a closed per-route table,
no per-kilometre add-on. Additional reference instruments, including the 24
September 2026 board matrix, ship in the dataset for provenance.

## Admin console

`/admin/` is served by the same process, so its fetches are same-origin and
write through the authenticated API.

- Overview: trip volume, gaps, open anomalies.
- Cities: policy, matrix, and published rows.
- Ordinances: status, text, uploads, and review rows.
- Trips: filters, detail, status changes, CSV.
- Audit: append-only events.
- Settings: seed and session information.

The console uses HTML/CSS/JS with no build step. Lottie assets are vendored
under `web/admin/js/vendor/`.

## Testing

```bash
npm test                    # 113 tests, fresh PGlite per run
npm run security:check      # roles, grants, injection review
```

The suite covers the catalog and fare routes, published-row and fallback
pricing, validation and 404s, quotes, ML prediction and retraining, trip filters
and points, trip creation, analysis, status changes, analytics, anomalies,
audit, CSV, OpenAPI, seed governance, overcharge, auth (scrypt, lockout,
revocation, roles), the ordinance reader, and the admin console wiring.

## Configuration

Copy `.env.example` to `.env` (git-ignored). Important keys:

| Key | Purpose |
| --- | --- |
| `DB_DRIVER` | `pglite` (default) or `pg` |
| `DATABASE_URL` | PostgreSQL connection string for `pg` |
| `PORT` | HTTP port (default `4000`) |
| `ASSETS_DIR` | Directory holding the app datasets used by the seed |
| `ADMIN_DIR` | Directory holding the console |
| `AUTO_MIGRATE` / `AUTO_SEED` | Apply schema / seed on boot |
| `SEED_PASSWORD_*` | Per-person console passwords |
| `ADMIN_BASIC_AUTH` | Optional browser gate for console, docs, and auth routes |
| `FAREFAIR_LLM_*` | Optional OpenAI-compatible provider for analysis wording |

The LLM is optional. With no key, analysis stays rule-based and fully offline.
It explains a computed verdict and never chooses or changes a fare.

## Deployment

`render.yaml` describes one Render web service in Singapore:

- build: `npm ci --omit=dev`
- start: `node src/server.js`
- health check: `/health`
- database: external PostgreSQL (Neon)
- secrets: `DATABASE_URL` and the seed passwords

The free instance sleeps when idle. The app pings `/health` and reconciles trips
through `/v1/trips/status`, so a cold start is paid before a rider needs a quote.

## Documentation

- [API docs index](docs/README.md)
- [Case study and product docs](https://github.com/Jamester-Mulato/farefair-app/tree/main/docs)

## Related repository

- **Flutter app:** [farefair-app](https://github.com/Jamester-Mulato/farefair-app)

## Team

- **Jamester C. Mulato** — backend, database, fare engine, seed governance, AI pipeline, deployment
- **Aira Sandigan** — LGU workflow, ordinance review, seed publishing, QA
- **Sam Yangao** — mobile app, fare reference, trip evidence, offline map, UI/UX

## License

MIT — see [LICENSE](LICENSE).
