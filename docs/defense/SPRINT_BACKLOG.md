# Sprint backlog, iterations and acceptance criteria

This is the methodology artifact for IT 110 / IT 120. It documents real increments, not a fictional calendar. Dates are the actual work window (September–December 2026).

---

## 1. Delivery approach

**Iterative increments with a vertical slice each time.** Every iteration ended with a runnable path:

1. A database and a readable city catalog.
2. A fare engine and a trip record.
3. A mobile matrix + live trip.
4. Seed governance + admin console.
5. AI document reader + review/apply.
6. Offline map + instant seed reload + defense evidence.

**Definition of done:** tests pass, audit entry written where applicable, README/docs updated, no secrets in Git, demo path verified on the production URL.

---

## 2. Iterations

| Iteration | Goal | Delivered | Acceptance evidence |
| --- | --- | --- | --- |
| I0 — Discovery | Problem, users, documents, scope | City/role model, fare documents, thesis scope | `README.md`, `docs/paper/` |
| I1 — Database core | Versioned fare authority | 28-table schema, fare functions, views, constraints | `backend/db/001_schema.sql`, IT108 ERD |
| I2 — Security + audit | Least privilege, append-only trail | Roles, GRANT/REVOKE, scrypt, sessions, audit trigger | `002_security.sql`, `SECURITY.md`, 10/10 check |
| I3 — API + trips | CRUD, sync, evidence | `/v1/trips`, `/v1/sync`, trip points, quotes, anomaly | 113 backend tests |
| I4 — Mobile fare reference | Commuter + LGU modes | Matrix, Laws, mode picker, seed cache | 194 Flutter tests |
| I5 — Live trip + analysis | GPS evidence and verdict | Recording, distance/duration, assessment session, AI narration | `AssessmentSession`, figures 1–5 |
| I6 — Seed governance | Validate/publish/rollback | Compile, publish, rollback, audit, admin UI | seed-governance tests |
| I7 — AI ordinance reader | Read typed/scanned documents | PyMuPDF, OCR, vision, classification, review gate, background poll | production 2020 scan, 122 unique rows |
| I8 — Offline + instant seed | Offline map, live reload | TileStore pack, health version nudge, FareReference reload | phone “offline map ready”, seed v15/v18 |
| I9 — Defense | Evidence pack, diagrams, deck | This folder + test evidence + demo runbook | crosswalk, 113/194/13/10 |

---

## 3. Backlog (user stories)

Status: ✅ done · 🟡 partial · ⬜ follow-up

### Commuter

| ID | User story | Acceptance criteria | Status | Evidence |
| --- | --- | --- | --- | --- |
| C-01 | As a commuter, I can open the CTFRB matrix and search a destination | 68 routes, search by from/to/via/remark, no fare is computed | ✅ | `FareMatrixScreen`, tests |
| C-02 | As a commuter, I can record a live trip with GPS | Start/stop, distance, duration, breadcrumbs, save | ✅ | `LiveTripRecordingScreen` |
| C-03 | As a commuter, I can see whether I was overcharged | Verdict + evidence rows + confidence; no invented amount | ✅ | `AssessmentSession`, tests |
| C-04 | As a commuter, I can use the map offline in Agusan del Norte | Pack ready badge; map reads TileStore | ✅ | `OfflineMapService`, phone badge |
| C-05 | As a commuter, my trips sync and retry without duplicates | Outbox + idempotent `clientTripId` | ✅ | `SyncService`, backend sync test |
| C-06 | As a commuter, I can see my history and sync status | Local list + pending count + last error | ✅ | `TripHistoryStore`, History tab |

### LGU

| ID | User story | Acceptance criteria | Status | Evidence |
| --- | --- | --- | --- | --- |
| L-01 | As LGU personnel, I can switch to the LGU interface | Mode persists; commuter default | ✅ | `SurveyModeStore`, city picker |
| L-02 | As LGU personnel, I can read the published ordinance title in Laws | Title/number from seed, not hard-coded | ✅ | `_applySeedInstrument`, 2009/2020 screens |
| L-03 | As LGU personnel, I can see exactly the published routes | 66/122 routes, no merge with old table | ✅ | seed payload, regression test |
| L-04 | As LGU personnel, the new seed reaches me without a restart | Health nudge + reload | ✅ | `sync_service.dart`, `fare_reference_repository.dart` |

### Admin

| ID | User story | Acceptance criteria | Status | Evidence |
| --- | --- | --- | --- | --- |
| A-01 | As an admin, I can sign in securely | scrypt, bearer, lockout, audit | ✅ | auth tests |
| A-02 | As an admin, I can upload a typed or scanned ordinance | PDF/DOCX, 30 MB, background, classification | ✅ | ordinance service, production scan |
| A-03 | As an admin, I can review every AI row before apply | editable table, apply requires review | ✅ | `app-seeds.js`, `ocr` status |
| A-04 | As an admin, I can apply the table and replace old rows | transaction, delete missing, update ordinance | ✅ | applyUpload, production 2009 |
| A-05 | As an admin, I can validate/compile/publish a seed | 12 checks, hash, one published | ✅ | seed-service, tests |
| A-06 | As an admin, I can roll back to an older ordinance | new version with old payload, matrix restore, app update | ✅ | rollback test, production v18 |
| A-07 | As an admin, I can filter/open/delete a trip | filters, detail, hard delete + audit | ✅ | admin routes |
| A-08 | As an admin, I can read the audit trail | append-only, actor/reason/before/after | ✅ | audit view, trigger |
| A-09 | As an admin, I see the AI reading progress | page + elapsed + ETA + adaptive polling | ✅ | loading card |
| A-10 | As an admin, I can use the console at 320 px | responsive goldens, no overflow | ✅ | admin goldens |

### Platform / quality

| ID | User story | Acceptance criteria | Status | Evidence |
| --- | --- | --- | --- | --- |
| P-01 | As a developer, I can run the stack locally | `npm run db:reset` + `npm start` | ✅ | README |
| P-02 | As a developer, I can run tests without an LLM key | `FAREFAIR_LLM_DISABLED=true npm test` | ✅ | 113 tests |
| P-03 | As a developer, I can restore a backup | dump → scratch DB → verify counts | ✅ | backup scripts |
| P-04 | As a developer, I can deploy from GitHub | Render auto-deploy + health | ✅ | `render.yaml`, live URL |
| P-05 | As a team, we use branches/PRs | each member branch + PR | 🟡 | create before defense; see gap analysis |
| P-06 | As a team, every member has meaningful commits | commit per module | 🟡 | backend history is Jamester-heavy; add real member commits |

---

## 4. Risks and decisions

| Risk | Decision / mitigation |
| --- | --- |
| Render 512 MB OOM on 8-page scans | Render at 150 dpi only when needed; no 400-dpi page; no WASM OCR fallback when a model is configured |
| App ignored a rollback because version was lower | Rollback clones the old payload into a **new** version; app version gate stays monotonic |
| App did not update after publish | `/health` returns `seedVersion`; 500 ms health nudge; `FareReferenceRepository.reload` |
| Admin did not know AI progress | dedicated loading card with page/elapsed/ETA/adaptive poll |
| Commuter accidentally inheriting LGU ordinance | repository ignores non-LGU seeds; commuter uses bundled matrix |
| Seed title overwritten by signature page | vision reader keeps the first non-empty title/number |
| Old-fare column mistaken for discount | prompt + normalization: non-20% discounted values nulled for review |
| Duplicate Bugho rows | unique route set 122; paper prints 124 rows |
| No GitHub branches/PRs | real branches/PRs for defense docs before the panel |

---

## 5. Review checklist for each PR

- [ ] The change has one purpose and a clear title.
- [ ] Tests added/updated; `flutter test` and `npm test` pass.
- [ ] No secret, no real credential, no `.env`.
- [ ] Audit/transaction path considered for writes.
- [ ] README/docs updated if behavior changed.
- [ ] Screenshot or SQL evidence attached for UI/schema changes.
- [ ] Another member reviewed the diff.
