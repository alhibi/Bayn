import type { D1Database } from '@cloudflare/workers-types';
import { run } from './db';
import type { Env } from './env';
import { pruneOrphanMedia } from './storage';

const EVENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const INVITATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface MaintenanceResult {
  sessions: number;
  events: number;
  invitations: number;
  members: number;
  media: number;
}

export async function runMaintenance(env: Env, at = Date.now()): Promise<MaintenanceResult> {
  const sessions = (
    await run(env.DB, 'DELETE FROM sessions WHERE expires_at <= ?', at)
  ).changes;
  const events = (
    await run(env.DB, 'DELETE FROM room_events WHERE created_at < ?', at - EVENT_RETENTION_MS)
  ).changes;
  const invitations = (
    await run(
      env.DB,
      'DELETE FROM invitations WHERE accepted_at IS NULL AND expires_at < ?',
      at - INVITATION_RETENTION_MS,
    )
  ).changes;

  let members = 0;
  for (const table of [
    'member_state',
    'member_presence',
    'member_activity',
    'member_moods',
    'read_states',
  ]) {
    members += (
      await run(
        env.DB,
        `DELETE FROM ${table}
         WHERE NOT EXISTS (
           SELECT 1 FROM home_members m
           WHERE m.home_id = ${table}.home_id AND m.user_id = ${table}.user_id
         )`,
      )
    ).changes;
  }

  await run(env.DB, 'DELETE FROM auth_attempts WHERE reset_at < ?', at - 60 * 60 * 1000);
  const media = await pruneOrphanMedia(env, at);
  return { sessions, events, invitations, members, media };
}

/**
 * Sites does not expose a Cron Trigger in the managed deploy manifest, so the
 * Worker performs a cheap once-per-hour check on API traffic. A scheduled
 * handler is still exported for a future trigger.
 */
export async function maybeMaintain(
  db: D1Database,
  env: Env,
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<void> {
  const stamp = Date.now();
  const result = await run(
    db,
    "UPDATE maintenance SET last_at = ? WHERE id = 'hourly' AND last_at < ?",
    stamp,
    stamp - 60 * 60 * 1000,
  );
  if (result.changes > 0) {
    waitUntil(
      runMaintenance(env, stamp).catch((error) => {
        console.warn('[maintenance] failed', error);
      }),
    );
  }
}
