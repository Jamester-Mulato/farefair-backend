# FareFair Q&A bank

Answer in one sentence first, then one proof. If you do not know, say what file you would check — do not invent.

---

## A. Problem, users, scope

**1. What problem does FareFair solve?**
Riders cannot easily see the legal fare for their exact tricycle route, and the LGU cannot replace a printed fare table quickly. FareFair turns the ordinance into a versioned, searchable fare seed and records the trip evidence.

**2. Who are the users?**
Commuter, LGU personnel, administrator, LGU editor, analyst/viewer, and the public passenger REST client.

**3. Why only Cabadbaran?**
The official documents and the field data are Cabadbaran-specific; the schema is city-scoped and the model can add more LGUs later.

**4. Why tricycle only?**
The available ordinance and the thesis scope are tricycle-for-hire; `vehicle_types` and the matrix are not hard-coded to one vehicle, but only tricycle data is loaded.

**5. Is this a booking app?**
No. It is fare transparency + evidence + LGU publishing. No booking, dispatch or payment.

**6. What is the commuter vs LGU difference?**
Commuter always uses the bundled CTFRB 68-row matrix; LGU follows the newest published ordinance seed. The mode picker controls this.

**7. Why does the commuter not use the ordinance?**
The approved commuter interface is the bundled CTFRB matrix. The LGU interface is the test surface for newly published ordinances. This avoids changing commuter fares silently.

**8. What is the “Laws” tab?**
The LGU legal-instrument card. It shows the published ordinance title, number, status, date, base fare, and discount terms, plus the 66/122 routes.

**9. What happens if no ordinance is published?**
The app falls back to the bundled/default instrument; the LGU compile validation blocks an invalid seed.

**10. Is the fare computed or printed?**
Printed first. The app resolves the exact origin/destination row; only the API estimate endpoint has a documented distance fallback when no row exists. The app never invents a fare.

---

## B. Database and ERD

**11. How many tables?**
28 tables, 310 columns, 7 views, 6 functions, 2 trigger families. See `docs/defense/DATA_DICTIONARY.md`.

**12. Show the ERD.**
`docs/defense/diagrams/erd-core.png` and `erd-governance.png`.

**13. What is the central relationship?**
`cities → ordinances → fare_policy_versions → fare_matrix_versions → fare_matrix_entries / fare_matrix_routes`; trips reference the matrix and policy versions that priced them.

**14. Why version the matrix?**
A published seed and old trips must remain explainable after a new ordinance. Trips store `matrix_version_id` and `policy_version_id`.

**15. Show a composite primary key.**
`fare_matrix_routes (matrix_version_id, vehicle_type_id, row_number)`; `trip_points (trip_id, seq)`; `ordinance_rows (upload_id, row_number)`.

**16. Show a many-to-many.**
`ordinance_vehicle_applicability` between `ordinances` and `vehicle_types`.

**17. Where are the constraints?**
`001_schema.sql`: CHECK amounts/coordinates/passengers/discount, FK actions, UNIQUE keys, partial unique “one active” indexes.

**18. How do you prevent two active matrices?**
`CREATE UNIQUE INDEX fare_matrix_one_active_idx ... WHERE status='active'`; same for policy and published seed.

**19. Why JSONB?**
Immutable snapshots: `seed_artifacts.payload`, `audit_events.before_data/after_data`, `ordinance_uploads.ocr_text`, `fare_quotes` ML features. They are not joinable operational attributes.

**20. What is normalized?**
Operational tables are 3NF/BCNF; see §4 of `02_IT108_DATABASE_DEFENSE.md` for 1NF/2NF/3NF examples and the deliberate snapshot exceptions.

**21. Show a CTE.**
`fn_lookup_fare_route` and the top-destinations query in `docs/defense/sql/defense_demo.sql`.

**22. Show a procedure.**
`pr_demo_set_trip_status` in `docs/defense/sql/procedure_trigger_demo.sql` (demo only). Production uses functions + service-layer transactions.

**23. Show a trigger.**
`audit_events_no_update` rejects UPDATE/DELETE; `fn_touch_updated_at` maintains timestamps.

**24. How do you audit a change?**
`recordAudit` writes actor, action, entity, city, reason, before/after JSONB; the audit table is append-only at the DB layer.

**25. How do you handle a failed transaction?**
The service uses `db.transaction`; any error rolls back the whole block. The API returns a typed error; no partial writes.

**26. Show COMMIT/ROLLBACK.**
`docs/defense/sql/defense_demo.sql` §6: change a city name inside a transaction, show it, roll back, show the original.

**27. What about concurrent publishes?**
`seed_artifacts_one_published` unique index + transaction; the second publisher cannot leave two live seeds.

**28. What about duplicate trips?**
Partial unique index on `trips.client_trip_id`; sync is idempotent and returns the same acknowledgement.

**29. Why no RLS?**
One runtime DB principal and app-layer city scope; RLS needs per-request identity. The decision and revisit plan are in `backend/docs/SECURITY.md` §4.

**30. How do you optimize queries?**
Composite/partial indexes; `EXPLAIN` shows `trips_city_recorded_idx` and `fare_matrix_routes_pkey`; hot queries are sub-millisecond. See `EXPLAIN_PLANS.txt`.

**31. How do you back up?**
`pg_dump -Fc`; restore to `farefair_restore_test`; verify counts. Scripts in `docs/defense/sql/`. Neon provides PITR.

**32. What is your recovery plan?**
Restore the latest dump/PITR into a scratch DB, verify, switch `DATABASE_URL`; for a bad seed, rollback to the previous payload as a new version.

**33. What is your RPO/RTO?**
Thesis environment: Neon PITR (minutes) / restore + switch under an hour. Documented in §9 of the IT108 pack.

---

## C. Security

**34. How are passwords stored?**
scrypt with per-account random salt; verification with `timingSafeEqual`; no plaintext or reversible encryption.

**35. How are sessions stored?**
Opaque `ff_…` token; only SHA-256 digest in `admin_sessions`; 8-hour expiry; logout sets `revoked_at`.

**36. How do you stop brute force?**
5 failed logins → 15-minute persistent lockout (`failed_login_count`, `locked_until`), plus IP rate limiting.

**37. How is authorization enforced?**
`requireAuth` + `requireRole` + `canEditFares` before SQL; DB role adds a second layer.

**38. Show a 403.**
Analyst/LGU editor attempting an admin-only seed publish or another city’s fare edit.

**39. How do you prevent SQL injection?**
Bound parameters (`$1`, `$2`) through `pg`/PGlite; Zod validation; no concatenation; password never reaches SQL.

**40. Are there secrets in GitHub?**
No. `.gitignore` excludes `.env`; `.env.example` has placeholders; the exposed test key was rotated/removed from code. Tokens are never committed.

**41. What security headers?**
`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production.

**42. Why no database DELETE permission?**
The runtime role `farefair_app` has no DELETE/TRUNCATE; admin trip deletion is an explicit audited service path (or a separate privileged operation), and audit rows can never be deleted.

**43. How do you protect the audit trail?**
`audit_events_no_update` trigger + REVOKE UPDATE/DELETE from the runtime role; append-only by design.

**44. What about personal data?**
Trips contain GPS/fare data; access is role-scoped, admin deletion is audited, and the API never exposes another device’s trips. A production deployment should add consent/retention policy.

---

## D. AI, OCR, and documents

**45. Does the AI decide the fare?**
No. AI reads/transcribes the document; the printed row and SQL fare function decide the amount. Rows require admin review.

**46. How do you read a scanned PDF?**
PyMuPDF renders 150-dpi page images; DeepSeek V4.1 Flash vision classifies and transcribes; Tesseract.js is a fallback; rows go to `ocr` review.

**47. How do you know it is a fare matrix?**
The model returns `documentType: fare_matrix | ordinance_text | other`; a non-matrix gets `status=not_matrix` and cannot be applied.

**48. What if the model hallucinates a row?**
The prompt forbids invention; the admin reviews every row; validation catches invalid amounts/discounts; apply is explicit and audited. The AI never auto-applies.

**49. How do you handle old-fare vs emergency columns?**
Prompt + normalization use the current/emergency column; OLD FARE is not treated as a discount. The 2020 scan produced 122 unique rows.

**50. Why 122 vs 124?**
The paper prints 124 rows including duplicate Bugho entries; the unique route set is 122. The seed follows the unique printed rows.

**51. Can it read an ordinance with no table?**
Yes; it classifies `ordinance_text`/`other` and shows a reason instead of applying.

**52. What model/provider?**
OpenCode Go, `deepseek-v4.1-flash`, vision for page images and text for typed documents; reasoning effort low for extraction, high for analysis.

**53. What happens if the AI provider is down?**
The deterministic table parser/OCR fallback runs; the admin sees the warning and can retry. The app never blocks on AI.

---

## E. Flutter, state, offline

**54. How is state managed?**
`TripState` extends `ChangeNotifier`; `ValueNotifier` for fare reference revision and sync revision; screens listen narrowly to avoid rebuilding the map on every GPS tick.

**55. How does the app get a new seed without an app update?**
`/health` reports the published `seedVersion`; the 500 ms health ping nudges `syncNow`; `FareSeedStore` writes the payload; `FareReferenceRepository.reload` bumps revision; the Laws/routes rebuild.

**56. What happens if the app is offline?**
Trips queue in the local outbox; the cached seed remains; the map uses TileStore; sync retries when online.

**57. How do you reconcile old local trips?**
`SyncService.reconcileHistory` asks `/v1/trips/status` for existing client trip ids; only missing trips are queued and uploaded.

**58. How does the offline map work?**
Mapbox `OfflineManager` loads the style pack; `TileStore.loadTileRegion` downloads the Agusan del Norte bounds at z0–14; `READ_AND_UPDATE` reads tiles first and falls back online.

**59. Does offline map cover the whole province?**
Yes, the bbox is derived from the 12-LGU GeoJSON (125.19–125.78 E, 8.68–9.48 N) with margin.

**60. How do you test UI responsiveness?**
`test/adaptive_layout_test.dart` at 320 px / 1.6× text; admin goldens at narrow/wide.

**61. Why Mapbox?**
It provides the vector basemap, GPS overlays, route lines, and an offline TileStore; the app already has the token and the Agusan boundaries.

---

## F. Testing, deployment, Git

**62. How many tests?**
113 backend, 194 Flutter, 13 seed-governance, 10/10 database privilege checks.

**63. What is the most important test?**
Seed governance: a 66-row 2009 payload replaces a 122-row LGU table; rollback publishes a new version; the app rejects nothing silently.

**64. How do you test security?**
`npm run security:check` (roles/grants), auth-admin tests (lockout/RBAC), injection review, no-secrets scan.

**65. How is it deployed?**
Render web service (Node 22, `npm ci --omit=dev`, `node src/server.js`) + Neon PostgreSQL; auto-deploy from GitHub `main`; `/health` checks.

**66. What is the API URL?**
`https://farefair-api.onrender.com`; admin `/admin/`, Swagger `/docs`.

**67. What happens on a cold start?**
The free Render instance wakes on `/health`; the app keeps local trips and retries; the demo should warm it first.

**68. Where is the GitHub repo?**
`https://github.com/Jamester-Mulato/farefair-backend`.

**69. Does every member have commits?**
The current history is backend-heavy; before the defense, each member should add a real branch/PR for their defense pack or module (see gap analysis). Do not fabricate.

**70. Why only `main`?**
It is a gap against the rubric’s feature-branch/PR expectation; the fix is to create real branches/PRs for the remaining work, not to rewrite history.

---

## G. Course-language gaps

**71. The rubric says FastAPI. You use Express. Why?**
The production system is one Node service for the mobile API, admin console and Swagger. It demonstrates the same REST/JSON/PostgreSQL contract with OpenAPI 3.1, Zod validation, async handlers, parameterized SQL and service-layer transactions. If FastAPI is mandatory, a thin adapter can expose the same schema/queries; the database evidence is unchanged.

**72. The rubric says Flutter Web. You have Flutter mobile + web admin.**
The client is Flutter; the admin console is a responsive web surface. The same Flutter codebase is cross-platform, but the Mapbox native/offline and GPS plugins are mobile-specific. The web architecture is demonstrated by the admin console + REST API. If a Flutter Web build is required, the map/offline services need conditional imports; plan it as a follow-up.

**73. The rubric mentions Firebase. You use REST.**
The rubric says “Firebase or a REST API”; REST is the chosen path. The API evidence is stronger because it shows the PostgreSQL integration directly.

**74. Where are camera/gallery/notifications?**
Out of scope. The app uses GPS, network, local storage and the admin file picker. The fare document is an LGU upload, not a rider photo. Explain the scope decision; do not claim features that do not exist.

**75. Why no push notifications?**
The app uses in-app status and the seed/health poll. Push would add FCM setup without changing the fare-transparency flow; it is a future enhancement.

---

## H. Closing answers

**76. What is the strongest technical decision?**
The printed row is the fare authority, and the seed is an immutable, versioned release artifact. AI only reads the document; the SQL function owns the arithmetic.

**77. What would you change with more time?**
Add feature branches/PRs and member commits; a FastAPI/Flutter Web adapter if the course requires the literal stack; automated backup schedule; broader LGU onboarding; push notifications; more field validation.

**78. What did you learn?**
Versioning the fare authority is harder than computing a fare; auditability and rollback are product features, not afterthoughts; AI needs a review gate and a deterministic fallback.
