#!/usr/bin/env bash
# FareFair PostgreSQL backup + restore drill
# Requires pg_dump, pg_restore, createdb and psql on PATH.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to the source database}"
RESTORE_DB="${PG_RESTORE_DB:-farefair_restore_test}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="farefair-${STAMP}.dump"

echo "1/4  Dumping ${DATABASE_URL} to ${BACKUP}"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges --file "$BACKUP"

echo "2/4  Creating scratch database ${RESTORE_DB}"
dropdb --if-exists "$RESTORE_DB" || true
createdb "$RESTORE_DB"

echo "3/4  Restoring into ${RESTORE_DB}"
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname "$RESTORE_DB" "$BACKUP"

echo "4/4  Verifying row counts"
psql "$RESTORE_DB" -v ON_ERROR_STOP=1 <<'SQL'
SELECT 'cities' AS object, COUNT(*) FROM farefair.cities
UNION ALL SELECT 'trips', COUNT(*) FROM farefair.trips
UNION ALL SELECT 'fare_matrix_routes', COUNT(*) FROM farefair.fare_matrix_routes
UNION ALL SELECT 'seed_artifacts', COUNT(*) FROM farefair.seed_artifacts
UNION ALL SELECT 'audit_events', COUNT(*) FROM farefair.audit_events;
SQL

echo "Backup verified: ${BACKUP}"
echo "Drop the scratch database when done: dropdb ${RESTORE_DB}"
