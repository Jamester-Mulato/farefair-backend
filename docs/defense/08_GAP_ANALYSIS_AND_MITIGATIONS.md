# Gap analysis and mitigations

The goal is not to hide the differences between the rubric language and the shipped system. It is to make every difference **explainable, evidenced, and fixable before the defense**.

---

## 1. FastAPI vs Express 5

| Rubric says | Shipped system | Risk | Best response |
| --- | --- | --- | --- |
| IT108: “PostgreSQL and FastAPI” | Node.js 22 / Express 5 REST API | Panel may mark the framework mismatch | Show the equivalent REST/PostgreSQL evidence: OpenAPI 3.1 (`/docs`), Zod validation, async handlers, service-layer transactions, parameterized SQL. Use the exact wording below. If the panel requires FastAPI literally, provide a thin adapter (below). |

**Say this:**

> “The database and the REST contract are the deliverable. The production service is Express because the mobile API, admin console and Swagger are one Node deployment on Render. The same PostgreSQL schema, queries, transactions and security are exposed through OpenAPI 3.1 and validated with Zod. If the course requires FastAPI specifically, the FastAPI adapter uses the same schema and SQL; the database design does not change.”

**Do not say:** “FastAPI is the same as Express” or “we used FastAPI” if you did not.

**Optional 90-minute mitigation: a thin FastAPI adapter**

Create `backend/fastapi_adapter.py` with:

- `GET /health` → `SELECT 1`.
- `GET /cities` → `v_city_catalog`.
- `GET /cities/{city}/fare-routes` → `v_official_fare_routes`.
- `POST /trips` → parameterized insert into `trips`/`trip_points` in one transaction.
- `GET /trips/{id}` → `v_trip_enriched`.

Use `asyncpg` or `psycopg` and the same `DATABASE_URL`; add a `requirements.txt`. This is a **demonstration adapter**, not the production path. State that clearly. If you cannot build/deploy it, do not present it as done.

---

## 2. Flutter Web vs Flutter mobile + web admin

| Rubric says | Shipped system | Risk | Best response |
| --- | --- | --- | --- |
| IT110: “Flutter Web” | Flutter mobile app + responsive HTML/CSS/JS admin console | Panel may expect a Flutter Web build | Show the Flutter codebase and the web admin surface; explain the native plugins (Mapbox, GPS, TileStore) are mobile-specific. If strict, scope a Flutter Web shell for fare lookup (no map/GPS) as a follow-up. |

**Say this:**

> “The rider client is Flutter; the web surface is the responsive admin console served by the same API. The fare lookup, auth, CRUD and seed workflows are fully web-accessible. The Mapbox offline pack and GPS are native mobile capabilities; a Flutter Web build would need conditional imports for those plugins.”

**What not to claim:** that the current APK is a Flutter Web deployment.

**Quick mitigation if asked for a web demo:** open `/admin/` in the browser; it is the deployed web system (login, trips, fares, upload, audit, responsive at 320 px). Show the admin goldens.

---

## 3. Firebase vs REST

The IT120 rubric explicitly allows “Firebase **or** a REST API”. FareFair uses REST. Evidence: `/v1/sync`, `/v1/trips`, auth, OpenAPI, 113 backend tests. No gap.

---

## 4. Camera / gallery / notifications

| Rubric example | FareFair | Response |
| --- | --- | --- |
| Camera | Not used | The fare document is an LGU upload, not a rider photo. The app uses GPS, network, local storage and the admin file picker. |
| Gallery | Not used | Same scope decision. |
| Notifications | In-app status/toast only | The seed/health poll provides live updates; push is a future enhancement. |

Say: “Those are examples of device access, not a mandatory feature list. The device access FareFair needs is GPS, network, local storage and file upload; all four are demonstrated.”

If the panel insists, the fastest add is a **receipt photo** attachment using `image_picker`, stored with the trip. Do not add it the night before unless tested.

---

## 5. Feature branches / PRs / every member’s commits

**Current state:** backend repo has `main` only; commits are mostly Jamester. The root Flutter project is not a Git repository.

**Risk:** IT120 criterion 5 and IT110 criterion 8 explicitly reward feature branches, PRs, and meaningful commits from every member.

**Fix before the defense (real work, 30–60 minutes):**

1. Initialize/attach the root project to GitHub if it is not already (or use the backend repo for the defense docs).
2. Create one branch per member/module:
   - `defense/it108-database-pack` (Jamester)
   - `defense/it110-web-pack` (Aira)
   - `defense/it120-presentation-pack` (Sam)
   - `feature/offline-map` (Sam) — if the map code is not already committed
3. Each branch adds that member’s real artifact (docs, tests, screenshots) and a meaningful commit.
4. Open a PR, request a review from another member, merge.
5. Add `.github/PULL_REQUEST_TEMPLATE.md` and `CONTRIBUTING.md`.

**Do not fabricate commits or backdate them.** A small number of real PRs is better than a fake history.

**If there is no time for PRs:** show the commit history, README, and this defense pack; say “the remaining evidence is being merged through the branch/PR workflow; the repository currently shows the backend integration history.” Do not claim branches that do not exist.

---

## 6. README screenshots

The root `README.md` now includes architecture, ERD, app screenshots and admin goldens. If the GitHub repo is backend-only, copy the relevant screenshots into `backend/docs/defense/` and link them from the backend README, or present the root README as the project README.

---

## 7. Stored procedures

The production schema uses **functions** for fare arithmetic and **service-layer transactions**; a stored procedure is not needed for the request path. The rubric asks for procedures among “appropriate advanced features”. Mitigation: `docs/defense/sql/procedure_trigger_demo.sql` provides a real `pr_demo_set_trip_status` procedure for the demo database. Say: “The production path uses functions + transactions; the procedure is included to demonstrate the construct.”

---

## 8. RLS

No RLS because one API principal + application city scope. This is a defensible architecture, not an omission. Show the decision table in `backend/docs/SECURITY.md` §4 and the revisit plan. If the panel asks “why not RLS?”, answer with the per-request identity problem, not “we ran out of time.”

---

## 9. Backup automation

The repo has restore scripts and Neon PITR, but no scheduled backup job in the repo. Mitigation: show the restore drill; state that production uses Neon’s managed PITR and the thesis environment restores into a scratch DB. If asked for a schedule, propose:

- nightly `pg_dump -Fc` to object storage, 7 daily / 4 weekly retention;
- monthly restore test into `farefair_restore_test`;
- alert on backup failure;
- document RPO/RTO.

---

## 10. Offline map verification

The phone shows “Agusan del Norte offline map ready”; the airplane-mode screenshot was not captured because disabling Wi-Fi also cut the ADB link. Mitigation: at the defense, turn off **mobile data only** (keep Wi-Fi off after the pack is ready) or use the phone’s quick settings; pan the map; show the badge. If the map is blank, fall back to the online map and explain the pack state.

**Do not claim a full offline render test if you did not see it.** Say “the pack reports ready; the TileStore is configured to read first.”

---

## 11. AI provider / cost

The AI path needs `FAREFAIR_LLM_API_KEY` in the environment. No key is committed. For the demo, pre-upload the scanned ordinance or use the 4-row demo DOCX; do not depend on a live 3-minute scan. Have the deterministic parser/OCR fallback story ready.

---

## 12. Data privacy / ethics

Trips contain GPS and fare data. The thesis should state:

- data is used for fare transparency and overcharge analysis;
- admin access is role-scoped and audited;
- no passenger identity is stored beyond the device id;
- production deployment should add consent, retention, and a deletion policy;
- the AI provider receives document images/text, not trip GPS.

If asked “is this surveillance?”, answer: “It is a fare-evidence tool; GPS is only recorded during a user-initiated trip, and the analysis is about the fare, not the person.”

---

## 13. The 10-minute pre-defense fix list

| Priority | Fix | Time | Owner |
| --- | --- | --- | --- |
| 1 | Create 3 real branches/PRs with each member’s defense section | 30 min | All |
| 2 | Add root README screenshots + architecture/ERD | done | Jamester |
| 3 | Print/export the crosswalk + IT108/IT110/IT120 packs | 15 min | Aira |
| 4 | Rehearse the 10-minute demo with fallback screenshots | 30 min | All |
| 5 | Pre-stage the 2020 upload in `ocr` review or use the 4-row demo DOCX | 10 min | Aira |
| 6 | Verify phone offline badge + network on | 5 min | Sam |
| 7 | Open `/health`, `/docs`, admin, app tabs | 5 min | Jamester |
| 8 | Know the FastAPI/Flutter Web wording exactly | 10 min | All |

---

## 14. Exact answers for the two most likely challenges

**“Why is this not FastAPI?”**

> “The production service is Express 5, but the deliverable the rubric assesses — a secure REST API over PostgreSQL with CRUD, validation, transactions and documentation — is fully present. The OpenAPI 3.1 contract, the 113 passing tests and the live endpoints are the evidence. If the course requires the FastAPI framework specifically, the database and SQL are unchanged; a thin FastAPI adapter can expose the same queries.”

**“Why is this not Flutter Web?”**

> “The rider client is Flutter and the admin console is the deployed web surface. The native Mapbox offline pack and GPS are mobile capabilities; the web workflows (login, CRUD, fare catalog, upload, audit) are fully accessible at `/admin/`. If a Flutter Web build is required, the fare lookup and admin flows can be compiled for web; the map/GPS plugins need conditional imports.”
