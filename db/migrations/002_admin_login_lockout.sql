-- ===========================================================================
-- Admin sign-in lockout
-- ---------------------------------------------------------------------------
-- The login route already counted failures in memory. That resets on every
-- deploy and is not shared by multiple API instances, so a brute-force attempt
-- could outlive a restart. These columns make the lockout durable and give the
-- console a countdown it can show on the sign-in screen.
-- ===========================================================================

ALTER TABLE farefair.admin_users
  ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
