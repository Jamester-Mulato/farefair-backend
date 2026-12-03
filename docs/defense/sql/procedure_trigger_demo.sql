-- ===========================================================================
-- Optional IT 108 procedure / trigger demonstration
-- Run this in a TEST database, not against the live service database.
-- The production API uses SQL functions and service-layer transactions; this
-- file exists so the panel can see a callable PostgreSQL PROCEDURE as well.
-- ===========================================================================

SET search_path TO farefair, public;

CREATE OR REPLACE PROCEDURE pr_demo_set_trip_status(
  p_trip_id UUID,
  p_status  trip_status,
  p_reason  TEXT
)
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE trips
     SET status = p_status,
         flag_reason = p_reason
   WHERE id = p_trip_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trip % not found', p_trip_id USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO audit_events
    (actor_name, role, action, entity_type, entity_id, detail, reason)
  VALUES
    ('Demo panel', 'admin', 'trip.status', 'trip', p_trip_id::text,
     jsonb_build_object('status', p_status::text), p_reason);
END;
$$;

-- Call inside an explicit transaction. Replace the UUID with a real one.
-- BEGIN;
-- CALL pr_demo_set_trip_status(
--   '00000000-0000-0000-0000-000000000000'::uuid,
--   'flagged',
--   'IT 108 procedure demonstration'
-- );
-- ROLLBACK;

-- The existing trigger family is already in 001_schema.sql:
--   * audit_events_no_update  -> rejects UPDATE/DELETE on the audit trail
--   * cities_touch, city_provenance_touch, vehicle_types_touch,
--     ordinances_touch, admin_users_touch -> maintain updated_at
--
-- Prove the immutability trigger in a test database:
-- UPDATE audit_events SET reason = 'tampered'
--  WHERE id = (SELECT id FROM audit_events ORDER BY occurred_at DESC LIMIT 1);
-- Expected: ERROR: audit_events is append-only
