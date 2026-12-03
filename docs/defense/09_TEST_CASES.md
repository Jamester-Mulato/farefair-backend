# Test case matrix — functional, API, integration, browser, acceptance, security

Use this as the formal test evidence for IT 110 criterion 7 and IT 120 criterion 1/2. Each row has a reproducible action and an observed result.

Legend: ✅ pass · 🟡 verified manually but not automated · ⬜ not run in this environment

---

## A. Functional / UI

| ID | Category | Test | Steps | Expected | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| TC-F-01 | Functional | Commuter matrix loads 68 routes | Open app → Ordinances → Cabadbaran (Commuter) | 68 CTFRB routes, search works | ✅ | `fare_reference_test.dart`, screenshot |
| TC-F-02 | Functional | LGU mode shows ordinance | App bar → LGU personnel → Ordinances → Laws | Ordinance title/number/status from seed | ✅ | screenshot `app-laws-2020.png` |
| TC-F-03 | Functional | LGU route count follows seed | Switch/LGU seed | 66 rows for 2009, 122 for 2020 | ✅ | regression test, production |
| TC-F-04 | Functional | Live trip records | Fare Map → record → stop | GPS breadcrumbs, distance/duration, save | ✅ | `fig1-trip-recording.png` |
| TC-F-05 | Functional | Analysis shows verdict | Open saved trip → Analysis | Verdict + evidence rows + confidence | ✅ | `fig4-trip-analysis.png` |
| TC-F-06 | Functional | Offline map pack | Fare Map → badge | “Agusan del Norte offline map ready” | ✅ | `app-map-offline-ready.png` |
| TC-F-07 | Functional | Search | Cabadbaran tab → search “Luna” | Matching printed row | ✅ | `fare_reference_test.dart` |
| TC-F-08 | Functional | History | Save trip → History | Local trip + sync state | ✅ | widget tests |
| TC-F-09 | Functional | Mode persists | Switch mode → restart | Last mode restored | ✅ | `SurveyModeStore` tests |
| TC-F-10 | Functional | No overflow | 320 px / 1.6× text | No overflow exception | ✅ | `adaptive_layout_test.dart` |

## B. Authentication / authorization / security

| ID | Category | Test | Steps | Expected | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| TC-A-01 | Auth | Valid login | POST `/v1/auth/login` | 200 + bearer token + role | ✅ | `auth-admin.test.js` |
| TC-A-02 | Auth | Invalid login | Wrong password | 401, generic message | ✅ | auth tests |
| TC-A-03 | Auth | Lockout after 5 failures | 5 wrong attempts | 423 + retry time; persisted | ✅ | lockout tests |
| TC-A-04 | Auth | Logout | POST `/v1/auth/logout` | 200, session revoked | ✅ | auth tests |
| TC-A-05 | Auth | Protected endpoint | No token → `/v1/admin/...` | 401 | ✅ | auth tests |
| TC-A-06 | AuthZ | Analyst write | Analyst token → fare write | 403 | ✅ | role tests |
| TC-A-07 | AuthZ | City scope | LGU editor edits another city | 403 | ✅ | role tests |
| TC-S-01 | Security | DB privilege drill | `npm run security:check` | 10/10 | ✅ | `SECURITY.md` |
| TC-S-02 | Security | Audit immutability | `UPDATE audit_events` | trigger rejects | ✅ | `audit_events_no_update` |
| TC-S-03 | Security | SQL injection | `login=' OR 1=1 --` | 401/validation, no SQL error | ✅ | injection review/tests |
| TC-S-04 | Security | Security headers | `curl -I /health` | nosniff, DENY, referrer, permissions | ✅ | `app.js` |
| TC-S-05 | Security | No secrets | `git grep` for keys | no secret | ✅ | repo scan |

## C. Data / CRUD / transactions

| ID | Category | Test | Steps | Expected | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| TC-D-01 | CRUD | Create trip | POST `/v1/trips` | 201/200, row persisted | ✅ | API tests |
| TC-D-02 | CRUD | Read trip | GET `/v1/trips/:id` | 200, points/quote | ✅ | API tests |
| TC-D-03 | CRUD | Update status | PATCH `/v1/trips/:id/status` | 200, audit | ✅ | API tests |
| TC-D-04 | CRUD | Delete trip | DELETE `/v1/admin/trips/:id` | 200, audit snapshot | ✅ | admin tests |
| TC-D-05 | CRUD | Fare route update | PUT/PATCH fare route | 200, audit, matrix changed | ✅ | admin tests |
| TC-D-06 | Data | Idempotent sync | POST same `clientTripId` twice | duplicate/ack, no rewrite | ✅ | sync test |
| TC-D-07 | Data | Validation | negative distance/passengers | 400/422 | ✅ | API tests |
| TC-D-08 | Data | Body limit | >2 MB JSON | 413 | ✅ | `app.js`/tests |
| TC-D-09 | Data | Upload/apply transaction | Upload DOCX → apply | rows replaced, audit, validation | ✅ | seed-governance tests |
| TC-D-10 | Data | Compile/publish | Compile → publish | hashed artifact, one published | ✅ | seed tests |
| TC-D-11 | Data | Rollback | Rollback v15 | new version v18, matrix restored | ✅ | rollback test + production |
| TC-D-12 | Data | COMMIT | `BEGIN; UPDATE; COMMIT` | change committed | ✅ | `defense_demo.sql` |
| TC-D-13 | Data | ROLLBACK | `BEGIN; UPDATE; ROLLBACK` | change undone | ✅ | `defense_demo.sql` |

## D. Integration / end-to-end

| ID | Category | Test | Steps | Expected | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| TC-I-01 | Integration | App → API → DB | Record/sync trip | accepted, DB row, ack | ✅ | sync test |
| TC-I-02 | Integration | Admin → API → DB → app | Upload/apply/publish | seed version; app reload | ✅ | production scan/v18 |
| TC-I-03 | Integration | Seed gate | Older seed version | app ignores until new version | ✅ | rollback story |
| TC-I-04 | Integration | Health version | GET `/health?cityId=...` | published seedVersion | ✅ | production |
| TC-I-05 | Integration | Offline queue | Disable network, save trip | local queue, retry later | ✅ | `SyncService` tests |
| TC-I-06 | Integration | PDF/DOCX reader | Upload typed/scanned | classification + rows | ✅ | production scan |
| TC-I-07 | Integration | Not a matrix | Upload prose | `not_matrix`, no apply | ✅ | code path/tests |
| TC-I-08 | Integration | Mapbox style/tiles | Open map | map renders | ✅ | phone screenshot |

## E. Browser / admin UI

| ID | Category | Test | Steps | Expected | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| TC-B-01 | Browser | Admin login | Open `/admin/` | login screen | ✅ | `login_wide.png` |
| TC-B-02 | Browser | 1440 px | Admin at wide | no overflow | ✅ | goldens |
| TC-B-03 | Browser | 320 px | Admin at narrow | no overflow | ✅ | `overview_narrow.png` |
| TC-B-04 | Browser | Fare Seeds | `#/seeds` | upload/review/apply/publish | ✅ | screenshot |
| TC-B-05 | Browser | AI loading | Upload | progress card, no page flash | ✅ | code/UI |
| TC-B-06 | Browser | Empty state | No uploads | empty message | ✅ | admin UI |
| TC-B-07 | Browser | Validation error | Bad amount | inline/notice error | ✅ | admin UI |
| TC-B-08 | Browser | Audit log | `#/audit` | entries, CSV export | ✅ | `audit_wide.png` |
| TC-B-09 | Browser | Trips | `#/trips` | filters, detail, delete | ✅ | `trips_wide.png` |

## F. Performance / database

| ID | Category | Test | Steps | Expected | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| TC-P-01 | Performance | Trip 30-day query | `EXPLAIN ANALYZE` | index scan, no sort | ✅ | 0.686 ms |
| TC-P-02 | Performance | Route query | `EXPLAIN ANALYZE` | PK index, 66 rows | ✅ | 0.208 ms |
| TC-P-03 | Performance | Active matrix lookup | partial unique index | index scan | ✅ | `EXPLAIN_PLANS.txt` |
| TC-P-04 | Backup | Dump/restore | `backup_restore.ps1` | counts match | ✅ | script |
| TC-P-05 | Maintenance | Migration | `npm test migrations` | 3 migrations applied | ✅ | migrations test |

## G. Acceptance / demo

| ID | Category | Test | Steps | Expected | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| TC-ACC-01 | Acceptance | 2020 scanned ordinance end-to-end | Upload scan → review → apply → compile → publish | 122 unique rows, seed vN, app 2020 | ✅ | production |
| TC-ACC-02 | Acceptance | 2009 ordinance replaces 2020 | Upload 2009 → apply | 66 rows, title 2009 | ✅ | production/screens |
| TC-ACC-03 | Acceptance | Rollback to 2020 | Rollback v15 | new v18, app 2020 | ✅ | production |
| TC-ACC-04 | Acceptance | Commuter unaffected | Publish LGU seed | commuter stays 68 CTFRB | ✅ | regression test |
| TC-ACC-05 | Acceptance | Offline pack | Open Fare Map | ready badge | ✅ | phone |
| TC-ACC-06 | Acceptance | Demo fallback | Kill API | screenshots/queue | ✅ | runbook |
