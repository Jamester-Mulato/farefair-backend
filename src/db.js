import { readdir, readFile } from 'node:fs/promises';

/**
 * Create a small database adapter that speaks the same interface for both:
 *   - pg       : a real PostgreSQL server (production path)
 *   - pglite   : embedded PostgreSQL compiled to WASM (zero-setup dev/tests)
 *
 * The adapter exposes:
 *   query(text, params) -> { rows, rowCount }
 *   exec(sql)           -> run one or more statements
 *   transaction(fn)     -> fn({ query, exec }) inside BEGIN/COMMIT
 *   close()
 */
/**
 * Managed Postgres front ends break two things this adapter needs.
 *
 *   - Neon's `-pooler` host (PgBouncer in transaction mode) rejects the
 *     `options` startup parameter, and that parameter is how the adapter
 *     selects the `farefair` schema. The direct endpoint is the same database
 *     without the pooler, so rewrite the host instead of failing the deploy.
 *   - `channel_binding=require` is not implemented by node-postgres, so drop it
 *     rather than let it ride along in the connection string.
 *
 * Both rewrites are logged so the value in the environment can be corrected.
 */
function normalizePgUrl(raw) {
  if (!raw) return { connectionString: raw, notes: [] };
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { connectionString: raw, notes: [] };
  }

  const notes = [];
  if (/-pooler\./.test(url.hostname)) {
    url.hostname = url.hostname.replace('-pooler.', '.');
    notes.push(
      'DATABASE_URL pointed at a connection pooler; using the direct endpoint instead.',
    );
  }
  if (url.searchParams.has('channel_binding')) {
    url.searchParams.delete('channel_binding');
    notes.push('Removed channel_binding from DATABASE_URL (unsupported by node-postgres).');
  }

  return {
    connectionString: notes.length ? url.toString() : raw,
    notes,
  };
}

export async function createDatabase(options = {}) {
  const driver =
    options.driver ??
    process.env.DB_DRIVER ??
    (process.env.DATABASE_URL ? 'pg' : 'pglite');

  if (driver === 'pg') {
    const { default: pg } = await import('pg');
    const { connectionString, notes } = normalizePgUrl(
      options.databaseUrl ?? process.env.DATABASE_URL,
    );
    for (const note of notes) console.warn(`[farefair-api] ${note}`);

    const pool = new pg.Pool({
      connectionString,
      max: options.max ?? 10,
      options: '-c search_path=farefair,public',
      ssl:
        process.env.PGSSL === 'true'
          ? { rejectUnauthorized: false }
          : undefined,
    });

    const query = async (text, params) => {
      const result = await pool.query(text, params);
      return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
    };

    return {
      driver: 'pg',
      query,
      async exec(sql) {
        await pool.query(sql);
      },
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx = {
            query: async (text, params) => {
              const result = await client.query(text, params);
              return {
                rows: result.rows,
                rowCount: result.rowCount ?? result.rows.length,
              };
            },
            exec: async (sql) => {
              await client.query(sql);
            },
          };
          const value = await fn(tx);
          await client.query('COMMIT');
          return value;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  if (driver !== 'pglite') {
    throw new Error(`Unknown DB_DRIVER "${driver}". Use "pg" or "pglite".`);
  }

  const { PGlite } = await import('@electric-sql/pglite');
  // `dataDir: null` explicitly requests an in-memory database (used by tests).
  // Otherwise persist to PGLITE_DATA_DIR, defaulting to backend/.pglite.
  const dataDir =
    options.dataDir !== undefined
      ? options.dataDir
      : process.env.PGLITE_DATA_DIR ?? '.pglite';
  const pglite = dataDir ? new PGlite(dataDir) : new PGlite();
  await pglite.waitReady;
  // Safe even before the schema exists; PostgreSQL simply ignores a missing
  // schema in search_path until it is created.
  await pglite.exec('SET search_path TO farefair, public');

  const query = async (text, params) => {
    const result = await pglite.query(text, params);
    return {
      rows: result.rows,
      rowCount: result.affectedRows ?? result.rows.length,
    };
  };

  return {
    driver: 'pglite',
    query,
    async exec(sql) {
      await pglite.exec(sql);
    },
    async transaction(fn) {
      await pglite.exec('BEGIN');
      try {
        const tx = {
          query,
          exec: async (sql) => {
            await pglite.exec(sql);
          },
        };
        const value = await fn(tx);
        await pglite.exec('COMMIT');
        return value;
      } catch (error) {
        await pglite.exec('ROLLBACK');
        throw error;
      }
    },
    async close() {
      await pglite.close();
    },
  };
}

export async function readSchemaSql() {
  return readFile(new URL('../db/001_schema.sql', import.meta.url), 'utf8');
}

const migrationsDir = new URL('../db/migrations/', import.meta.url);

/**
 * The migration files, in the order they must be applied.
 *
 * A missing directory simply means this build ships no migrations yet; that is
 * not an error, because the base schema is still applied on a fresh database.
 */
async function readMigrationFiles() {
  let entries;
  try {
    entries = await readdir(migrationsDir);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, url: new URL(name, migrationsDir) }));
}

/**
 * Applies every migration that has not run against this database yet.
 *
 * `001_schema.sql` is only applied when the schema is absent, so a database
 * that already exists never receives columns or tables added later. That is
 * how a deploy can start writing a column the database does not have: every
 * request fails at runtime while the schema check still reports "present".
 *
 * Migrations are recorded by filename, applied once, and each one runs in a
 * transaction with its bookkeeping row. They must be written idempotently as a
 * second line of defence: a database restored from a backup may already
 * contain the change without the bookkeeping row.
 */
export async function runMigrations(db, { log = () => {} } = {}) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS farefair.schema_migrations (
      filename   TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const files = await readMigrationFiles();
  const applied = [];

  for (const file of files) {
    const existing = await db.query(
      `SELECT 1 FROM farefair.schema_migrations WHERE filename = $1 LIMIT 1`,
      [file.name],
    );
    if (existing.rows.length) continue;

    const sql = await readFile(file.url, 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query(
        `INSERT INTO farefair.schema_migrations (filename) VALUES ($1)`,
        [file.name],
      );
    });

    applied.push(file.name);
    log(`applied migration ${file.name}`);
  }

  return applied;
}

/**
 * Drop and recreate the dedicated `farefair` schema, then apply the DDL.
 * Safe: it never touches the `public` schema or other databases.
 */
export async function applySchema(db, sql) {
  await db.exec('DROP SCHEMA IF EXISTS farefair CASCADE; CREATE SCHEMA farefair;');
  await db.exec(sql);
}

/**
 * True only when the dedicated schema actually exists.
 *
 * The old check asked "can I select from cities?", which treats a dropped
 * connection, a cold start or a permission error as "there is no schema".
 * The caller responds to that by dropping and recreating the schema, so on a
 * hosted database a single transient failure would wipe the fare matrix,
 * the seeds and the audit trail. Ask the catalogue instead.
 */
export async function schemaExists(db) {
  const result = await db.query(
    `SELECT 1 FROM information_schema.schemata
      WHERE schema_name = 'farefair'
      LIMIT 1`,
  );
  return result.rows.length > 0;
}
