# FareFair API

PostgreSQL schema, seed pipeline, fare engine, trip-evidence API and admin console for
**FareFair**, a commuter-facing fare-transparency system for Cabadbaran City, Agusan del Norte.

One Node process serves three surfaces:

| Surface | Path | Audience |
| --- | --- | --- |
| Mobile API | `/v1/*` | The Flutter app |
| Admin console | `/admin/` | LGU / transport office staff |
| OpenAPI UI | `/docs` | Developers |

The production database is PostgreSQL (Neon); local development and the test suite run on
**PGlite**, the official PostgreSQL build compiled to WASM, against the same SQL.

---

## Architecture at a glance

```text
 Flutter app (Cabadbaran · tricycle only)
   ├── POST /v1/sync            save trips, fetch a newer fare seed
   ├── POST /v1/trips/status    ask which local trip ids the DB already holds
   └── GET  /health             keep-alive
                    │
                    ▼
 Admin console  ──►  Express API  ──►  PostgreSQL (Neon) / PGlite
 Swagger UI     ──►    │  ▲
                       │  └── seed pipeline (official 66-row tariff)
                       └───── optional LLM: explains a computed verdict, never prices
```

- **Fare authority.** Amounts come from the published fare rows, never from a model or a
  distance guess. The app treats the rows as a closed table; the API's `/v1/fare/estimate`
  also has a documented distance fallback for road classes.
- **Trip evidence.** Every synced trip keeps all printed basis rows, the basis text, the
  instrument id, a composed flag, the quoted amount and the reported payment.
- **Admin.** The console reads and writes the same `/v1` API, with bearer sessions and an
  append-only audit trail.

---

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

PGlite persists to `.pglite/` (git-ignored), so the seed survives restarts. `npm run db:reset`
drops and recreates only the `farefair` schema; stop the API before resetting because PGlite
holds a lock on its directory.

### Demo accounts

Set `SEED_DEMO_PASSWORD` (or the per-person overrides) before the first seed. No password is
committed to the repository; the API stores only a salted scrypt hash.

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

---

## Repository layout

```text
db/
  001_schema.sql              DDL, fare engine functions, ML tables, views
  002_security.sql            roles, grants, RLS decision
  data/                       official Cabadbaran tariff fixture
src/
  app.js                      Express application and static surfaces
  server.js                   bootstrap, auto-migrate / auto-seed
  seed.js                     official dataset -> PostgreSQL
  data/vehicle-catalog.js     global vehicle classes
  lib/
    auth.js                   scrypt, bearer sessions, roles, audit
    fare.js                   published-row lookup and pricing
    ml.js                     ridge OLS, metrics, features
    overcharge.js             expected-vs-paid classification
    serialize.js              snake_case -> camelCase
    trip-analysis.js          deterministic facts and narrative validation
  routes/                     catalog, fares, trips, analytics, auth, admin
  services/                   model training, LLM client, trip analysis
  scripts/                    reset, train, docs, security check
test/                         105 tests (integration, auth, analysis, overcharge, seed)
web/admin/                    console (HTML/CSS/JS, Lottie, snapshot tool)
docs/                         API inputs, OpenAPI, security, overcharge notes
render.yaml                   Render blueprint
```

---

## API surface

All reads are public. `/v1/admin/*`, `/v1/auth/accounts` and the write endpoints require
`Authorization: Bearer <token>`; each write is recorded in `audit_events` by the server.

### App-facing

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness + database check |
| `POST` | `/v1/sync` | Push saved trips, receive a newer fare seed |
| `POST` | `/v1/trips/status` | Which client trip ids the database already has |

### Catalog and fares

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/meta` | API metadata, focus city, row counts, endpoint index |
| `GET` | `/v1/cities` | City catalog |
| `GET` | `/v1/cities/:cityId` | Policy, matrix, ordinances, corridor |
| `GET` | `/v1/cities/:cityId/fare-policy` | Active policy (+ history) |
| `GET` | `/v1/cities/:cityId/fare-matrix` | Active or versioned matrix |
| `GET` | `/v1/cities/:cityId/fare-routes` | Published point-to-point rows |
| `GET` | `/v1/fare/routes` | Focus-city alias |
| `GET` | `/v1/vehicles` | Vehicle catalog |
| `GET` | `/v1/vehicles/:vehicleId` | Vehicle + per-city tariffs |
| `GET` | `/v1/ordinances` | Ordinances by city, status or vehicle |
| `GET` | `/v1/ordinances/:slug` | Ordinance detail |
| `POST` | `/v1/fare/estimate` | Published row first, documented distance fallback |
| `GET` | `/v1/fare/quotes/:quoteId` | Persisted quote |

### Trips and analysis

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/trips` | Filtered, paginated trips |
| `POST` | `/v1/trips` | Record a trip (fare computed server-side) |
| `GET` | `/v1/trips/:tripId` | Trip + points + quote + predictions + anomalies |
| `GET` | `/v1/trips/:tripId/analysis` | Rule-based analysis, optionally reworded |
| `PATCH` | `/v1/trips/:tripId/status` | Flag, dispute or complete |
| `GET` | `/v1/trips.csv` | CSV export |
| `GET` | `/v1/analytics/overview` | Totals, daily series, mix, top routes |
| `GET` | `/v1/analytics/fares` | Matrix vs observed fares |
| `GET` | `/v1/anomalies` | Open / resolved anomalies |
| `PATCH` | `/v1/anomalies/:anomalyId/resolve` | Resolve one |
| `GET` | `/v1/audit` | Audit trail |

### Auth and admin

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/auth/login` | 8-hour bearer token |
| `GET` | `/v1/auth/me` | Current account |
| `POST` | `/v1/auth/logout` | Revoke the session |
| `GET` | `/v1/auth/accounts` | Accounts (administrators only) |
| `PATCH` | `/v1/admin/cities/:cityId/fare-matrix/:vehicleId` | Update a tariff |
| `PUT` | `/v1/admin/cities/:cityId/fare-matrix/:vehicleId` | Replace a tariff |
| `PUT` | `/v1/admin/cities/:cityId/fare-routes/:rowNumber` | Replace one published row |
| `POST` | `/v1/admin/cities/:cityId/activate` | Move the focus city |
| `POST` | `/v1/admin/audit` | Append a console event |
| `GET` | `/admin/` | Admin console |
| `GET` | `/openapi.json` | OpenAPI 3.1 |
| `GET` | `/docs` | Swagger UI |

### Response contract

- Blank optional inputs fall back to documented defaults.
- Empty filters return `200` with empty payloads, not `404`.
- Unknown enums, malformed UUIDs/JSON and out-of-range numbers return `400`.
- Bodies above 2 MB return `413`.
- Every documented field is present; unknown values are `null`.

---

## Trip evidence

The mobile client sends the trip it priced; the server must not reshape it.

| Column | Meaning |
| --- | --- |
| `quoted_fare` | The amount the app quoted (per passenger × passengers) |
| `fare_paid` | What the passenger reported paying |
| `fare_rows` | **Every** printed row behind the amount |
| `fare_basis` | The receipt's basis text (`CTFRB…` or `S.C.O…`) |
| `instrument_id` | The instrument that governed the quote |
| `is_composed` | True when the quote was a 2- or 3-row composition |
| `exact_fare` | Kept for compatibility; now the quoted amount, not paid-or-minimum |

`POST /v1/sync` is idempotent per `client_trip_id`. A duplicate returns the same
acknowledgement and does not rewrite the stored evidence. `POST /v1/trips/status` answers
which of a device's ids already exist, so the app only queues what is missing.

---

## Fare engine

1. Resolve the trip to a printed origin–destination row.
2. If no row applies, the API's estimate endpoint may use the documented distance fallback;
   the mobile assessment does not — it reports "no printed row".
3. Apply the statutory or printed discount and the passenger count.
4. Compare with the reported payment using the coin-rounding tolerance.

Composed amounts (two rides through a hub, or three rides through Poblacion and the terminal)
are published *alternatives*. They are stored with `is_composed = true`; they are not a
compliance threshold.

The seeded tariff is the 17 July 2026 posting of **Special City Ordinance No. 2020-012**:
₱9.00 regular / ₱7.20 discounted minimum, a closed per-route table, no per-kilometre add-on.
Additional reference instruments (including the 24 September 2026 board matrix) ship in the
dataset for provenance; they do not change the seeded tariff.

---

## Admin console

`/admin/` is served by the same process, so its fetches are same-origin and write through the
authenticated API.

- Overview: trip volume, gaps, open anomalies.
- Cities: policy, matrix and published rows.
- Ordinances: status and text.
- Trips: filters, detail, status changes, CSV.
- Audit: append-only events.
- Settings: seed and session information.

The console uses HTML/CSS/JS with no build step. Lottie assets are vendored under
`web/admin/js/vendor/`.

---

## Testing

```bash
npm test                    # 105 tests, fresh PGlite per run
npm run security:check      # roles, grants, injection review
```

Coverage includes the catalog and fare routes, published-row and fallback pricing, validation
and 404s, quotes, ML prediction and retraining, trip filters and points, trip creation,
analysis, status changes, analytics, anomalies, audit, CSV, OpenAPI, seed governance, the
overcharge service, auth (scrypt, lockout, revocation, roles) and the admin console wiring.

---

## Configuration

Copy `.env.example` to `.env` (git-ignored). The important keys:

| Key | Purpose |
| --- | --- |
| `DB_DRIVER` | `pglite` (default) or `pg` |
| `DATABASE_URL` | PostgreSQL connection string for `pg` |
| `PORT` | HTTP port (default `4000`) |
| `ASSETS_DIR` | Directory holding the app datasets used by the seed |
| `ADMIN_DIR` | Directory holding the console |
| `AUTO_MIGRATE` / `AUTO_SEED` | Apply schema / seed on boot |
| `SEED_PASSWORD_*` | Per-person console passwords |
| `ADMIN_BASIC_AUTH` | Optional browser gate for console, docs and auth routes |
| `FAREFAIR_LLM_*` | Optional OpenAI-compatible provider for analysis wording |

The LLM is optional. With no key, analysis stays rule-based and fully offline. It explains a
computed verdict and never chooses or changes a fare.

---

## Deployment

`render.yaml` describes one free Render web service in Singapore:

- build: `npm ci --omit=dev`
- start: `node src/server.js`
- health check: `/health`
- database: external PostgreSQL (Neon), not Render's trial database
- secrets: `DATABASE_URL` and the three per-person seed passwords

The free instance sleeps when idle. The app pings `/health` and reconciles trips through
`/v1/trips/status`, so a cold start is paid before a rider needs a quote.

---

## Defense evidence and screens

The full rubric evidence is in [`docs/defense/`](docs/defense/README.md):

- [Rubric crosswalk](docs/defense/01_RUBRIC_CROSSWALK.md) — IT 108 / IT 110 / IT 120
- [IT 108 database pack](docs/defense/02_IT108_DATABASE_DEFENSE.md) — ERD, normalization, SQL, security, backup
- [IT 110 web systems pack](docs/defense/03_IT110_WEB_SYSTEMS_DEFENSE.md)
- [IT 120 presentation pack](docs/defense/04_IT120_PRESENTATION_DEFENSE.md)
- [Demo script](docs/defense/05_DEMO_SCRIPT.md) · [Q&A bank](docs/defense/06_QA_BANK.md)
- [Test evidence](docs/defense/07_TEST_EVIDENCE.md) · [Gap analysis](docs/defense/08_GAP_ANALYSIS_AND_MITIGATIONS.md)
- [ERD](docs/defense/diagrams/erd-core.png) · [Architecture](docs/defense/diagrams/architecture.png) · [Slides](docs/defense/FareFair_Defense_Deck.pdf)

| App map + offline pack | LGU ordinance |
| --- | --- |
| ![App map](docs/defense/assets/app-map-offline-ready.png) | ![LGU ordinance](docs/defense/assets/app-laws-2020.png) |

| Admin fares | Admin audit |
| --- | --- |
| ![Admin fares](docs/defense/assets/admin-fares.png) | ![Admin audit](docs/defense/assets/admin-audit.png) |

---

## Documentation

| File | Content |
| --- | --- |
| [`docs/OVERCHARGE.md`](docs/OVERCHARGE.md) | Expected-vs-paid model, hypotheses, tolerance |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Roles, grants, RLS decision, injection review |
| [`docs/API_INPUTS.md`](docs/API_INPUTS.md) | Field-by-field inputs for every operation |
| [`docs/openapi.json`](docs/openapi.json) | OpenAPI 3.1 with response examples |

---

## Deliberate limits

- Cabadbaran is the only seeded city. The schema and vehicle catalog stay multi-city;
  adding an LGU is a data update, not a schema change.
- The mobile app is tricycle-only and Cabadbaran-only; the API keeps the wider reference
  datasets and road-class fallbacks for tooling and future LGUs.
- The ML model is a consistency check on the seeded tariff, not a pricing authority.
- No account-creation or password-reset UI: accounts come from the seed, and a password change
  is a new scrypt hash in `admin_users`.
- GPS is stored as indexed lat/lng breadcrumbs, not PostGIS geometry, so the API runs on stock
  PostgreSQL and PGlite.
