# Defense pack — start here

This folder is the presentation and defense evidence for **FareFair** across:

- **IT 108** — Advanced Database Management System
- **IT 110** — Web Systems and Technologies
- **IT 120** — Integrative Programming and Technologies 2

## Read in this order

| # | File | Use it for |
| --- | --- | --- |
| 1 | [01_RUBRIC_CROSSWALK.md](01_RUBRIC_CROSSWALK.md) | The master map: every criterion → evidence → demo action |
| 2 | [02_IT108_DATABASE_DEFENSE.md](02_IT108_DATABASE_DEFENSE.md) | ERD, normalization, SQL, transactions, security, EXPLAIN, backup, API integration |
| 3 | [03_IT110_WEB_SYSTEMS_DEFENSE.md](03_IT110_WEB_SYSTEMS_DEFENSE.md) | Requirements, architecture, CRUD, auth, UI/UX, specialized features, testing, deployment |
| 4 | [04_IT120_PRESENTATION_DEFENSE.md](04_IT120_PRESENTATION_DEFENSE.md) | Seven presentation criteria, member ownership, slide plan, checklist |
| 5 | [05_DEMO_SCRIPT.md](05_DEMO_SCRIPT.md) | 10-minute live demo, fallbacks, IT108 SQL demo |
| 6 | [06_QA_BANK.md](06_QA_BANK.md) | 78 likely questions with short answers |
| 7 | [07_TEST_EVIDENCE.md](07_TEST_EVIDENCE.md) | Commands and results (113 backend / 194 Flutter / 13 seed / 10/10 security) |
| 8 | [08_GAP_ANALYSIS_AND_MITIGATIONS.md](08_GAP_ANALYSIS_AND_MITIGATIONS.md) | FastAPI/Flutter Web/Git/RLS/backup gaps and exact wording |
| 9 | [DATA_DICTIONARY.md](DATA_DICTIONARY.md) | All 28 tables / 310 columns |
| 10 | [SPRINT_BACKLOG.md](SPRINT_BACKLOG.md) | Methodology, iterations, user stories, acceptance criteria |
| 11 | [CHEAT_SHEET.md](CHEAT_SHEET.md) | One-page numbers, sentences, commands, demo order, fallbacks |
| 12 | [09_TEST_CASES.md](09_TEST_CASES.md) | Formal functional, API, integration, browser, acceptance and security test matrix |
| 13 | [methodology-matrix/FareFair_MethodologyMatrix_Updated.pdf](methodology-matrix/FareFair_MethodologyMatrix_Updated.pdf) | Updated IT 110 methodology matrix (PDF; editable DOCX/HTML alongside) |

## Diagrams

All `.mmd` sources and rendered `.png` files are in [`diagrams/`](diagrams/). Open the PNGs directly; edit the `.mmd` and re-render with:

```bash
npx --yes @mermaid-js/mermaid-cli -i diagrams/erd-core.mmd -o diagrams/erd-core.png --size 2200 -b white
```

Key images:

- [`erd-core.png`](diagrams/erd-core.png) — fare + trip ERD
- [`erd-governance.png`](diagrams/erd-governance.png) — auth, audit, seeds, uploads, ML
- [`architecture.png`](diagrams/architecture.png)
- [`dfd-level1.png`](diagrams/dfd-level1.png)
- [`use-cases.png`](diagrams/use-cases.png)
- [`flow-seed-pipeline.png`](diagrams/flow-seed-pipeline.png)
- [`flow-rollback.png`](diagrams/flow-rollback.png)
- [`methodology-gantt.png`](diagrams/methodology-gantt.png)

## SQL and backup

- [`sql/defense_demo.sql`](sql/defense_demo.sql) — joins, CTE, views, functions, COMMIT/ROLLBACK, privileges, EXPLAIN
- [`sql/procedure_trigger_demo.sql`](sql/procedure_trigger_demo.sql) — optional procedure + trigger proof
- [`sql/backup_restore.ps1`](sql/backup_restore.ps1) and [`sql/backup_restore.sh`](sql/backup_restore.sh) — restore drill into a scratch database
- [`EXPLAIN_PLANS.txt`](EXPLAIN_PLANS.txt) — captured plans

## Screens and assets

- `docs/paper/figures/fig1–fig5` — trip recording, origin/destination, fare assessment, analysis, AI explanation.
- `test/admin/goldens/*.png` — admin login, overview, fares, ordinances, trips, audit, settings at wide/narrow sizes.
- [`assets/demo-ordinance-4rows.docx`](assets/demo-ordinance-4rows.docx) — small live AI upload demo; **do not apply** to the live matrix.

## The one story to tell

> **The document is the authority. The app is the evidence. The seed is the release.**

1. The LGU uploads the ordinance.
2. The AI reads the document; the admin reviews every row.
3. Apply replaces the matrix; compile/publish creates a hashed seed.
4. The app health-pings the seed version, syncs, and reloads the LGU routes/Laws in about a second.
5. The commuter sees the printed fare and records evidence; the analysis explains overcharge without inventing a price.
6. Rollback publishes the older ordinance as a **new** version, so the app cannot ignore it.

## Print / bring

- This README + the crosswalk (2–3 pages).
- IT108 pack + ERD (A3 if possible) + data dictionary appendix.
- IT110 pack.
- IT120 pack + slide deck.
- Test evidence page.
- SQL/backup scripts (open on the laptop).
- One-page demo runbook.
