# Contributing to FareFair

This repository is the backend, database and admin console for FareFair. The Flutter client lives in the project root.

## Branch / PR workflow

1. Create a branch from `main`:
   ```bash
   git checkout -b feature/short-description
   ```
2. Keep one purpose per branch; add tests with the code.
3. Run before opening a PR:
   ```bash
   cd backend
   FAREFAIR_LLM_DISABLED=true npm test
   npm run security:check
   ```
   For the app:
   ```bash
   flutter test
   flutter analyze lib
   ```
4. Open a pull request using the template. Another member reviews the diff.
5. Squash or merge through the PR; never force-push `main`.

## Definition of done

- Tests pass; no analyzer errors/warnings.
- No secret, token, password or `.env` is committed.
- Writes use a transaction and write an audit event where applicable.
- README/docs updated if behavior changes.
- The PR states the demo/verification path.

## Database changes

- Add a new file in `db/migrations/`; never edit an applied migration.
- Keep migrations additive and idempotent.
- Update `db/001_schema.sql` for fresh installs.
- Include the SQL evidence and a rollback/restore note.

## Documentation

- Defense artifacts live in `docs/defense/`.
- Use `docs/defense/01_RUBRIC_CROSSWALK.md` as the index.
- Keep screenshots in `docs/defense/assets/` or `docs/paper/figures/`.
