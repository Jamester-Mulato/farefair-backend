# IT 120 — Final project presentation pack

**Project:** FareFair — AI-assisted fare transparency and overcharging detection for Cabadbaran City tricycle commuters
**Format:** live demo + slides, 10–12 minutes + Q&A
**Goal:** score 4/4 on all seven criteria by showing one coherent story: **the document is the authority, the app is the evidence, the seed is the release.**

---

## 1. One-sentence opening

> “A commuter in Cabadbaran cannot easily see the legal tricycle fare for their exact route, and the LGU cannot replace a printed fare table quickly. FareFair turns the ordinance into a searchable, auditable fare seed, records the trip with GPS evidence, and explains an overcharge without letting AI invent a price.”

---

## 2. Rubric evidence at a glance

| Criterion | Wt | Evidence to show | Member |
| --- | --- | --- | --- |
| 1. App Features and Functionality | 25% | Commuter matrix, search, live trip, analysis, history, offline map, LGU mode, admin upload/apply/publish/rollback | Sam + Aira |
| 2. Data Integration and Security | 20% | `/v1/sync` round trip, idempotent retry, loading/error states, HTTPS, scrypt, bearer digests, lockout, RBAC, audit, no secrets | Jamester |
| 3. Architecture and Code Quality | 15% | screens/widgets/models/services/state layers; Express routes/services/lib; 194 Flutter tests; 113 backend tests; analyzer clean | Sam + Jamester |
| 4. UI/UX Design | 10% | phone screenshots, admin 320 px goldens, AI loading card, empty/validation/error states, animations/gestures, Semantics | Sam |
| 5. Version Control and Collaboration | 10% | GitHub repo, progressive commits, README setup/features/screenshots, branch/PR plan | Jamester |
| 6. Presentation and Demo | 10% | [demo script](05_DEMO_SCRIPT.md), fallback screenshots, all members speak | All |
| 7. Q&A and Ownership of Logic | 10% | [Q&A bank](06_QA_BANK.md), ownership matrix, source-file traceability | All |

---

## 3. Criterion 1 — App features and functionality (25%)

### Feature matrix

| Feature | User | What works | Evidence | Demo |
| --- | --- | --- | --- | --- |
| Commuter fare matrix | Commuter | 68 CTFRB routes, search, fare + 20% display | `FareMatrixScreen`, `fare_reference_repository.dart`, screenshot | Open Fare Reference → Cabadbaran |
| LGU ordinance | LGU | 66/122 routes, Laws title/number from seed, status, base fare | `FareInstrumentCatalog`, `_applySeedInstrument`, screenshot | Switch to LGU → Laws |
| Live trip | Commuter | GPS, breadcrumbs, distance/duration, passenger/discount, quote | `LiveTripRecordingScreen`, `LocationTrackingService` | Start recording → show map |
| Assessment | Commuter | Published-band verdict, evidence rows, AI explanation | `AssessmentSession`, `overcharge`, `trip_analysis` | Analysis card |
| History/sync | Commuter | Local store, idempotent outbox, seed refresh | `TripHistoryStore`, `SyncService` | History + sync status |
| Offline map | Commuter | Mapbox TileStore pack for Agusan del Norte | `OfflineMapService` | Show “offline map ready”; disable data |
| Admin upload | Admin | PDF/DOCX, AI classification, review rows | `app-seeds.js`, `ordinance-service.js` | Upload a scanned page |
| Admin seed | Admin | validate, compile, publish, rollback | `seed-service.js` | Publish/rollback |
| Admin trips/audit | Admin | filter, detail, delete, audit | `routes/admin.js`, golden screenshots | Trips/Audit |

### Device access — say this exactly if asked

| Device access | FareFair use |
| --- | --- |
| GPS/location | Live trip recording, map puck, distance/duration |
| Network | REST sync, seed refresh, Mapbox tiles |
| Local storage | Trip outbox, cached seed, Mapbox TileStore |
| File picker | Admin ordinance upload (browser) |
| Camera/gallery | Not in scope; the fare document is an LGU upload, not a rider photo |
| Notifications | In-app status/toast only; push is out of scope |

Do not apologize for the scope; explain that the rubric’s examples are not a checklist of every sensor.

---

## 4. Criterion 2 — Data integration and security (20%)

### What to show

1. **Round trip:** app `POST /v1/sync` → Express → PostgreSQL → `accepted`/`acknowledged` + newer seed.
2. **Idempotent retry:** send the same `clientTripId` twice; second returns duplicate/acknowledged, no rewrite.
3. **Loading/error:** kill network; app keeps the trip in the outbox and shows a retry state.
4. **Security:** admin login, lockout after 5 failures, 403 for analyst write, audit entry.
5. **No secrets:** show `.gitignore` and `.env.example`; no real key in GitHub.

### Talking points

- REST (not Firebase) is allowed by the rubric.
- HTTPS in production; HSTS; security headers.
- Passwords: scrypt + random salt; sessions: SHA-256 token digest; 8-hour expiry.
- Lockout persisted in `admin_users`, not memory.
- SQL: bound parameters; no string concatenation.
- Audit: append-only trigger; before/after JSONB.

---

## 5. Criterion 3 — Architecture and code quality (15%)

### Folder story

```text
lib/
  screens/      UI + navigation
  widgets/      reusable UI (FareFairAppBar, LiquidGlass, MapCanvasWidget)
  models/       immutable data (FareReference, TripRecord)
  services/     data + platform (SyncService, FareSeedStore, OfflineMapService)
  state/        TripState (ChangeNotifier) + app-wide fare state
backend/src/
  routes/       HTTP validation + auth boundary
  services/     fare, seed, ordinance, analysis, LLM
  lib/          auth, errors, serialize, gate
  db.js         pg/PGlite adapter + migrations
```

### Quality evidence

- `flutter test` 194 passing.
- `cd backend && FAREFAIR_LLM_DISABLED=true npm test` 113 passing.
- `flutter analyze lib` 0 errors / 0 warnings (10 Mapbox deprecation infos).
- Reusable widgets and one state path; no API calls in widgets.
- Effective Dart style; formatter run; no hard-coded secrets.

### Be ready to open

- `lib/services/sync_service.dart` — outbox, idempotency, health nudge, seed reload.
- `lib/services/fare_reference_repository.dart` — LGU seed replaces routes, commuter untouched.
- `backend/src/services/seed-service.js` — validate/compile/publish/rollback.
- `backend/src/services/ordinance-service.js` — AI/OCR/review/apply.

---

## 6. Criterion 4 — UI/UX design (10%)

### Show

- Phone: Fare Map → Fare Reference → Laws/Cabadbaran → Live Trip → Analysis → History.
- Admin: 320 px `overview_narrow.png`, `login_narrow.png`, wide `fares_wide.png`, `ordinance_wide.png`.
- AI reading card: page progress, elapsed, ETA, adaptive polling, offline backoff.
- Empty/validation/error states; no dead ends.
- Animations/gestures: entrance animations, liquid press, bottom-sheet drag, map gestures, haptics.
- Accessibility: `Semantics` on ordinance card, touch targets, contrast, reduced motion, responsive text scale.

### Design rationale

- Paper/forest palette matches the legal-document subject.
- One primary action per screen; the pipeline says “next action”.
- The map is the hero for the commuter; the document card is the hero for the LGU.
- Loading states are explicit because AI/OCR and free-host cold starts are real.

---

## 7. Criterion 5 — Version control and collaboration (10%)

### Current evidence

- App repo: `https://github.com/Jamester-Mulato/farefair-app`
- Backend/database/admin repo: `https://github.com/Jamester-Mulato/farefair-backend`
- Merged PRs: backend #1 evidence pack, #2 README links, #3 cheat sheet, #4 pack refresh; app #1 README links.
- Progressive commits: schema → security → trips → seed governance → AI reader → rollback → tests.
- README with setup, features, screenshots, architecture, tests; this defense pack and diagrams.

### Fix before the defense (important)

The repository is currently `main` only. The rubric asks for feature branches/PRs and meaningful commits from every member. Do this with **real** work, not fabricated history:

```bash
# one branch per member/module
git checkout -b defense/it108-database-pack
git add docs/defense/02_IT108_DATABASE_DEFENSE.md docs/defense/diagrams/erd-*.png
git commit -m "docs(it108): add ERD, normalization and SQL defense pack"
git push -u origin defense/it108-database-pack
# open PR, request review, merge

git checkout main
git checkout -b defense/it110-web-pack
# add 03_IT110..., screenshots, demo script
git commit -m "docs(it110): add web systems defense pack and demo script"
git push -u origin defense/it110-web-pack
```

Add `.github/PULL_REQUEST_TEMPLATE.md` and `CONTRIBUTING.md`; assign each member a real section. A PR with one meaningful doc commit is better than a fake 50-commit history.

---

## 8. Criterion 6 — Presentation and demo (10%)

### 10-minute flow

| Time | Segment | Who | Screen |
| --- | --- | --- | --- |
| 0:00 | Problem, users, one-sentence solution | Jamester | Title |
| 0:45 | Architecture: app → API → PostgreSQL → seed | Jamester | Architecture diagram |
| 1:45 | Commuter matrix + search | Sam | Fare Reference |
| 2:45 | Live trip + GPS | Sam | Live Trip |
| 4:00 | Analysis + AI explanation | Sam | Analysis |
| 5:00 | Offline map | Sam | Map + airplane mode |
| 5:45 | LGU mode + Laws title/routes | Aira | Laws/Cabadbaran |
| 6:45 | Admin upload → AI review → apply | Aira | Fare Seeds |
| 8:15 | Compile/publish → app updates | Aira | Admin + app |
| 9:15 | Rollback → new version | Jamester | Admin + app |
| 9:45 | Tests/deployment/close | Jamester | Test evidence |

### Fallbacks

- If the phone network fails: use the downloaded screenshots (`docs/paper/figures/`, `test/admin/goldens/`).
- If Render is cold: open `/health` first; keep a browser tab warm.
- If AI provider is down: show the last upload/review result and explain the fallback parser.
- If the phone is unavailable: run the admin console and the API; use the app screenshots.
- If the map is offline: show the “offline map ready” badge and the screenshot.

### Delivery rules

- Every member speaks; no one reads a script.
- One feature per sentence; one proof per claim.
- Never say “AI decides the fare.” Say “AI reads the document; the printed row decides the fare.”
- If a demo step fails, say what it proves and move to the fallback screenshot.

---

## 9. Criterion 7 — Q&A and ownership (10%)

| Member | Owns | Can explain |
| --- | --- | --- |
| Jamester | Database, Express API, fare engine, seed governance, AI pipeline, deployment | ERD, normalization, SQL functions, transactions, security, rollback, Render/Neon |
| Aira | LGU workflow, ordinance review, admin UX, seed publishing, QA | upload/classify/review/apply, Laws title, seed validation, audit |
| Sam | Flutter app, fare reference, trip evidence, offline map, UI | state management, sync outbox, Mapbox TileStore, responsive UI, assessment session |

Each member must be able to open **one file they own** and explain the decision. Do not let one person answer every technical question. Use the [Q&A bank](06_QA_BANK.md).

---

## 10. Slide plan (12 slides)

1. **Title** — FareFair, team, course, date.
2. **Problem** — printed ordinance vs rider; three user roles.
3. **Solution** — one diagram: document → seed → app → evidence.
4. **Architecture** — `architecture.png`.
5. **Database** — `erd-core.png`; 28 tables, versioned fare authority.
6. **Fare engine & seed governance** — functions, validate/compile/publish/rollback.
7. **AI ordinance reader** — upload → classify → review → apply; scan result.
8. **Offline map** — TileStore, province bounds, “ready” badge.
9. **Security & audit** — scrypt, lockout, RBAC, append-only.
10. **Demo screens** — 4 screenshots (commuter, trip, analysis, admin).
11. **Testing & deployment** — 113/194/13/10, Render/Neon, health.
12. **Close & Q&A** — “The document is the authority; the app is the evidence; the seed is the release.”

Speaker notes and Q&A are in `05_DEMO_SCRIPT.md` and `06_QA_BANK.md`.

---

## 11. Pre-defense checklist

- [ ] Phone charged; APK installed; production API URL; seed vN loaded.
- [ ] Offline map badge says ready; screenshot saved.
- [ ] Admin login works; know the password from the environment (never on the slide).
- [ ] `/health` and `/docs` open in a warm tab.
- [ ] Test evidence printed: 113 backend, 194 Flutter, 13 seed, 10/10 security.
- [ ] Backup screenshots on the laptop.
- [ ] Database backup/restore script visible.
- [ ] Every member knows their two-minute segment and two owned files.
- [ ] Rehearse once with a timer; cut the least important feature, not the story.
