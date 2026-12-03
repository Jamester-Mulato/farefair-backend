# Test and verification evidence

**Last verified:** 3 December 2026
**Production:** `https://farefair-api.onrender.com`
**Database:** Neon PostgreSQL 17; local tests use PGlite (PostgreSQL compiled to WASM)

---

## 1. Summary

| Suite | Command | Result |
| --- | --- | --- |
| Backend API/auth/admin/seed/trip/ML | `cd backend && FAREFAIR_LLM_DISABLED=true npm test` | **113 passing, 0 failing** (~87 s) |
| Seed governance (focused) | `cd backend && FAREFAIR_LLM_DISABLED=true node --test test/seed-governance.test.js` | **13 passing, 0 failing** (~41 s) |
| Database privilege drill | `cd backend && npm run security:check` | **10/10 checks passed** |
| Flutter unit/widget/adaptive | `flutter test` | **194 passing, 0 failing** (~57 s) |
| Flutter static analysis | `flutter analyze lib` | **0 errors / 0 warnings**; 10 Mapbox `style` deprecation infos |
| Migration history | `node --test test/migrations.test.js` | 3 migrations applied (`001`, `002`, `003`) |
| Production health | `GET /health` | `status: ok`, `database: pg` |
| Production seed | `GET /health?cityId=cabadbaran&vehicleId=tricycle` | `seedVersion` current (v18 at last check) |
| Production sync | `POST /v1/sync` | LGU payload, 2020-012, 122 routes |
| AI scan | production upload of `cabadbaran_sco2020-012.pdf` | `kind=vision`, `documentType=fare_matrix`, `sourceType=scanned`, 124 printed → 122 unique rows, correct title |
| Rollback | production rollback of v16 (2009) to v15 (2020) | published v18, 122 routes, matrix restored, app updated |
| Offline map | phone Fare Map | “Agusan del Norte offline map ready” |

---

## 2. Backend tests (113)

Command:

```powershell
cd backend
$env:FAREFAIR_LLM_DISABLED = "true"
npm test
```

The suite covers:

- `api.test.js` — catalog, fares, ordinance search, trip CRUD, analytics, audit, CSV, error contract.
- `auth-admin.test.js` — login, logout, session, role checks, lockout, security trail.
- `seed-governance.test.js` — validation, compile, publish, rollback, upload/apply, AI review, health version, background reader, scanned fallback.
- `migrations.test.js` — additive migrations and expected history.
- `overcharge.test.js`, `overcharge-service.test.js` — overcharge rules and service.
- `trip-analysis.test.js` — facts packet, narrative validation, confidence.

**Key seed-governance tests:**

| Test | What it proves |
| --- | --- |
| `a clean matrix validates against its ordinance` | all blocking checks pass |
| `compile produces a hashed draft seed and audits the actor` | hash + audit |
| `publishing supersedes the previous seed` | one published seed |
| `a matrix that breaks the discount rule cannot be compiled` | validation blocks bad discount |
| `rollback publishes the older payload as a new live version` | new version + matrix restore + audit |
| `an uploaded ordinance is parsed, diffed and applied in one action` | apply transaction |
| `an upload can be queued for background AI reading` | 202 + polling |
| `a scanned ordinance is reported as a scan, not guessed at` | OCR/vision fallback |
| `health reports the published seed version for instant app updates` | `/health` version |

---

## 3. Flutter tests (194)

Command:

```powershell
flutter test
```

Coverage highlights:

- `fare_reference_test.dart` — 66/68-row pack, search, places, legal chain, **66-row 2009 seed replaces a 122-row LGU table**.
- `fare_instrument_catalog_test.dart` — catalog matches bundle; **2009 seed replaces LGU identity/title**.
- `ordinance_laws_test.dart` — Laws window shows the city ordinance only.
- `adaptive_layout_test.dart` — 320 px width + 1.6× text, no overflow.
- `widget_test.dart` — app smoke test, tab switching, rolling number animation.
- `assessment_session_test.dart`, `overcharge_*`, `trip_analysis_*` — fare/verdict/AI narration.
- `trip_route_reference_test.dart` — Mapbox Directions parsing/comparison.
- `trip_evidence_test.dart`, `trip_record_test.dart` — evidence round trip and wire format.
- `city_data_test.dart`, `place_gazetteer_test.dart`, `printed_place_picker_test.dart` — data integrity.

---

## 4. Security check (10/10)

Command:

```powershell
cd backend
npm run security:check
```

Expected output (from `backend/docs/SECURITY.md`):

| ID | Role | Test | Result |
| --- | --- | --- | --- |
| T01 | farefair_app | SELECT trips | PASS |
| T02 | farefair_app | INSERT audit_events | PASS |
| T03 | farefair_app | UPDATE audit_events | PASS (denied) |
| T04 | farefair_app | DELETE audit_events | PASS (denied) |
| T05 | farefair_app | DELETE trips | PASS (denied) |
| T06 | farefair_app | CREATE TABLE | PASS (denied) |
| T07 | farefair_app | SELECT password_hash | PASS |
| T08 | farefair_readonly | SELECT active matrix view | PASS |
| T09 | farefair_readonly | SELECT admin_users | PASS (denied) |
| T10 | farefair_readonly | INSERT audit_events | PASS (denied) |

---

## 5. Database performance evidence

From `docs/defense/EXPLAIN_PLANS.txt`:

```text
Limit  (cost=0.15..8.17 rows=1 width=568) (actual time=0.124..0.430 rows=50.00 loops=1)
  ->  Index Scan using trips_city_recorded_idx on trips
        Index Cond: ((city_id = 'cabadbaran') AND (recorded_at >= now() - '30 days'))
Planning Time: 0.758 ms
Execution Time: 0.686 ms
```

Route query:

```text
Index Scan using fare_matrix_routes_pkey on fare_matrix_routes
  Index Cond: ((matrix_version_id = (InitPlan 1).col1) AND (vehicle_type_id = 'tricycle'))
Execution Time: 0.208 ms
```

Why it matters: the 30-day trip list is index-only for the filter + order; no sort node. The route table returns 66 rows in primary-key order.

---

## 6. Production verification

### 6.1 Health

```http
GET /health
200 OK
{"status":"ok","service":"farefair-api","version":"1.0.0","database":"pg"}
```

### 6.2 Seed version

```http
GET /health?cityId=cabadbaran&vehicleId=tricycle
200 OK
{"status":"ok","seedVersion":18,...}
```

### 6.3 Sync payload

```http
POST /v1/sync
{"deviceId":"dev-seed-verify-000001","seedVersion":0,"cityId":"cabadbaran","trips":[]}
```

Result: `seed v18`, audience `lgu`, `Special City Ordinance No. 2020-012`, 122 routes.

### 6.4 Scanned ordinance

Production upload of `ml/data/fares/cabadbaran_sco2020-012.pdf`:

- `kind=vision`
- `documentType=fare_matrix`
- `sourceType=scanned`
- 124 printed rows → 122 unique routes
- title: **PRESCRIBING THE EMERGENCY PROVISIONAL FARE MATRIX…**
- apply: validation `true`
- compile/publish: seed v3 (at the time)
- no OOM after the 150-dpi/conditional render fix

### 6.5 Rollback

- v16 was the 2009 ordinance, 66 routes.
- Rollback to v15 (2020) published **v18** with 122 routes.
- `rolledBackTo.version = 15`, `artifact.version = 18`.
- Active matrix restored; app moved to 2020 fares (₱9–₱14).

### 6.6 Offline map

- Phone badge: **“Agusan del Norte offline map ready.”**
- Mapbox 3.36 / Android SDK 11.36 with TileStore.
- The pack covers the 12-LGU bounds, max zoom 14.
- Airplane-mode screenshot was not captured because disabling Wi-Fi also cut the ADB link; the pack state and map code are verified. Re-test with the phone’s Wi-Fi off and the app open.

---

## 7. Git evidence

Repositories:

- App: `https://github.com/Jamester-Mulato/farefair-app`
- Backend, database, admin console and defense pack: `https://github.com/Jamester-Mulato/farefair-backend`

Merged pull requests (real review/merge records):

| Repo | PR | Content |
| --- | --- | --- |
| backend | #1 | defense evidence pack, diagrams, SQL, deck |
| backend | #2 | README links to defense pack/screens |
| backend | #3 | one-page cheat sheet |
| backend | #4 | refreshed printable pack PDF |
| app | #1 | README links to API repo and defense pack |

Recent backend commits:

```text
c6f003d Tests: include the ordinance status migration in the expected history
aeaed05 Rollback: publish the older ordinance as a new live seed version
13fa07e Health: report the published seed version so the app can pull a new ordinance immediately
e44f08d Seeds: live AI reading state with adaptive polling and progress
d8c420f Ordinance scans: keep the first title and read page images at 150 dpi
55ec19d Ordinance scans: skip table detection before OCR and avoid the WASM OCR fallback on Render
5c1eaf5 Ordinance scans: keep the page renderer inside Render's 512 MB limit
32ecc73 AI document reader: vision-first scans, classification, and background processing
```

**Gap:** the rubric asks feature branches/PRs and every member's commits. The current repo is `main` only. Add real branches/PRs for the remaining defense work; do not rewrite history. See §7 of the IT120 pack.

---

## 8. How to reproduce from zero

```powershell
# backend
cd backend
npm install
npm run db:reset
npm start

# app
cd ..
flutter pub get
flutter test
flutter build apk --release --dart-define=FAREFAIR_API_BASE=https://farefair-api.onrender.com
```

For the AI path, set `FAREFAIR_LLM_PROVIDER=opencode-go`, `FAREFAIR_LLM_API_KEY`, `FAREFAIR_LLM_MODEL=deepseek-v4.1-flash`; never commit the key. For tests, set `FAREFAIR_LLM_DISABLED=true` to avoid network calls.
