# FareFair — live demo script and runbook

**Audience:** IT 108 / IT 110 / IT 120 panel
**Total:** 10–12 minutes + Q&A
**Production:** `https://farefair-api.onrender.com`
**Admin:** `/admin/` · **Swagger:** `/docs` · **Health:** `/health`

---

## 0. Before the room (15 minutes)

| Check | Command / action | Expected |
| --- | --- | --- |
| API awake | open `/health` | `status: ok`, `database: pg` |
| Seed version | open `/health?cityId=cabadbaran&vehicleId=tricycle` | `seedVersion` = current (e.g. 18) |
| Current seed | `/v1/sync` with `seedVersion: 0` | payload audience `lgu`, routes 66/122 |
| Admin login | `/admin/` | sign-in screen, no credentials on slide |
| Phone online | Wi-Fi/data on | GPS + sync |
| Offline map | open Fare Map | “Agusan del Norte offline map ready” |
| Screenshots | open `docs/paper/figures/` and `test/admin/goldens/` | fallback ready |
| Tabs | app, admin, `/docs`, `/health` | warm |
| DB backup | `docs/defense/sql/backup_restore.ps1` | known path |
| Timer | phone | 10:00 |

**Do not** reset the production database before the demo. If you need a clean demo, use a local PGlite instance or restore a backup into a scratch DB.

---

## 1. Commuter matrix (1:00)

**Who:** Sam

1. Open the app → **Fare Map**.
2. Tap **Ordinances** (bottom) → **Cabadbaran**.
3. Say: “The commuter side is always the bundled CTFRB 24 Sep 2026 matrix — 68 printed routes. It never inherits the LGU ordinance.”
4. Search `Luna`; show the row and the 20% discounted amount.
5. Tap **Laws** only if in LGU mode; in commuter mode the legal-instrument card is hidden by design.

**Proof:** 68 routes, search, printed fare + discount.

---

## 2. Live trip and GPS (1:00)

**Who:** Sam

1. Tap **Fare Map** → start a live trip (or use the recording CTA).
2. Show the GPS status, puck, breadcrumbs, distance/duration.
3. Set passengers/discount if the flow allows; show the quote.
4. Save the trip; show it in **History**.

**Proof:** device GPS, local persistence, live map.

---

## 3. Analysis and AI explanation (1:15)

**Who:** Sam

1. Open the saved trip → **Analysis**.
2. Show the verdict, the printed evidence rows, the paid vs quoted amount, confidence.
3. Say: “The rules compute the verdict; the AI only explains the evidence. It cannot introduce an amount that is not in the packet.”
4. If the API is slow, show the fallback screenshot `docs/paper/figures/fig4-trip-analysis.png`.

**Proof:** assessment session, evidence rows, validated narrative.

---

## 4. Offline map (0:45)

**Who:** Sam

1. Open **Fare Map**; point to “Agusan del Norte offline map ready”.
2. Turn off Wi-Fi + mobile data (or use airplane mode).
3. Pan/zoom the map; show streets/barangays still drawing from TileStore.
4. Turn data back on.

**Fallback:** if the phone is not available, show the “offline map ready” screenshot and the `OfflineMapService` code.

**Proof:** Mapbox TileStore, READ_AND_UPDATE, province bounds.

---

## 5. LGU mode + Laws tab (1:00)

**Who:** Aira

1. App bar → city/user picker → **LGU personnel**.
2. **Ordinances → Laws**.
3. Show the published ordinance title and number from the seed.
4. **Cabadbaran** tab → route count (66 for 2009, 122 for 2020).
5. Say: “The title is not hard-coded. It comes from the published document through the seed.”

**Proof:** `FareInstrumentCatalog.applySeed`, `_applySeedInstrument`, seed payload.

---

## 6. Admin: login, trips, audit (1:00)

**Who:** Aira

1. `/admin/` → sign in (credentials from the team environment; never on the slide).
2. Show the previous-login toast / Recent sign-ins.
3. **Trips** → filter, open a trip, show the evidence, delete a test trip if safe (audited).
4. **Audit** → show the fare edit/upload/publish/rollback entries.

**Proof:** auth, RBAC, audit, CRUD.

---

## 7. Admin: upload → AI review → apply (2:00)

**Who:** Aira

### Recommended live path (small file)

1. **Fare Seeds** → choose a **small 4-row demo DOCX** (`docs/defense/assets/demo-ordinance-4rows.docx`).
2. Upload; show the AI reading card: page/elapsed/next check.
3. When it finishes, show `documentType: fare_matrix`, `sourceType: typed`, rows.
4. **Do not apply this demo file**; it is only to show classification/reading.

### Full pipeline path (pre-staged)

1. Before the demo, upload the full typed 2020 ordinance (`Cabadbaran_Special_City_Ordinance_2020-012_Typed.docx`) and leave it in `ocr` review status.
2. In the demo, open the latest upload: **124 rows**, title **Special City Ordinance No. 2020-012**.
3. Edit one amount if desired; click **Apply reviewed rows**.
4. Show validation: `updated`, `inserted`, `validation.ok`.
5. Click **Compile** → new seed version → **Publish**.
6. Open `/health?cityId=cabadbaran&vehicleId=tricycle`; show the new `seedVersion`.
7. Show the app/LGU screen reload: new title/routes. If it does not reload within ~2 s, pull to refresh once; the health nudge normally handles it.

**Proof:** AI classification, review gate, apply transaction, seed compile/publish, health version, app reload.

---

## 8. Rollback (1:00)

**Who:** Jamester

1. In **Fare Seeds → Publish**, find a superseded seed (e.g. the 2009 audit or the previous 2020).
2. Write a reason; click **Roll back**.
3. Show the message: “Rolled back to seed vX and published it as live seed vY.”
4. Show `/health` → `seedVersion = vY`.
5. Show the app/LGU Laws card: the older title/number/routes.
6. Say: “Rollback is not a status flip. It clones the old payload into a new version, restores the matrix, and reaches the app through the version gate.”

**Proof:** `rollbackSeed`, new version, matrix restore, app update.

---

## 9. Close (0:45)

**Who:** Jamester

1. Architecture slide: app → API → PostgreSQL → seed.
2. Test evidence: 113 backend, 194 Flutter, 13 seed, 10/10 security.
3. Deployment: Render + Neon + `/docs` + `/health`.
4. Closing line: **“The document is the authority, the app is the evidence, and the seed is the release.”**

---

## 10. If something breaks

| Failure | Say this | Do this |
| --- | --- | --- |
| Render cold | “The free instance is waking; the app keeps local trips and retries.” | Open `/health`; wait 30–60 s; use screenshots |
| Phone offline | “The app is offline-first; trips queue locally.” | Show History/outbox; use screenshots |
| GPS no fix | “The map falls back to the city center; the trip can still be entered.” | Use the manual fare flow |
| AI provider down | “The document reader is optional; the deterministic parser is the fallback.” | Show the last upload/review; explain fallback |
| Admin login fails | Do not debug in front of the panel. | Use a pre-authenticated tab or screenshots |
| Seed does not reload | “The app checks every 500 ms; the next tick will pick it up.” | Pull to refresh; show `/health` version |
| Offline map not ready | “The pack is downloading; the online map is available meanwhile.” | Show badge/progress; use online map |

---

## 11. IT 108 database demo (separate, 8 minutes)

Use `docs/defense/sql/defense_demo.sql`:

1. Schema inventory.
2. Active matrix join.
3. CTE top destinations.
4. `v_official_fare_routes`.
5. `fn_calculate_fare` + `fn_lookup_fare_route`.
6. `BEGIN/COMMIT` and `BEGIN/ROLLBACK`.
7. `has_table_privilege` + audit update denial.
8. `EXPLAIN (ANALYZE, BUFFERS)`.
9. Backup/restore script; verify counts.

---

## 12. After the demo

- If you applied a demo ordinance, roll back to the intended live seed.
- Turn the phone network back on; confirm `/health` and seed version.
- Remove any test trip you created (admin delete, audited).
- Keep the backup/screenshots for the next panel.
