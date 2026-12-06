import type { D1Database } from '@cloudflare/workers-types';
import type { ServerEvent } from '../shared/types';
import { appOrigin } from './config';
import { now, one, run } from './db';
import type { Env } from './env';
import type { Ctx } from './http';

/**
 * The platform-managed realtime hub. Keep all calls server-side: the browser
 * only ever receives a short-lived ticket scoped to its own home room.
 */
async function call(env: Env, path: string, body: unknown): Promise<unknown> {
  if (!env.REALTIME) throw new Error('Realtime is not configured.');
  const hub = env.REALTIME.get(env.REALTIME.idFromName('hub'));
  const response = await hub.fetch(
    new Request(`https://realtime${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  if (!response.ok) throw new Error(`Realtime request failed (${response.status}).`);
  return response.json();
}

export function roomFor(homeId: string): string {
  return `home:${homeId}`;
}

export async function createTicket(
  env: Env,
  url: URL,
  homeId: string,
  userId: string,
): Promise<unknown> {
  return call(env, '/ticket', {
    room: roomFor(homeId),
    userId,
    origin: appOrigin(env, url),
    publish: false,
    presence: true,
  });
}

/**
 * Publish after the D1 mutation has committed. A transient realtime failure
 * must never turn a successful save into an API error; the next snapshot or
 * reconnect repairs the client.
 */
export function publish(
  ctx: Ctx,
  event: ServerEvent,
  homeIdArg?: string,
  _exceptUserId?: string,
): void {
  const homeId = homeIdArg ?? ctx.membership?.homeId;
  if (!homeId || !ctx.env.REALTIME) return;
  const room = roomFor(homeId);
  ctx.waitUntil(
    call(ctx.env, '/publish', { room, event: 'bayn', data: event }).catch((error) => {
      console.warn('[realtime] publish failed', error);
    }),
  );
}

export async function touchPresence(
  db: D1Database,
  homeId: string,
  userId: string,
  at = now(),
): Promise<void> {
  const member = await one(
    db,
    'SELECT 1 AS x FROM home_members WHERE home_id = ? AND user_id = ?',
    homeId,
    userId,
  );
  if (!member) return;
  await run(
    db,
    `INSERT INTO member_presence (home_id, user_id, last_seen_at, last_active_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(home_id, user_id) DO UPDATE SET
       last_seen_at = COALESCE(excluded.last_seen_at, member_presence.last_seen_at),
       last_active_at = excluded.last_active_at,
       updated_at = excluded.updated_at`,
    homeId,
    userId,
    at,
    at,
    at,
  );
}
