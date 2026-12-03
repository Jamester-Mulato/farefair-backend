-- ===========================================================================
-- FareFair IT 108 database defense script
-- Run against a restored copy or the local PGlite/PostgreSQL database.
-- Every section is independent; the transaction section is deliberately
-- balanced with ROLLBACK so it never leaves demo data behind.
-- ===========================================================================

SET search_path TO farefair, public;

-- ---------------------------------------------------------------------------
-- 1. Schema inventory: prove the implemented objects exist
-- ---------------------------------------------------------------------------
SELECT table_name, table_type
FROM information_schema.tables
WHERE table_schema = 'farefair'
ORDER BY table_name;

SELECT routine_name, routine_type
FROM information_schema.routines
WHERE routine_schema = 'farefair'
ORDER BY routine_name;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'farefair'
ORDER BY tablename, indexname;

-- ---------------------------------------------------------------------------
-- 2. Active matrix: city -> matrix -> vehicle entry -> printed routes
--    This is a three-table join with a filtered aggregate.
-- ---------------------------------------------------------------------------
SELECT c.display_name AS city,
       mv.version AS matrix_version,
       mv.effective_from,
       vt.name AS vehicle,
       e.base_fare,
       e.per_km_rate,
       e.min_fare,
       COUNT(r.row_number) AS printed_routes
FROM cities c
JOIN fare_matrix_versions mv
  ON mv.city_id = c.id AND mv.status = 'active'
JOIN fare_matrix_entries e
  ON e.matrix_version_id = mv.id AND e.active
JOIN vehicle_types vt
  ON vt.id = e.vehicle_type_id
LEFT JOIN fare_matrix_routes r
  ON r.matrix_version_id = mv.id
 AND r.vehicle_type_id = e.vehicle_type_id
WHERE c.id = 'cabadbaran'
GROUP BY c.display_name, mv.version, mv.effective_from,
         vt.name, e.base_fare, e.per_km_rate, e.min_fare
ORDER BY vt.name;

-- ---------------------------------------------------------------------------
-- 3. Subquery + CTE: top destinations by number of printed rows
-- ---------------------------------------------------------------------------
WITH active_routes AS (
  SELECT r.*
  FROM fare_matrix_routes r
  JOIN fare_matrix_versions mv ON mv.id = r.matrix_version_id
  WHERE mv.city_id = 'cabadbaran'
    AND mv.status = 'active'
    AND r.vehicle_type_id = 'tricycle'
)
SELECT to_label,
       COUNT(*) AS row_count,
       MIN(regular_fare) AS lowest,
       MAX(regular_fare) AS highest
FROM active_routes
GROUP BY to_label
ORDER BY row_count DESC, to_label
LIMIT 15;

-- ---------------------------------------------------------------------------
-- 4. Published view: the mobile app's read model
-- ---------------------------------------------------------------------------
SELECT city_name, vehicle_name, row_number, from_label, to_label,
       regular_fare, discounted_fare, remark
FROM v_official_fare_routes
WHERE city_id = 'cabadbaran'
  AND vehicle_type_id = 'tricycle'
ORDER BY row_number
LIMIT 12;

-- ---------------------------------------------------------------------------
-- 5. SQL function: the same arithmetic used by the API and the app
-- ---------------------------------------------------------------------------
SELECT *
FROM fn_calculate_fare(
  'cabadbaran',          -- city
  'tricycle',            -- vehicle
  4.20,                  -- distance in km
  1,                     -- passengers
  FALSE,                 -- pakyaw
  'student'::discount_code
);

-- The route resolver handles aliases, "or" labels and vice-versa rows.
SELECT *
FROM fn_lookup_fare_route(
  'cabadbaran',
  'tricycle',
  'Poblacion',
  'Luna'
);

-- ---------------------------------------------------------------------------
-- 6. Transaction management: COMMIT and ROLLBACK
-- ---------------------------------------------------------------------------
-- Successful transaction: update a city timestamp inside an explicit block.
BEGIN;
UPDATE cities
   SET display_name = display_name
 WHERE id = 'cabadbaran';
SELECT id, display_name, updated_at
FROM cities
WHERE id = 'cabadbaran';
COMMIT;

-- Failed/aborted transaction: change a name, prove the change is visible
-- inside the transaction, then roll it back and prove the original is back.
BEGIN;
UPDATE cities
   SET display_name = 'Cabadbaran [TRANSACTION TEST]'
 WHERE id = 'cabadbaran';
SELECT id, display_name
FROM cities
WHERE id = 'cabadbaran';
ROLLBACK;

SELECT id, display_name
FROM cities
WHERE id = 'cabadbaran';

-- ---------------------------------------------------------------------------
-- 7. Constraints and integrity: demonstrate a rejected row
-- ---------------------------------------------------------------------------
-- This statement must fail with a CHECK violation; run it separately so the
-- rest of the script does not abort.
--
-- INSERT INTO fare_matrix_routes
--   (matrix_version_id, vehicle_type_id, row_number, from_label, to_label,
--    regular_fare, discounted_fare)
-- VALUES
--   ((SELECT id FROM fare_matrix_versions WHERE city_id='cabadbaran' AND status='active'),
--    'tricycle', 9999, 'Poblacion', 'Invalid row', 10, 99);

-- ---------------------------------------------------------------------------
-- 8. Security: roles, privileges and the append-only audit trail
-- ---------------------------------------------------------------------------
SELECT rolname
FROM pg_roles
WHERE rolname IN ('farefair_app', 'farefair_readonly');

SELECT has_table_privilege('farefair_app', 'farefair.trips', 'SELECT') AS app_can_read_trips,
       has_table_privilege('farefair_app', 'farefair.trips', 'DELETE') AS app_can_delete_trips,
       has_table_privilege('farefair_app', 'farefair.audit_events', 'UPDATE') AS app_can_rewrite_audit,
       has_table_privilege('farefair_readonly', 'farefair.admin_users', 'SELECT') AS readonly_can_read_credentials;

-- The audit trigger must reject an update. Run separately and expect
-- SQLSTATE 42501 or the custom exception text 'audit_events is append-only'.
--
-- UPDATE audit_events
--    SET reason = 'tampered'
--  WHERE id = (SELECT id FROM audit_events ORDER BY occurred_at DESC LIMIT 1);

-- ---------------------------------------------------------------------------
-- 9. Query performance: indexes and plan evidence
-- ---------------------------------------------------------------------------
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM trips
WHERE city_id = 'cabadbaran'
  AND recorded_at >= now() - INTERVAL '30 days'
ORDER BY recorded_at DESC
LIMIT 50;

EXPLAIN (ANALYZE, BUFFERS)
SELECT row_number, from_label, to_label, regular_fare
FROM fare_matrix_routes
WHERE matrix_version_id = (
        SELECT id FROM fare_matrix_versions
        WHERE city_id = 'cabadbaran' AND status = 'active'
      )
  AND vehicle_type_id = 'tricycle'
ORDER BY row_number;

-- ---------------------------------------------------------------------------
-- 10. Backup / restore evidence (run in a shell, not inside psql)
-- ---------------------------------------------------------------------------
-- pg_dump "$DATABASE_URL" --format=custom --file=farefair_$(date +%F).dump
-- createdb farefair_restore_test
-- pg_restore --clean --if-exists --no-owner --no-privileges \
--   --dbname=farefair_restore_test farefair_$(date +%F).dump
-- psql farefair_restore_test -c "SELECT COUNT(*) FROM farefair.trips;"
