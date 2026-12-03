# IT 108 — Database defense pack

**Project:** FareFair — fare transparency and overcharging detection for Cabadbaran City tricycle commuters
**Database:** PostgreSQL 17 (production: Neon; tests: PGlite, the PostgreSQL build compiled to WASM)
**Backend:** Node.js 22 / Express 5 REST API
**Evidence:** `backend/db/001_schema.sql`, `backend/db/002_security.sql`, `backend/db/migrations/`, `docs/defense/DATA_DICTIONARY.md`, `docs/defense/sql/`

> **Course-language note.** The IT 108 rubric names FastAPI. The production API is Express 5 with the same REST/JSON/PostgreSQL contract, OpenAPI 3.1, Zod validation and parameterized SQL. Section 10 gives the exact answer and the mapping; do not hide this. The database work is the same regardless of the HTTP framework.

---

## 1. What to open first

1. `docs/defense/diagrams/erd-core.png` — the fare and trip domain.
2. `docs/defense/diagrams/erd-governance.png` — users, audit, seeds, uploads, ML.
3. `backend/db/001_schema.sql` — the actual DDL, functions, views and triggers.
4. `docs/defense/DATA_DICTIONARY.md` — all 28 tables / 310 columns.
5. `docs/defense/sql/defense_demo.sql` — runnable evidence.
6. `backend/docs/SECURITY.md` — roles, GRANT/REVOKE, RLS decision, SQL-injection review.

---

## 2. Database at a glance

| Object | Count / evidence |
| --- | --- |
| Tables | 28 (core fare, trips, ML, auth, audit, seeds, uploads) |
| Columns | 310 |
| Views | 7 |
| Functions | 6 (`fn_place_key`, `fn_lookup_fare_route`, `fn_calculate_fare`, `fn_predict_fare`, `fn_touch_updated_at`, `audit_events_immutable`) |
| Triggers | `audit_events_no_update`; `*_touch` on cities, provenance, vehicles, ordinances, admin users |
| Migrations | `001_client_trip_evidence.sql`, `002_admin_login_lockout.sql`, `003_ordinance_status.sql` |
| Active-row rules | partial unique indexes on focus city, active policy, active matrix, one published seed |
| Money / distance | `NUMERIC(10,2)` / `NUMERIC(7,2)` |
| Audit | append-only `audit_events` with before/after JSONB and a database trigger |

The design deliberately separates **operational facts** (normalized tables) from **immutable evidence snapshots** (`seed_artifacts.payload`, `audit_events.before_data/after_data`, `fare_quotes`). That is the main design decision to defend.

---

## 3. ERD

### 3.1 Core fare + trip ERD

![Core ERD](diagrams/erd-core.png)

**Reading the core:**
`cities` → `ordinances` → `fare_policy_versions` → `fare_matrix_versions` → `fare_matrix_entries` / `fare_matrix_routes`.

A trip stores **which matrix version and policy version priced it**. That is why an old receipt remains explainable after the LGU publishes a new ordinance. `trips` also stores `client_trip_id`, `device_id`, `seed_version`, `quoted_fare`, `fare_paid`, `fare_rows`, `fare_basis`, `instrument_id` and `is_composed`.

### 3.2 Governance + security + ML ERD

![Governance ERD](diagrams/erd-governance.png)

`admin_users` → `admin_sessions`; every write → `audit_events`; every seed → `seed_artifacts` → `seed_events`; every upload → `ordinance_uploads` → `ordinance_rows`; ML models → model versions → predictions; trips → training samples.

---

## 4. Normalization explanation

### 4.1 First normal form (1NF)

Every operational column is atomic: one city id, one vehicle id, one amount, one timestamp. Repeating groups are moved into child tables:

- `ordinance_vehicle_applicability` (a multi-valued “which vehicles does this ordinance cover?”)
- `fare_matrix_entries` (one row per matrix × vehicle)
- `fare_matrix_routes` (one row per printed fare row)
- `trip_points` (one row per GPS breadcrumb)
- `ordinance_rows` (one row per candidate row read from a document)

**Documented exceptions:** `audit_events.detail`, `seed_artifacts.payload`, `fare_quotes` ML feature JSON and `ordinance_uploads.ocr_text` are JSONB. They are immutable evidence snapshots or flexible provider metadata, not attributes that other tables join on. The relational keys remain in normal columns.

### 4.2 Second normal form (2NF)

Composite-key tables have no partial dependency:

| Table | Composite key | Non-key attributes depend on… |
| --- | --- | --- |
| `fare_matrix_entries` | `(matrix_version_id, vehicle_type_id)` | the whole pair: base fare, per-km rate, minimum, capacity |
| `fare_matrix_routes` | `(matrix_version_id, vehicle_type_id, row_number)` | the whole row: from/to, regular/discounted fare, remark |
| `trip_points` | `(trip_id, seq)` | the point: time, lat, lng |
| `ordinance_rows` | `(upload_id, row_number)` | the candidate row: from/to, amount, page, confidence |

### 4.3 Third normal form (3NF)

Transitive dependencies are removed:

- City name/province/region live in `cities`, not repeated in `trips`.
- Vehicle name/capacity live in `vehicle_types`.
- Ordinance title/number/status live in `ordinances`.
- Discount rate/leeway live in `fare_policy_versions`.
- Matrix tariff lives in `fare_matrix_entries`; printed route rows live in `fare_matrix_routes`.
- The active matrix/policy is a status on the version row, not a boolean duplicated on every child.

### 4.4 BCNF / candidate keys

The main tables are in BCNF: `cities.id`, `ordinances.id`, `ordinances.(city_id, external_id)`, `fare_policy_versions.(city_id, version)`, `fare_matrix_versions.(city_id, version)`, `fare_matrix_routes.(matrix_version_id, vehicle_type_id, row_number)`, `trips.id`, `trips.reference`, `trips.client_trip_id` (partial unique), `admin_users.id`, `admin_users.lower(email)` are candidate keys. The only non-key determinants are the intentional “one active” rules enforced by partial unique indexes:

```sql
CREATE UNIQUE INDEX fare_policy_one_active_idx
  ON fare_policy_versions (city_id) WHERE status = 'active';
CREATE UNIQUE INDEX fare_matrix_one_active_idx
  ON fare_matrix_versions (city_id) WHERE status = 'active';
CREATE UNIQUE INDEX seed_artifacts_one_published
  ON seed_artifacts (city_id, vehicle_type_id) WHERE status = 'published';
```

### 4.5 Deliberate denormalization (and why it is defensible)

| Snapshot | Why it is not normalized away |
| --- | --- |
| `seed_artifacts.payload` | A published seed must be byte-for-byte reproducible even if the live matrix changes later. It is an immutable release artifact. |
| `audit_events.before_data/after_data` | The audit trail must reconstruct the exact row image at the time of the action. Joining to current rows would show the wrong values. |
| `fare_quotes` | A quote is a historical price offer; it stores the matrix/policy ids and the computed amounts so it can be replayed. |
| `trips.fare_rows`, `fare_basis` | The receipt’s printed basis must survive a later ordinance change. |
| `ordinance_uploads.ocr_text` | Page images/text are review evidence for the admin; they are not queried relationally. |

**One-sentence defense:** “The operational schema is in 3NF/BCNF; the JSONB columns are immutable audit/release snapshots, not a shortcut for missing relationships.”

---

## 5. SQL and advanced database features

### 5.1 Joins

The active matrix query joins city → matrix version → vehicle entry → vehicle type and aggregates printed routes:

```sql
SELECT c.display_name, mv.version, vt.name, e.base_fare, e.per_km_rate,
       COUNT(r.row_number) AS printed_routes
FROM cities c
JOIN fare_matrix_versions mv ON mv.city_id = c.id AND mv.status = 'active'
JOIN fare_matrix_entries e ON e.matrix_version_id = mv.id AND e.active
JOIN vehicle_types vt ON vt.id = e.vehicle_type_id
LEFT JOIN fare_matrix_routes r
  ON r.matrix_version_id = mv.id AND r.vehicle_type_id = e.vehicle_type_id
WHERE c.id = 'cabadbaran'
GROUP BY c.display_name, mv.version, vt.name, e.base_fare, e.per_km_rate;
```

### 5.2 Subqueries and CTEs

`fn_lookup_fare_route` uses a CTE (`active_route`, `resolved`, `legs`) and `CROSS JOIN LATERAL regexp_split_to_table` to handle labels like `Poblacion or Terminal` and `vice versa`:

```sql
WITH active_route AS (
  SELECT r.*
  FROM fare_matrix_routes r
  JOIN fare_matrix_versions mv ON mv.id = r.matrix_version_id
  WHERE mv.city_id = p_city_id AND mv.status = 'active'
    AND r.vehicle_type_id = p_vehicle_id
), resolved AS (
  SELECT COALESCE(
    (SELECT a.place_key FROM fare_place_aliases a
      WHERE a.city_id = p_city_id AND a.alias_key = fn_place_key(p_origin)),
    fn_place_key(p_origin)) AS origin_key, ...
)
SELECT ... FROM legs l CROSS JOIN resolved
WHERE (l.origin_key = resolved.origin_key AND l.destination_key = resolved.destination_key)
   OR (l.bidirectional AND l.origin_key = resolved.destination_key AND l.destination_key = resolved.origin_key)
ORDER BY ... LIMIT 1;
```

The top-destinations demo is a simpler CTE + aggregate:

```sql
WITH active_routes AS (
  SELECT r.* FROM fare_matrix_routes r
  JOIN fare_matrix_versions mv ON mv.id = r.matrix_version_id
  WHERE mv.city_id = 'cabadbaran' AND mv.status = 'active'
    AND r.vehicle_type_id = 'tricycle'
)
SELECT to_label, COUNT(*) AS row_count, MIN(regular_fare), MAX(regular_fare)
FROM active_routes GROUP BY to_label ORDER BY row_count DESC LIMIT 15;
```

### 5.3 Views

| View | Purpose |
| --- | --- |
| `v_city_catalog` | City + active policy/matrix + counts |
| `v_active_fare_matrix` | One read model for the active matrix |
| `v_official_fare_routes` | Printed rows with city/vehicle labels |
| `v_ordinance_catalog` | Ordinance + vehicle applicability array |
| `v_trip_enriched` | Trip + city/vehicle/discount labels + open anomaly count |
| `v_fare_compliance` | Trip fare vs customary cap |
| `v_model_leaderboard` | Model versions + metrics |

### 5.4 Functions

- `fn_calculate_fare(city, vehicle, distance, passengers, pakyaw, discount)` — PL/pgSQL; resolves the active matrix and policy, computes base + distance + seat units + discount + leeway, and returns the fare band. This is the single arithmetic source for API and app.
- `fn_predict_fare(...)` — loads the active model version, builds the feature JSON in SQL, applies the coefficients, and returns a prediction + 95% band + confidence.
- `fn_lookup_fare_route(...)` — SQL function; alias-aware route resolver.
- `fn_place_key(text)` — immutable normalization function used by aliases and lookups.
- `fn_touch_updated_at()` and `audit_events_immutable()` — trigger functions.

### 5.5 Procedures

The production API uses SQL functions and **service-layer transactions**; it does not need a stored procedure because transaction boundaries belong to the request handler. For the rubric, `docs/defense/sql/procedure_trigger_demo.sql` provides a callable `pr_demo_set_trip_status` procedure:

```sql
CREATE OR REPLACE PROCEDURE pr_demo_set_trip_status(
  p_trip_id UUID, p_status trip_status, p_reason TEXT
) LANGUAGE plpgsql AS $$
BEGIN
  UPDATE trips SET status = p_status, flag_reason = p_reason WHERE id = p_trip_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trip % not found', p_trip_id; END IF;
  INSERT INTO audit_events (...) VALUES (...);
END; $$;
```

### 5.6 Triggers

- `audit_events_no_update` — `BEFORE UPDATE OR DELETE ON audit_events` raises `audit_events is append-only`. This is the database-level guarantee behind the audit trail.
- `cities_touch`, `city_provenance_touch`, `vehicle_types_touch`, `ordinances_touch`, `admin_users_touch` — maintain `updated_at`.

### 5.7 DML and data integrity

The schema uses `CHECK` constraints for amounts, coordinates, passenger counts, discount bounds, `discounted_fare <= regular_fare`, and positive versions. `UNIQUE` constraints protect `trips.reference`, `trips.client_trip_id` (partial), `admin_users.lower(email)`, seed version per city/vehicle, and one published seed. Foreign keys use `ON DELETE CASCADE` where child data is owned (trip points, ordinance rows) and `RESTRICT` where history must survive (trips → city/vehicle/matrix/policy).

---

## 6. Transactions and ACID

### 6.1 Where transactions are used

- **Trip sync** (`backend/src/routes/trips.js`): one transaction inserts the trip, points and quote/anomaly, then acknowledges the client id.
- **Ordinance apply** (`backend/src/services/ordinance-service.js`): one transaction updates/inserts rows, deletes rows the document no longer prints, updates the ordinance title/number, writes the audit row and marks the upload applied.
- **Seed compile/publish/rollback** (`backend/src/services/seed-service.js`): one transaction inserts the artifact, moves the published pointer and writes the event/audit.
- **Admin fare edits**: update + audit in one transaction.

### 6.2 COMMIT demonstration

```sql
BEGIN;
UPDATE cities SET display_name = display_name WHERE id = 'cabadbaran';
SELECT id, display_name, updated_at FROM cities WHERE id = 'cabadbaran';
COMMIT;
```

### 6.3 ROLLBACK demonstration

```sql
BEGIN;
UPDATE cities SET display_name = 'Cabadbaran [TRANSACTION TEST]' WHERE id = 'cabadbaran';
SELECT id, display_name FROM cities WHERE id = 'cabadbaran';  -- visible inside the transaction
ROLLBACK;
SELECT id, display_name FROM cities WHERE id = 'cabadbaran';  -- original value restored
```

### 6.4 ACID explanation

- **Atomicity:** the apply/compile transaction either writes all rows + audit + status or rolls back entirely.
- **Consistency:** constraints and validation run before commit; the one-published-seed partial unique index prevents two live seeds.
- **Isolation:** PostgreSQL default READ COMMITTED; conflicting writes serialize on row locks/unique indexes. Two admins publishing at once cannot both leave a published row; the unique index rejects the second.
- **Durability:** committed transactions are WAL-backed; production Neon provides point-in-time recovery.

### 6.5 Conflict handling

- Duplicate `client_trip_id`: unique partial index + idempotent sync returns the existing acknowledgement instead of inserting twice.
- Two publishes: `seed_artifacts_one_published` unique index; the transaction marks the current seed superseded before inserting the new published row.
- Concurrent fare edit: row-level update + audit in one transaction; the last committed value wins and the audit records before/after.
- Invalid row: `CHECK`/FK rejects the row, the transaction rolls back, and the API returns a validation error.

---

## 7. Database security

### 7.1 Application roles and database roles

| Layer | Roles | Evidence |
| --- | --- | --- |
| App users | `viewer`, `analyst`, `admin`, `lgu_editor` | `admin_users.role` enum; `requireRole()` and `canEditFares()` in `backend/src/routes/admin.js` |
| Runtime DB principal | `farefair_app` (NOLOGIN group role) | `db/002_security.sql` |
| Reporting DB principal | `farefair_readonly` (NOLOGIN group role) | `db/002_security.sql` |

The API checks role + `city_scope` before SQL; the database grants the minimum DML. Two layers: application authorization + database privilege.

### 7.2 GRANT / REVOKE

```sql
GRANT USAGE ON SCHEMA farefair TO farefair_app, farefair_readonly;
REVOKE CREATE ON SCHEMA farefair FROM farefair_app, farefair_readonly;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA farefair TO farefair_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA farefair TO farefair_app;
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA farefair FROM farefair_app;
REVOKE UPDATE, DELETE ON audit_events FROM farefair_app;
REVOKE ALL ON admin_users, admin_sessions FROM farefair_readonly;
```

`npm run security:check` runs 10 tests: app can select/insert, cannot update/delete audit, cannot delete trips, cannot create tables; reporting can read views but cannot read credential tables or insert audit. **10/10 pass** (see `backend/docs/SECURITY.md`).

### 7.3 Credential protection

- `DATABASE_URL` from environment; no committed database password.
- `password_hash` uses scrypt with per-account random salt; verification uses `timingSafeEqual`.
- Session tokens are opaque `ff_…` values; only the SHA-256 digest is stored in `admin_sessions.token_hash`.
- Login lockout is persisted in `admin_users.failed_login_count` / `locked_until` (migration `002_admin_login_lockout.sql`); 5 failures → 15-minute lock.
- `.gitignore` excludes `.env`, `node_modules`, `.pglite`, logs; `.env.example` contains placeholders.
- Security headers in `backend/src/app.js`: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production.

### 7.4 SQL injection review

All dynamic values are bound parameters (`$1`, `$2`, …) through `pg` / PGlite. Example from `auth.js`:

```js
const found = await db.query(
  `SELECT * FROM admin_users
   WHERE is_active
     AND (lower(email) = lower($1) OR lower(split_part(email, '@', 1)) = lower($1))
   LIMIT 1`,
  [input.login.trim()],
);
```

Zod validates and bounds inputs; no string concatenation of user values. The password never reaches SQL.

### 7.5 Row-Level Security decision

**No RLS in the current architecture.** Only the Express API connects, through one runtime principal. City scoping is enforced in the API (`canEditFares`, city-filtered queries). RLS would require per-request identity plumbing (`SET LOCAL farefair.city_id`) that does not exist. Revisit if BI/LGU users connect directly; the proposed policy is in `backend/docs/SECURITY.md` §4.

---

## 8. Query performance and optimization

### 8.1 Index strategy

| Index | Query it serves |
| --- | --- |
| `trips_city_recorded_idx (city_id, recorded_at DESC)` | City trip lists and 30-day reports |
| `trips_device_idx (device_id, recorded_at DESC)` | Device reconciliation |
| `trips_status_idx`, `trips_discount_idx` | Status/discount filters |
| `trips_client_id_idx` partial unique | Idempotent sync |
| `fare_matrix_one_active_idx` partial unique | Exactly one active matrix per city |
| `fare_policy_one_active_idx` partial unique | Exactly one active policy |
| `seed_artifacts_one_published` partial unique | Exactly one published seed per city/vehicle |
| `fare_matrix_routes_pkey (matrix_version_id, vehicle_type_id, row_number)` | Printed rows in order |
| `audit_events_occurred_idx`, `audit_events_city_idx` | Audit console |
| `fare_anomalies_open_idx` partial | Open anomaly queue |

### 8.2 EXPLAIN evidence

From `docs/defense/EXPLAIN_PLANS.txt` (local PGlite, 226 seeded trips):

```text
Limit  (cost=0.15..8.17 rows=1 width=568) (actual time=0.124..0.430 rows=50.00 loops=1)
  ->  Index Scan using trips_city_recorded_idx on trips
        Index Cond: ((city_id = 'cabadbaran') AND (recorded_at >= now() - '30 days'))
Planning Time: 0.758 ms
Execution Time: 0.686 ms
```

The route query uses `fare_matrix_routes_pkey` and `fare_matrix_one_active_idx`; execution 0.208 ms for 66 rows.

### 8.3 Why these indexes

- The trip console always filters by city and sorts newest-first; the composite index serves both filter and order, avoiding a sort.
- Sync looks up `client_trip_id`; the partial unique index both enforces idempotency and speeds the lookup.
- The active matrix/policy are hot lookups on every fare request; partial unique indexes are tiny and guarantee the invariant.
- Route rows are always read by matrix + vehicle + row order; the primary key is the natural covering index.

### 8.4 What was not indexed (and why)

- `audit_events.detail` / `seed_artifacts.payload` JSONB: not filtered in hot paths; adding GIN would slow writes and grow storage. The console filters by time/city/action.
- `trips.origin/destination`: free text search is done through the printed route resolver, not a `LIKE` scan; if search grows, add trigram indexes.

---

## 9. Backup, recovery and maintenance

### 9.1 Backup

Production is Neon PostgreSQL. The app also ships a reproducible schema + seed (`npm run db:reset`). For the defense, use the provided scripts:

```powershell
$env:DATABASE_URL="postgres://..."
$env:PG_RESTORE_DB="farefair_restore_test"
.\docs\defense\sql\backup_restore.ps1
```

```bash
DATABASE_URL="postgres://..." ./docs/defense/sql/backup_restore.sh
```

The script runs `pg_dump --format=custom`, creates a scratch database, `pg_restore --clean --if-exists`, and verifies row counts for `cities`, `trips`, `fare_matrix_routes`, `seed_artifacts`, `audit_events`.

### 9.2 Recovery plan

| Scenario | Response | Evidence |
| --- | --- | --- |
| Bad fare row applied | Roll back to the previous seed; the new rollback artifact restores the old payload | `POST /v1/admin/seeds/:id/rollback`; `seed-service.js` |
| Accidental trip deletion | Restore from the latest dump/PITR into a scratch DB, then re-insert the affected rows; delete is admin-only and audited | `DELETE /v1/admin/trips/:id`; backup script |
| Migration error | `schema_migrations` records applied files; restore the pre-deploy dump and redeploy | `backend/src/db.js` `runMigrations` |
| Region/database outage | Neon PITR / restore; API health returns 503; app keeps local trips and retries | `/health`; `SyncService` outbox |
| Corrupt local cache | `FareSeedStore.clear()` / app re-sync | `lib/services/fare_seed_store.dart` |

### 9.3 Maintenance

- `VACUUM (ANALYZE)` after large imports or seed applies.
- Monitor `pg_stat_user_indexes` for unused indexes; monitor slow queries with `pg_stat_statements` if enabled.
- Keep `schema_migrations` in sync; additive migrations only.
- Rotate admin passwords and API tokens; review `audit_events` for failed logins and fare edits.
- Keep offline map pack updated when Mapbox style/tiles change; `TileStore` refreshes expired resources.
- RPO: Neon PITR (minutes); RTO: restore into a scratch DB and switch the connection string (target < 1 hour for the thesis environment).

---

## 10. API ↔ PostgreSQL integration

### 10.1 Actual production path

```text
Flutter / admin / Swagger
  → Express route (Zod validation, auth, role/city scope)
  → service (fare.js, ordinance-service.js, seed-service.js)
  → db.query / db.transaction (pg Pool or PGlite)
  → PostgreSQL functions, constraints, triggers
  → JSON response
```

Evidence:
- `backend/docs/openapi.json` and live `/docs` (OpenAPI 3.1).
- `backend/docs/evidence/FastAPI_Evidence_Report_40.docx` — 40-endpoint inventory and tested responses.
- `backend/test/api.test.js`, `auth-admin.test.js`, `seed-governance.test.js` — 113 passing tests.
- Live `POST /v1/sync` and `POST /v1/admin/cities/cabadbaran/ordinances` demonstrate writes and database changes.

### 10.2 What to say if the panel asks for FastAPI

> “The database and the REST contract satisfy the rubric’s intent. The production API is Express 5 because the mobile client, admin console and Render deployment are one Node service. The equivalent evidence is the OpenAPI 3.1 contract, Zod request validation, async handlers, parameterized SQL, and service-layer transactions. If the course requires FastAPI specifically, the same PostgreSQL schema and queries can be exposed through a FastAPI adapter; the SQL, ERD and transaction evidence do not change.”

If they insist on a live FastAPI demo, use the adapter plan in [gap analysis](08_GAP_ANALYSIS_AND_MITIGATIONS.md) — do not claim the production API is FastAPI.

---

## 11. IT 108 live demo (8 minutes)

1. **ERD (1 min):** open `erd-core.png`; trace city → ordinance → matrix → route → trip. Point to composite PKs and partial unique indexes.
2. **Schema (30 s):** open `001_schema.sql`; show `fare_matrix_routes` CHECK and `seed_artifacts_one_published`.
3. **Join + CTE (1 min):** run §2–3 of `defense_demo.sql`; show the active matrix and top destinations.
4. **Function (1 min):** run `fn_calculate_fare` and `fn_lookup_fare_route`; explain one arithmetic source.
5. **Transaction (1 min):** run the COMMIT then ROLLBACK block; show the name change and restoration.
6. **Security (1 min):** run `has_table_privilege`; show `UPDATE audit_events` denied; show `npm run security:check` 10/10.
7. **Performance (1 min):** run `EXPLAIN (ANALYZE, BUFFERS)`; point to `trips_city_recorded_idx` and `fare_matrix_routes_pkey`.
8. **Backup (30 s):** show `backup_restore.ps1` and the verification query.
9. **Close (30 s):** “The database is the authority: normalized operational tables, immutable evidence snapshots, functions for arithmetic, triggers for audit, and a restore drill.”

---

## 12. Likely IT 108 questions

| Question | Short answer |
| --- | --- |
| Why 28 tables? | Separate versioned fare authority, trips, ML, governance and audit; each table has one job. |
| Where is the ERD? | `erd-core.png` + `erd-governance.png`. |
| Show a many-to-many relationship. | `ordinance_vehicle_applicability` (ordinance × vehicle). |
| Show a composite primary key. | `fare_matrix_routes (matrix_version_id, vehicle_type_id, row_number)`. |
| Why JSONB? | Immutable release/audit/OCR snapshots, not joinable operational data. |
| Show a CTE. | `fn_lookup_fare_route` and the top-destinations query in `defense_demo.sql`. |
| Show a trigger. | `audit_events_no_update` and `fn_touch_updated_at`. |
| Show a procedure. | `pr_demo_set_trip_status` in `procedure_trigger_demo.sql` (demo only). |
| Where is COMMIT/ROLLBACK? | `defense_demo.sql` §6 and `db.transaction` in the services. |
| How do you prevent two active matrices? | Partial unique index `fare_matrix_one_active_idx`. |
| How do you prevent duplicate trips? | Partial unique index on `client_trip_id`; idempotent sync. |
| How do you secure credentials? | scrypt + per-account salt; token digests; env secrets; no credentials in Git. |
| Why no RLS? | One API principal + app-layer city scope; RLS needs per-request DB identity. |
| What does EXPLAIN show? | Index Scan on `trips_city_recorded_idx`; no sort; 0.686 ms for 50 rows. |
| How do you back up? | `pg_dump -Fc`, restore to a scratch DB, verify counts; Neon PITR. |
| Where is FastAPI? | Production is Express; same REST/PostgreSQL contract, OpenAPI evidence; adapter plan if required. |
