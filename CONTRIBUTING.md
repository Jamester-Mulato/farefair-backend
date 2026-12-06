# Contributing to FareFair

This repository is the API, database, seed pipeline, AI ordinance reader, and
admin console. The Flutter client lives in the companion
[`farefair-app`](https://github.com/Jamester-Mulato/farefair-app) repository.

## Branch / PR workflow

1. Create a branch from `main`:

   ```bash
   git checkout -b feature/short-description
   ```

2. Keep one purpose per branch; add tests with the code.
3. Run before opening a PR:

   ```bash
   npm test
   npm run security:check
   ```

4. Open a pull request using the template.
5. Squash or merge through the PR; never force-push `main`.

## Definition of done

- Tests pass; no analyzer errors or warnings.
- No secret, token, password, or `.env` is committed.
- Writes use a transaction and write an audit event where applicable.
- README/docs updated if behavior changes.
- The PR states the verification path.

## Database changes

- Add a new file in `db/migrations/`; never edit an applied migration.
- Keep migrations additive and idempotent.
- Update `db/001_schema.sql` for fresh installs.
- Include the SQL evidence and a rollback/restore note.

## Documentation

- API and security references live in `docs/`.
- The product case study, architecture diagrams, data dictionary, and test
  evidence live in the app repository under
  [`docs/`](https://github.com/Jamester-Mulato/farefair-app/tree/main/docs).
- Keep screenshots in `docs/screenshots/`.
