# FareFair — one-page defense cheat sheet

## The one story
**The document is the authority. The app is the evidence. The seed is the release.**

## Numbers to know
| Number | Meaning |
| --- | --- |
| **28 / 310** | tables / columns in PostgreSQL |
| **7 / 6** | views / functions |
| **113** | backend tests passing |
| **194** | Flutter tests passing |
| **13** | seed-governance tests passing |
| **10/10** | database privilege checks |
| **68** | commuter CTFRB routes |
| **66** | 2009 ordinance routes (unique) |
| **122** | 2020 ordinance unique routes (paper prints 124 incl. duplicate Bugho) |
| **v18** | last verified live seed (2020, 122 routes) |
| **8 pages** | scanned 2020 PDF read by vision; 124 printed → 122 unique |

## Five sentences that answer most questions
1. “The printed row is the fare authority; the SQL function computes the band; the AI only reads the document.”
2. “The seed is a hashed, versioned release artifact; the app health-pings the version and reloads in about a second.”
3. “Rollback clones the older payload into a new version and restores the matrix, so the app cannot ignore it.”
4. “PostgreSQL is normalized for operations and keeps immutable JSONB snapshots for audit/release evidence.”
5. “The production API is Express 5 with the same REST/PostgreSQL contract; OpenAPI, Zod, transactions and 113 tests are the evidence.”

## Commands
```bash
# backend
cd backend
FAREFAIR_LLM_DISABLED=true npm test      # 113
npm run security:check                   # 10/10
npm start                                # :4000

# app
flutter test                             # 194
flutter analyze lib                      # 0 errors / 0 warnings
```

## Demo order (10 min)
1. Commuter matrix → search Luna (68 routes).
2. Live trip → GPS → analysis.
3. Offline map badge.
4. LGU mode → Laws title/number → routes.
5. Admin login → audit → upload/AI review.
6. Apply → compile → publish → health version → app reload.
7. Rollback → new version → app changes.
8. Close with architecture + tests.

## If the panel asks the two hard questions
**FastAPI?** “Production is Express 5; the rubric’s REST/PostgreSQL deliverable is fully present — OpenAPI 3.1, Zod validation, async handlers, service-layer transactions, 113 tests. A FastAPI adapter can expose the same schema if the course requires the framework.”

**Flutter Web?** “The rider client is Flutter; the web surface is the responsive admin console. The offline map/GPS are native mobile capabilities; the web workflows are fully accessible at `/admin/`.”

## Do not say
- “The AI decides the fare.”
- “We used FastAPI” if you did not.
- “Every member has commits” unless the GitHub history shows it.
- “The offline render is verified” if you only saw the pack badge.

## Emergency fallbacks
- Render cold → open `/health`, wait 30–60 s, use screenshots.
- Phone offline → History/outbox + cached seed; use screenshots.
- AI down → deterministic parser/OCR fallback; show last review.
- Admin login fails → pre-authenticated tab/screenshots.
- Seed not reloading → check `/health` version; pull to refresh once.
