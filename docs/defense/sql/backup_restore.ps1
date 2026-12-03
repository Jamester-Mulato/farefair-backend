# FareFair PostgreSQL backup + restore drill (PowerShell)
# Requires PostgreSQL client tools (pg_dump, pg_restore, createdb, psql) on PATH.
# Usage:
#   $env:DATABASE_URL="postgres://user:pass@host:5432/farefair"
#   $env:PG_RESTORE_DB="farefair_restore_test"
#   .\backup_restore.ps1

param(
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$RestoreDb = $env:PG_RESTORE_DB
)

if (-not $DatabaseUrl) { throw "Set DATABASE_URL or pass -DatabaseUrl." }
if (-not $RestoreDb) { $RestoreDb = "farefair_restore_test" }

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backup = "farefair-$stamp.dump"

Write-Host "1/4  Dumping $DatabaseUrl to $backup"
& pg_dump $DatabaseUrl --format=custom --no-owner --no-privileges --file $backup
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed." }

Write-Host "2/4  Creating scratch database $RestoreDb"
& dropdb --if-exists $RestoreDb 2>$null
& createdb $RestoreDb
if ($LASTEXITCODE -ne 0) { throw "createdb failed. Is the server reachable?" }

Write-Host "3/4  Restoring into $RestoreDb"
& pg_restore --clean --if-exists --no-owner --no-privileges --dbname $RestoreDb $backup
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed." }

Write-Host "4/4  Verifying row counts"
& psql $RestoreDb -v ON_ERROR_STOP=1 -c @"
SELECT 'cities' AS object, COUNT(*) FROM farefair.cities
UNION ALL SELECT 'trips', COUNT(*) FROM farefair.trips
UNION ALL SELECT 'fare_matrix_routes', COUNT(*) FROM farefair.fare_matrix_routes
UNION ALL SELECT 'seed_artifacts', COUNT(*) FROM farefair.seed_artifacts
UNION ALL SELECT 'audit_events', COUNT(*) FROM farefair.audit_events;
"@
if ($LASTEXITCODE -ne 0) { throw "Verification query failed." }

Write-Host "Backup verified: $backup"
Write-Host "Drop the scratch database when done: dropdb $RestoreDb"
