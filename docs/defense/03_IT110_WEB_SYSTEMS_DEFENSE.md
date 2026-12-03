# IT 110 — Web systems defense pack

**Project:** FareFair — a fare-transparency and overcharging-detection system for Cabadbaran City tricycle commuters
**Web/admin surface:** `https://farefair-api.onrender.com/admin/`
**REST API:** `https://farefair-api.onrender.com/v1/*` · Swagger at `/docs`
**Database:** PostgreSQL 17 (Neon) / PGlite in tests
**Client:** Flutter mobile app + responsive HTML/CSS/JS admin console + Swagger UI

> **Course-language note.** The rubric names **Flutter Web** and **FastAPI**. The shipped client is a Flutter app with a responsive web admin console, and the production API is Express 5. The equivalent evidence is the Flutter codebase, the web admin surface, the OpenAPI 3.1 contract, and the end-to-end REST/PostgreSQL flow. The exact defense wording and mitigation are in [gap analysis](08_GAP_ANALYSIS_AND_MITIGATIONS.md).

---

## 1. Problem, users, scope

### 1.1 Problem

Tricycle fares in Cabadbaran are printed in city ordinances and a CTFRB board matrix. A rider cannot easily see the legal amount for their exact origin/destination, and an LGU cannot quickly replace a fare table when a new ordinance is published. Fare disputes become “he said / she said” because the receipt is not tied to a printed row.

### 1.2 Target users and roles

| Role | Interface | Needs | Permissions |
| --- | --- | --- | --- |
| Commuter | Flutter app, commuter mode | See the CTFRB matrix, record a trip, understand an overcharge, work offline | Read published fares; create trips; no admin access |
| LGU personnel | Flutter app, LGU mode | See the newest ordinance, its title, and its routes | Read the LGU seed; no admin write from the phone |
| Administrator | Admin console | Upload/review ordinances, apply rows, compile/publish/roll back seeds, manage trips, read audit | `admin` role; all cities |
| LGU editor | Admin console | Maintain one city’s fare data | `lgu_editor` role; city-scoped writes |
| Analyst/viewer | Admin console | Read trips, analytics, audit | read-only |
| Public passenger client | REST API | Estimate/record a trip | unauthenticated create with validation |

### 1.3 Functional requirements

| ID | Requirement | Evidence |
| --- | --- | --- |
| FR-01 | Show the published commuter matrix, searchable by destination/barangay | `FareMatrixScreen`, `FareReferenceRepository`, `assets/data/agusan_del_norte_fares.json` |
| FR-02 | Show the LGU ordinance card and routes from the newest published seed | `FareInstrumentCatalog`, `_applySeedInstrument`, seed payload |
| FR-03 | Record a live trip with GPS breadcrumbs and distance/duration | `LiveTripRecordingScreen`, `LocationTrackingService`, `TripRecord` |
| FR-04 | Assess whether the paid fare is within the published band | `AssessmentSession`, `overcharge` rules, AI narrator |
| FR-05 | Persist trips locally and sync them idempotently | `TripHistoryStore`, `SyncService`, `POST /v1/sync` |
| FR-06 | Upload PDF/DOCX, read the fare table with AI/OCR, review rows | `ordinance-service.js`, `app-seeds.js` |
| FR-07 | Apply rows, validate, compile, publish, roll back a seed | `seed-service.js`, admin console |
| FR-08 | Show a loading/error/empty state for every long action | AI reading card, sync state, admin notices |
| FR-09 | Work offline inside Agusan del Norte | `OfflineMapService`, Mapbox TileStore |
| FR-10 | Protect admin actions with auth, roles, audit | `auth.js`, `requireRole`, `canEditFares`, `audit_events` |

### 1.4 Non-functional requirements

- **Responsive:** phone app + admin console at 320 px width and 1.6× text scale (`test/adaptive_layout_test.dart`).
- **Performance:** 60/120 fps map path; DB plans under 1 ms for hot reads (see IT108 EXPLAIN).
- **Security:** scrypt, bearer digests, lockout, parameterized SQL, security headers, no secrets in Git.
- **Offline:** local trip queue, cached seed, offline map pack.
- **Auditability:** every write records actor, before/after, reason.

### 1.5 Out of scope

- Camera/gallery/notifications are not part of the fare-transparency flow. The admin file picker is the upload device access. If asked, explain this is a deliberate scope decision, not a missing screen.
- Fare payments, booking, driver dispatch and live vehicle tracking are not included.

---

## 2. Architecture and end-to-end integration

![Architecture](diagrams/architecture.png)

### 2.1 Request path

```text
Flutter app / admin console / Swagger
  → HTTPS JSON + bearer token
  → Express 5 route (Zod validation, auth, role/city scope)
  → service layer (fare, ordinance, seed, analysis)
  → PostgreSQL (functions, constraints, triggers, views)
  → JSON response
  → app state / admin render
```

### 2.2 End-to-end proof to show

1. **App → API → DB:** record a trip; `POST /v1/sync`; show the new row in `GET /v1/trips` and the acknowledgement.
2. **Admin → API → DB → app:** upload a scanned ordinance; show `processing`; AI classification; review rows; apply; compile; publish; the app health ping sees the new version and reloads the LGU Laws tab.
3. **Rollback:** pick a superseded seed; rollback; API publishes a **new** version with the old payload; app changes back.
4. **Offline:** map badge says “Agusan del Norte offline map ready”; turn data off; map reads TileStore.

### 2.3 Why this architecture

- One Node service serves the mobile API, admin console and Swagger; one deploy, one health check.
- PostgreSQL is the authority; the app never invents a fare.
- The seed is a **release artifact**: the app can update its fare table without a new APK.
- AI is used for document reading, not pricing; the deterministic SQL function remains the price authority.

---

## 3. CRUD and data processing

| Entity | Create | Read | Update | Delete | Evidence |
| --- | --- | --- | --- | --- | --- |
| Trip | `POST /v1/trips`, `POST /v1/sync` | `GET /v1/trips`, `/v1/trips/:id`, CSV | `PATCH /v1/trips/:id/status` | `DELETE /v1/admin/trips/:id` (admin, audited) | `routes/trips.js`, `routes/admin.js` |
| Fare matrix entry | seed/apply | `GET /v1/cities/:city/fare-matrix` | `PATCH/PUT /v1/admin/cities/:city/fare-matrix/:vehicle` | not deleted; versioned | `routes/admin.js`, `seed-service.js` |
| Fare route | apply/insert | `GET /v1/cities/:city/fare-routes` | `PUT /v1/admin/cities/:city/fare-routes/:row` | apply deletes rows the new document omits | `routes/admin.js`, `ordinance-service.js` |
| Ordinance | upload | list/detail, admin uploads | apply updates title/number | document not deleted; upload history kept | `ordinance-service.js` |
| Seed | compile | list, download, sync payload | publish/rollback = new version | never deleted; superseded | `seed-service.js` |
| Admin user | seeded/DBA | `GET /v1/auth/accounts` | password/lockout fields | no delete | `auth.js`, `001_schema.sql` |
| Audit event | append | `GET /v1/audit` | **never** | **never** | trigger `audit_events_no_update` |

**Validation:** Zod schemas on every route; database CHECK/FK/UNIQUE constraints; 400/401/403/404/409/413/422 responses. **Search/filter:** trips by city/status/discount/date/query; fare routes by city/vehicle; admin lists.

**Idempotency:** `client_trip_id` partial unique index; sync retries return the same acknowledgement and do not rewrite the stored receipt.

---

## 4. Authentication, authorization, and security

### 4.1 Login / logout

- `POST /v1/auth/login` with email/username + password.
- Passwords: scrypt with per-account random salt; verification with `timingSafeEqual`.
- Tokens: opaque `ff_…`; only SHA-256 digest stored in `admin_sessions`.
- `POST /v1/auth/logout` sets `revoked_at`; `GET /v1/auth/me` returns the current account.
- 8-hour token expiry.
- Lockout: 5 failures → 15-minute persistent lock (`failed_login_count`, `locked_until`); IP rate limit; previous-login toast.

### 4.2 Authorization matrix

| Action | viewer | analyst | lgu_editor | admin |
| --- | --- | --- | --- | --- |
| Read trips/analytics | yes | yes | yes | yes |
| Edit fare matrix/routes | no | no | own city | all cities |
| Apply ordinance/upload | no | no | own city | all cities |
| Compile/publish/rollback seed | no | no | no | yes |
| Delete trip | no | no | no | yes |
| Read accounts/audit | no | read audit | scoped | yes |

Enforced by `requireAuth`, `requireRole`, `canEditFares` **before** SQL; database role adds a second layer.

### 4.3 Protected endpoints

All `/v1/admin/*` writes, `/v1/auth/accounts`, trip status/delete, seed compile/publish/rollback require a bearer token. Public reads are catalog/fare/trip read endpoints used by the app; writes validate input.

### 4.4 Secure exchange and secret handling

- HTTPS on Render; HSTS in production.
- Security headers: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`.
- No API keys or passwords in Git; `.env.example` placeholders only; environment variables on Render.
- Parameterized SQL; no string concatenation.
- Audit append-only at the DB layer.

### 4.5 Demo

1. Log in as admin; show the previous-login toast and Recent sign-ins.
2. Try an LGU-only write as analyst → 403.
3. Fail login 5× → lockout countdown.
4. Open Audit Log → show fare edit/upload/publish/rollback entries.

---

## 5. UI, usability, and accessibility

### 5.1 Screens

| Screen | What it proves |
| --- | --- |
| Fare Map | Mapbox map, GPS status, fare range, bottom estimator |
| Fare Reference → Cabadbaran | Commuter 68-route CTFRB matrix; LGU 66/122-route ordinance |
| Fare Reference → Laws | Published ordinance title/number, status, base fare, discount terms |
| Live Trip | GPS breadcrumbs, distance/duration, passenger/discount controls |
| Trip Analysis | Verdict, evidence rows, AI explanation, confidence |
| History | Local trips, sync state, queue |
| Admin login | Security, lockout, previous sign-in |
| Admin Fare Seeds | Upload, AI classification, review table, apply, compile, publish, rollback |
| Admin Trips | Filters, detail, delete |
| Admin Audit | Append-only evidence |

### 5.2 State coverage

| State | Where |
| --- | --- |
| Loading | AI reading card with page progress/elapsed/ETA; sync spinner; admin page loading |
| Success | “Seed vN is live”, “Applied N rows”, “Offline map ready” |
| Empty | “No route matches”, “No uploads yet”, empty trip list |
| Validation | 400 field errors; seed blocking checks; upload `not_matrix` warning |
| Error | API unreachable, offline retry, OCR/vision failure, 401/403/409/422 notices |
| Offline | local queue, cached seed, offline map pack |

### 5.3 Responsive and accessibility evidence

- `test/adaptive_layout_test.dart` renders the app at 320 px and 1.6× text scale with no overflow.
- Admin goldens: `test/admin/goldens/overview_narrow.png`, `login_narrow.png`, `overview_wide.png`, `fares_wide.png`.
- `Semantics` on the ordinance card (label includes number + title); touch targets ≥ 44 px; color contrast in the paper theme; reduced-motion support in the AI loading spinner.
- Gestures: map pan/zoom, bottom sheet drag, long-press/selection haptics.

### 5.4 Visual evidence

Use `docs/paper/figures/fig1–fig5` and `test/admin/goldens/*.png`. Put 3–4 screens on one slide; do not show every screen.

---

## 6. Specialized feature / service integration

### 6.1 GIS + offline map (strongest)

- Mapbox `MapWidget` with the Agusan del Norte LGU/barangay boundaries.
- One-time `TileStore.loadTileRegion` for the province bounds (`minLat 8.68`, `maxLat 9.48`, `minLng 125.19`, `maxLng 125.78`), style pack for `MAPBOX_STREETS`, max zoom 14.
- `MapboxMapsOptions.setTileStoreUsageMode(READ_AND_UPDATE)`.
- Status badge: “Agusan del Norte offline map ready”.
- Demo: show the badge; turn off data; the map still draws from the store.

### 6.2 AI document ingestion

- PDF/DOCX upload; text PDF, DOCX table, scanned PDF.
- `PyMuPDF` renders pages; `Tesseract.js` fallback; `DeepSeek V4.1 Flash` vision is the primary reader for scans.
- The model returns `documentType` (`fare_matrix` / `ordinance_text` / `other`), `sourceType` (`typed` / `scanned`) and rows.
- Rows land in `ocr` status and require admin review; apply replaces the matrix and updates the ordinance card.
- 8-page scanned 2020 ordinance: **124 printed rows → 122 unique routes**, correct title; production verified.

### 6.3 ML fare analysis

- `ml_models`, `ml_model_versions`, `ml_training_samples`, `ml_predictions`.
- `fn_predict_fare` computes the active model’s prediction + 95% band + confidence in SQL.
- `AssessmentSession` combines deterministic overcharge rules with a validated AI narrative; the model may explain but may not invent an amount.
- Evidence: `ml/` training scripts, backend tests, `/v1/fare/estimate` + analysis endpoint.

### 6.4 File upload / reporting / notifications

- File upload: admin PDF/DOCX picker with 30 MB limit, SHA-256, background processing.
- Reporting: `/v1/analytics/overview`, `/v1/analytics/fares`, CSV, audit log.
- Notifications: in-app toasts/status (no push); explain scope.

---

## 7. Testing, error handling, deployment

| Layer | Evidence | Result |
| --- | --- | --- |
| Backend API/auth/admin/seed | `cd backend && FAREFAIR_LLM_DISABLED=true npm test` | **113 passing** |
| Seed governance | `node --test test/seed-governance.test.js` | **13 passing** |
| Database privilege drill | `npm run security:check` | **10/10** |
| Flutter unit/widget/adaptive | `flutter test` | **194 passing** |
| Static analysis | `flutter analyze lib` | **0 errors / 0 warnings** (10 Mapbox deprecation infos) |
| Production | `/health`, `/docs`, admin console | live on Render |
| AI path | production scanned PDF upload | `vision`, 124 rows, correct title |
| Rollback | production v16 → v18 | new version, matrix restored, app updated |
| Offline map | phone badge | “Agusan del Norte offline map ready” |

**Error handling:** typed API errors with `code` + `message` + `details`; admin shows the message; app catches network errors and queues trips; AI progress/timeout state; upload `not_matrix`/`error` states; 413 body limit; 422 seed validation checks.

**Deployment:** Render web service `farefair-api`, auto-deploy from GitHub `main`, `npm ci --omit=dev`, `node src/server.js`; Neon PostgreSQL; env secrets; health check; migrations at boot; admin console and Swagger served by the same service. APK built with `FAREFAIR_API_BASE=https://farefair-api.onrender.com`.

---

## 8. Documentation, methodology, Git/GitHub

### 8.1 Documentation

- Root `README.md` — setup, features, screenshots, architecture, tests.
- `backend/README.md` — API surface, quick start, trip evidence, fare engine.
- `backend/docs/openapi.json` + `/docs` — OpenAPI 3.1.
- `backend/docs/SECURITY.md` — roles, grants, RLS decision, injection review.
- `docs/defense/` — this pack, diagrams, SQL, Q&A.
- `docs/ARCHITECTURE_APPLIED.md` — assessment-session/catalog/evidence decisions.

### 8.2 Methodology artifacts

- Gantt: `docs/defense/diagrams/methodology-gantt.png`.
- Iterations: discovery/data → schema/security → backend/sync → seed governance → AI reader → mobile/offline → testing/deploy.
- Backlog/issue template: add GitHub Issues/Projects and a `docs/defense/SPRINT_BACKLOG.md` (see gap analysis).
- Definition of done: test passes, audit entry, README updated, no secrets.

### 8.3 Git/GitHub

- Backend repository: `https://github.com/Jamester-Mulato/farefair-backend`.
- Progressive commits: schema, security, trips, seed governance, AI reader, rollback, tests.
- Current gap: only `main`; rubric asks feature branches/PRs and every member's commits. Fix before defense:
  ```bash
  git checkout -b defense/it108-database-pack
  # add docs/defense/02_IT108_DATABASE_DEFENSE.md + diagrams
  git add ... && git commit -m "docs: add IT108 database defense pack"
  git push -u origin defense/it108-database-pack
  # open a PR, review, merge
  ```
  Repeat per member/module; add a PR template and a `CONTRIBUTING.md`. Do not fabricate history; add the remaining evidence with real commits.

---

## 9. IT 110 live demo (8 minutes)

1. **Problem/users (30 s):** rider cannot see the legal fare; LGU cannot publish quickly.
2. **Commuter (1 min):** Fare Reference → Cabadbaran → 68 routes; search Luna; show fares.
3. **Live trip + analysis (1.5 min):** record; GPS; analysis verdict; AI explanation; evidence rows.
4. **Offline (1 min):** show “Agusan del Norte offline map ready”; disable data; map still draws.
5. **LGU (1 min):** switch mode; Laws tab shows the published 2020/2009 title; 66/122 routes.
6. **Admin (2 min):** login; trips; upload scanned PDF; AI classification; review; apply; compile; publish; health version; app updates.
7. **Rollback (1 min):** roll back; new version; app changes; audit entry.
8. **Close (30 s):** architecture + tests + deployment.

---

## 10. Likely IT 110 questions

| Question | Short answer |
| --- | --- |
| Is this Flutter Web? | The client is Flutter (mobile) and the admin is a responsive web console; the Flutter codebase is cross-platform. See gap analysis for the exact wording. |
| Where is FastAPI? | Production is Express 5; same REST/PostgreSQL contract, OpenAPI 3.1, Zod, async, transactions. |
| Show CRUD. | Trip create/read/update/delete; fare route update; upload/apply; seed publish/rollback. |
| Show a protected route. | `POST /v1/admin/...` without token → 401; analyst → 403. |
| Show a transaction. | Trip sync / ordinance apply / seed publish; `db.transaction`. |
| Show a specialized feature. | Mapbox offline GIS + AI document reader + ML fare analysis. |
| How is the app updated without a release? | Seed vN published; `/health` version; app syncs and reloads LGU routes/Laws. |
| What happens offline? | Trips queue locally; cached seed; Mapbox TileStore; sync retries. |
| How do you test? | 113 backend, 194 Flutter, 13 seed governance, 10/10 security. |
| Where is it deployed? | Render + Neon; `/admin/`, `/docs`, `/health`. |
