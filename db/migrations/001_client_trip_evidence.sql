-- ===========================================================================
-- Client trip evidence columns
-- ---------------------------------------------------------------------------
-- The sync endpoint writes the receipt's quoted fare, every printed basis row,
-- the basis text, the instrument that priced the ride and whether the amount
-- was composed from several rows.
--
-- `001_schema.sql` contains the same statements so a fresh database is born
-- current, but an existing database never re-runs that file: the API only
-- applies it when the schema is absent. This migration is what upgrades a
-- database that was created before those columns existed.
--
-- Idempotent: safe to run more than once.
-- ===========================================================================

ALTER TABLE farefair.trips
  ADD COLUMN IF NOT EXISTS quoted_fare NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS fare_rows INTEGER[],
  ADD COLUMN IF NOT EXISTS fare_basis TEXT,
  ADD COLUMN IF NOT EXISTS instrument_id TEXT,
  ADD COLUMN IF NOT EXISTS is_composed BOOLEAN NOT NULL DEFAULT FALSE;
