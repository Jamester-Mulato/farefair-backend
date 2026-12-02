import express from 'express';
import { z } from 'zod';

import { ApiError, asyncHandler } from '../lib/errors.js';
import {
  issueToken,
  hashToken,
  publicUser,
  recordAudit,
  requireAuth,
  requireRole,
  verifyDummy,
  verifyPassword,
  SESSION_TTL_HOURS,
} from '../lib/auth.js';
import { parseBody } from '../lib/validate.js';

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const LOCKOUT_MINUTES = 15;
// A single address may probe many usernames; the per-account lockout alone
// would not slow that down.
const MAX_IP_ATTEMPTS = 20;

export function authRoutes(db) {
  const router = express.Router();
  const attempts = new Map();
  const ipAttempts = new Map();

  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const input = parseBody(
        z.object({
          login: z.string().min(1).max(200),
          password: z.string().min(1).max(200),
        }),
        req,
      );

      const key = input.login.trim().toLowerCase();
      const now = Date.now();
      const ip = req.ip || req.socket?.remoteAddress || 'unknown';
      const ipState = ipAttempts.get(ip);
      if (ipState && ipState.until > now) {
        const seconds = Math.ceil((ipState.until - now) / 1000);
        throw new ApiError(
          429,
          'TOO_MANY_ATTEMPTS',
          `Too many failed sign-in attempts from this address. Try again in ${seconds}s.`,
        );
      }
      const state = attempts.get(key);
      if (state && state.until > now) {
        const seconds = Math.ceil((state.until - now) / 1000);
        throw new ApiError(
          429,
          'TOO_MANY_ATTEMPTS',
          `Too many failed sign-in attempts. Try again in ${seconds}s.`,
        );
      }

      const found = await db.query(
        `SELECT *
         FROM admin_users
         WHERE is_active
           AND (
             lower(email) = lower($1)
             OR lower(split_part(email, '@', 1)) = lower($1)
           )
         LIMIT 1`,
        [input.login.trim()],
      );
      const user = found.rows[0] ?? null;

      // The database lockout survives a restart and is shared by every API
      // instance; the in-memory map above only covers unknown usernames.
      if (user?.locked_until) {
        const until = new Date(user.locked_until).getTime();
        if (Number.isFinite(until) && until > now) {
          const seconds = Math.ceil((until - now) / 1000);
          throw new ApiError(
            429,
            'ACCOUNT_LOCKED',
            `This account is locked after repeated failed sign-ins. Try again in ${seconds}s.`,
          );
        }
      }

      const valid = user
        ? verifyPassword(input.password, user.password_hash)
        : (verifyDummy(input.password), false);

      if (!valid) {
        const previous = attempts.get(key);
        const expired =
          previous && previous.until > 0 && previous.until <= now;
        const current =
          expired || !previous ? { count: 0, until: 0 } : previous;
        current.count += 1;
        if (current.count >= MAX_ATTEMPTS) {
          current.count = 0;
          current.until = now + LOCKOUT_MS;
        }
        attempts.set(key, current);

        const previousIp = ipAttempts.get(ip);
        const ipExpired =
          previousIp && previousIp.until > 0 && previousIp.until <= now;
        const currentIp =
          ipExpired || !previousIp ? { count: 0, until: 0 } : previousIp;
        currentIp.count += 1;
        if (currentIp.count >= MAX_IP_ATTEMPTS) {
          currentIp.count = 0;
          currentIp.until = now + LOCKOUT_MS;
        }
        ipAttempts.set(ip, currentIp);

        if (user) {
          const failures = Number(user.failed_login_count || 0) + 1;
          const lock = failures >= MAX_ATTEMPTS;
          await db.query(
            `UPDATE admin_users
                SET failed_login_count = $2,
                    locked_until = CASE
                      WHEN $3 THEN now() + make_interval(mins => $4)
                      ELSE locked_until
                    END
              WHERE id = $1`,
            [user.id, lock ? 0 : failures, lock, LOCKOUT_MINUTES],
          );
        }

        await recordAudit(db, {
          actorId: user?.id ?? null,
          actorName: input.login,
          role: 'guest',
          action: 'auth.failed',
          entityType: user ? 'admin_user' : '',
          entityId: user?.id ?? null,
          detail: { summary: `Failed sign-in attempt for "${input.login}"` },
        });
        throw new ApiError(
          401,
          'INVALID_CREDENTIALS',
          'Incorrect email/username or password.',
        );
      }

      attempts.delete(key);
      ipAttempts.delete(ip);

      const token = issueToken();
      const session = await db.query(
        `INSERT INTO admin_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, now() + make_interval(hours => $3))
         RETURNING id, expires_at`,
        [user.id, hashToken(token), SESSION_TTL_HOURS],
      );

      await db.query(
        `UPDATE admin_users
            SET last_login_at = now(),
                failed_login_count = 0,
                locked_until = NULL
          WHERE id = $1`,
        [user.id],
      );

      await recordAudit(db, {
        actorId: user.id,
        actorName: user.display_name,
        role: user.role,
        action: 'auth.login',
        entityType: 'admin_user',
        entityId: user.id,
        detail: { summary: 'Signed in to the admin console' },
      });

      const recent = await db.query(
        `SELECT action, occurred_at, detail
           FROM audit_events
          WHERE actor_id = $1
            AND action IN ('auth.login', 'auth.failed', 'auth.locked', 'auth.logout')
          ORDER BY occurred_at DESC
          LIMIT 10`,
        [user.id],
      );

      res.json({
        token,
        tokenType: 'Bearer',
        expiresAt: session.rows[0].expires_at,
        user: publicUser(user),
        // Shown once on the dashboard: a successful sign-in is itself a
        // security event, and the account should see the recent trail.
        security: {
          previousLoginAt: user.last_login_at,
          loginAt: new Date().toISOString(),
          ip: req.ip || '',
          recent: recent.rows.map((row) => ({
            action: row.action,
            at: row.occurred_at,
            summary: row.detail?.summary ?? '',
          })),
        },
      });
    }),
  );

  router.get(
    '/auth/me',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      res.json({ user: req.admin });
    }),
  );

  router.get(
    '/auth/security',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const recent = await db.query(
        `SELECT action, occurred_at, detail
           FROM audit_events
          WHERE actor_id = $1
            AND action IN ('auth.login', 'auth.failed', 'auth.locked', 'auth.logout')
          ORDER BY occurred_at DESC
          LIMIT 20`,
        [req.admin.id],
      );
      res.json({
        events: recent.rows.map((row) => ({
          action: row.action,
          at: row.occurred_at,
          summary: row.detail?.summary ?? '',
        })),
      });
    }),
  );

  router.post(
    '/auth/logout',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      await db.query(
        `UPDATE admin_sessions SET revoked_at = now() WHERE id = $1`,
        [req.sessionId],
      );
      await recordAudit(db, {
        actorId: req.admin.id,
        actorName: req.admin.displayName,
        role: req.admin.role,
        action: 'auth.logout',
        entityType: 'admin_user',
        entityId: req.admin.id,
        detail: { summary: 'Signed out of the admin console' },
      });
      res.json({ ok: true });
    }),
  );

  router.get(
    '/auth/accounts',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      requireRole(req.admin, ['admin']);
      const result = await db.query(
        `SELECT id, email, display_name, role, city_scope, is_active,
                created_at, last_login_at
         FROM admin_users
         ORDER BY created_at, email`,
      );
      res.json({
        data: result.rows.map(publicUser),
        count: result.rows.length,
      });
    }),
  );

  return router;
}
