import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  applySchema,
  createDatabase,
  readSchemaSql,
  runMigrations,
} from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(here, '..', '..', 'assets', 'data');
const openapiPath = path.resolve(here, '..', 'docs', 'openapi.json');

const evidenceColumns = [
  'quoted_fare',
  'fare_rows',
  'fare_basis',
  'instrument_id',
  'is_composed',
];

let db;
let server;
let base;

async function countEvidenceColumns() {
  const result = await db.query(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = 'farefair'
        AND table_name = 'trips'
        AND column_name IN (${evidenceColumns.map((_, i) => `$${i + 1}`).join(',')})`,
    evidenceColumns,
  );
  return result.rows.length;
}

before(
  async () => {
    db = await createDatabase({ driver: 'pglite', dataDir: null });
    await applySchema(db, await readSchemaSql());

    // Reproduce the production database: created before the evidence columns
    // were added to 001_schema.sql, so the schema check says "present" while
    // the sync INSERT names columns that do not exist.
    await db.exec(`
      ALTER TABLE farefair.trips
        DROP COLUMN IF EXISTS quoted_fare,
        DROP COLUMN IF EXISTS fare_rows,
        DROP COLUMN IF EXISTS fare_basis,
        DROP COLUMN IF EXISTS instrument_id,
        DROP COLUMN IF EXISTS is_composed
    `);
    assert.equal(await countEvidenceColumns(), 0);

    await seed(db, { assetsDir, now: new Date() });

    const app = await createApp(db, { openapiPath });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  },
  { timeout: 180_000 },
);

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (db) await db.close();
});

test('runMigrations adds columns missing from an existing database', async () => {
  const applied = await runMigrations(db);

  assert.deepEqual(applied, [
    '001_client_trip_evidence.sql',
    '002_admin_login_lockout.sql',
    '003_ordinance_status.sql',
  ]);
  assert.equal(await countEvidenceColumns(), evidenceColumns.length);

  const recorded = await db.query(
    `SELECT filename FROM farefair.schema_migrations ORDER BY filename`,
  );
  assert.deepEqual(
    recorded.rows.map((row) => row.filename),
    [
      '001_client_trip_evidence.sql',
      '002_admin_login_lockout.sql',
      '003_ordinance_status.sql',
    ],
  );
});

test('runMigrations is idempotent', async () => {
  const applied = await runMigrations(db);

  assert.deepEqual(applied, []);
  assert.equal(await countEvidenceColumns(), evidenceColumns.length);
});

test('a migrated database accepts the trip sync that used to fail', async () => {
  const response = await fetch(`${base}/v1/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      deviceId: 'dev-migration-test-000001',
      appVersion: '1.0.0',
      seedVersion: 0,
      cityId: 'cabadbaran',
      trips: [
        {
          clientTripId: 'trip-migration-test-1',
          origin: 'Poblacion 11, Cabadbaran City',
          destination: 'Poblacion 11, Cabadbaran City',
          distanceKm: 0,
          durationSeconds: 2,
          passengers: 1,
          isPakyaw: false,
          discounted: true,
          fareMin: 11,
          fareMax: 13,
          farePaid: null,
          fareRows: [1],
          fareBasis: 'CTFRB 24 Sep 2026',
          instrumentId: 'cabadbaran-board-matrix-2026-09-24',
          isComposed: false,
          recordedAt: '2026-12-02T14:13:00.000Z',
          points: [],
        },
      ],
    }),
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.accepted, 1);
  assert.deepEqual(body.acknowledged, ['trip-migration-test-1']);

  const stored = await db.query(
    `SELECT instrument_id, is_composed
       FROM farefair.trips
      WHERE client_trip_id = $1`,
    ['trip-migration-test-1'],
  );
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0].instrument_id, 'cabadbaran-board-matrix-2026-09-24');
  assert.equal(stored.rows[0].is_composed, false);
});
