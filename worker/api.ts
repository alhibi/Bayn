import type {
  ActivityKey,
  Appearance,
  HomeConfig,
  HomeView,
  Locale,
  MoodKey,
  PoseKey,
  UserSettings,
  Visibility,
} from '../shared/types';
import { DEFAULT_APPEARANCE, validateAppearance } from '../shared/appearance';
import {
  ACTIVITY_KEYS,
  DEFAULT_HOME_CONFIG,
  MOOD_KEYS,
  NAV_BY_ID,
  POSE_KEYS,
  validateHomeConfig,
} from '../shared/world';
import {
  clearSessionCookie,
  clearLimit,
  createSession,
  destroySession,
  hashPassword,
  hitLimit,
  isSecureRequest,
  newToken,
  sessionCookie,
  sha256,
  verifyPassword,
} from './auth';
import { inviteTtlMs } from './config';
import { all, isUniqueError, newId, now, one, parseJson, run } from './db';
import {
  ApiError,
  optionalStr,
  originOf,
  requireMembership,
  requireUser,
  str,
  type Ctx,
} from './http';
import { createTicket, publish, touchPresence } from './realtime';
import { deleteAccountCompletely, filesForHome } from './account';
import { deleteVoiceFile } from './storage';
import {
  DEFAULT_SETTINGS,
  buildSessionView,
  getHome,
  parseSettings,
  serializeDecor,
  toUserView,
  userById,
} from './views';
import { router } from './routes';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  locale: string;
  settings_json: string;
  created_at: number;
  updated_at: number;
}

function body(ctx: Ctx): Record<string, unknown> {
  return (ctx.body ?? {}) as Record<string, unknown>;
}

async function logEvent(
  ctx: Ctx,
  homeId: string,
  type: string,
  actorId: string | null,
  payload: unknown = {},
): Promise<void> {
  await run(
    ctx.db,
    'INSERT INTO room_events (id, home_id, type, actor_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    newId(),
    homeId,
    type,
    actorId,
    JSON.stringify(payload),
    now(),
  );
}

async function ensureHomeScaffold(ctx: Ctx, homeId: string, userId: string): Promise<void> {
  const stamp = now();
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO member_state (home_id, user_id, room, nav, pose, revision, updated_at)
         VALUES (?, ?, 'living',
           CASE WHEN EXISTS (SELECT 1 FROM member_state WHERE home_id = ?)
             THEN 'l.center' ELSE 'l.entry' END,
           'idle', 1, ?)
         ON CONFLICT(home_id, user_id) DO NOTHING`,
      )
      .bind(homeId, userId, homeId, stamp),
    ctx.db
      .prepare(
        `INSERT INTO member_presence (home_id, user_id, last_seen_at, last_active_at, updated_at)
         VALUES (?, ?, NULL, NULL, ?)
         ON CONFLICT(home_id, user_id) DO NOTHING`,
      )
      .bind(homeId, userId, stamp),
  ]);
}

function normalizedSettings(input: unknown, current: UserSettings): UserSettings {
  if (!input || typeof input !== 'object') return current;
  const raw = input as Record<string, unknown>;
  const next: UserSettings = {
    notifications: { ...current.notifications },
    privacy: { ...current.privacy },
    reducedMotion: current.reducedMotion,
  };
  const notifications = raw.notifications as Record<string, unknown> | undefined;
  if (notifications) {
    if (typeof notifications.ambientBubbles === 'boolean') {
      next.notifications.ambientBubbles = notifications.ambientBubbles;
    }
    if (typeof notifications.sounds === 'boolean') next.notifications.sounds = notifications.sounds;
  }
  const privacy = raw.privacy as Record<string, unknown> | undefined;
  if (privacy) {
    if (typeof privacy.shareActivity === 'boolean') next.privacy.shareActivity = privacy.shareActivity;
    if (typeof privacy.shareMood === 'boolean') next.privacy.shareMood = privacy.shareMood;
    if (typeof privacy.shareVirtualRoom === 'boolean') {
      next.privacy.shareVirtualRoom = privacy.shareVirtualRoom;
    }
  }
  if (raw.reducedMotion === 'system' || raw.reducedMotion === 'always' || raw.reducedMotion === 'never') {
    next.reducedMotion = raw.reducedMotion;
  }
  return next;
}

/* ------------------------------------------------------------------ */
/* Health + auth                                                       */
/* ------------------------------------------------------------------ */

router.add('GET', '/api/health', async (ctx) => {
  try {
    const probe = await one<{ ok: number }>(ctx.db, 'SELECT 1 AS ok');
    if (!probe) throw new Error('no probe row');
    return { ok: true, time: Date.now() };
  } catch {
    throw new ApiError(503, 'Database unavailable.', 'db_unavailable');
  }
});

router.add('POST', '/api/auth/register', async (ctx) => {
  const input = body(ctx);
  const email = str(input.email, 'Email', { max: 200 }).toLowerCase();
  const password = str(input.password, 'Password', { min: 8, max: 200 });
  const displayName = str(input.displayName, 'Name', { min: 1, max: 40 });
  if (!EMAIL.test(email)) throw new ApiError(400, 'That email address looks incomplete.', 'invalid_email');
  if (!(await hitLimit(ctx.db, `register:${ctx.ip}`, 30, 60_000))) {
    throw new ApiError(429, 'Too many attempts. Try again in a minute.', 'rate_limited');
  }
  if (await one(ctx.db, 'SELECT id FROM users WHERE email = ?', email)) {
    throw new ApiError(409, 'An account with that email already exists.', 'email_taken');
  }
  const id = newId();
  const passwordHash = await hashPassword(password, ctx.env);
  const stamp = now();
  try {
    await run(
      ctx.db,
      `INSERT INTO users (id, email, password_hash, display_name, locale, settings_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'en', ?, ?, ?)`,
      id,
      email,
      passwordHash,
      displayName,
      JSON.stringify(DEFAULT_SETTINGS),
      stamp,
      stamp,
    );
  } catch (error) {
    if (isUniqueError(error)) {
      throw new ApiError(409, 'An account with that email already exists.', 'email_taken');
    }
    throw error;
  }
  const token = await createSession(ctx.db, id, ctx.request.headers.get('user-agent'));
  ctx.cookies.push(sessionCookie(token, isSecureRequest(ctx.request)));
  const row = await userById(ctx.db, id);
  if (!row) throw new ApiError(500, 'Account creation failed.', 'server_error');
  return buildSessionView(ctx.db, row, null);
});

router.add('POST', '/api/auth/login', async (ctx) => {
  const input = body(ctx);
  const email = str(input.email, 'Email', { max: 200 }).toLowerCase();
  const password = str(input.password, 'Password', { min: 1, max: 200 });
  const limitKey = `login:${ctx.ip}:${email}`;
  if (!(await hitLimit(ctx.db, limitKey, 20, 60_000))) {
    throw new ApiError(429, 'Too many attempts. Try again in a minute.', 'rate_limited');
  }
  const row = await one<UserRow>(ctx.db, 'SELECT * FROM users WHERE email = ?', email);
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw new ApiError(401, 'Email or password is incorrect.', 'invalid_credentials');
  }
  await clearLimit(ctx.db, limitKey);
  const token = await createSession(ctx.db, row.id, ctx.request.headers.get('user-agent'));
  ctx.cookies.push(sessionCookie(token, isSecureRequest(ctx.request)));
  const membership = await one<{ home_id: string }>(
    ctx.db,
    'SELECT home_id FROM home_members WHERE user_id = ?',
    row.id,
  );
  return buildSessionView(ctx.db, row, membership?.home_id ?? null);
});

router.add('POST', '/api/auth/logout', async (ctx) => {
  const token = readCookieToken(ctx.request);
  if (token) await destroySession(ctx.db, token);
  ctx.cookies.push(clearSessionCookie());
  return { ok: true };
});

router.add('GET', '/api/me', async (ctx) => {
  const user = requireUser(ctx);
  const row = await userById(ctx.db, user.id);
  if (!row) throw new ApiError(401, 'Account not found.', 'unauthenticated');
  if (ctx.membership) {
    ctx.waitUntil(touchPresence(ctx.db, ctx.membership.homeId, user.id).catch(() => undefined));
  }
  return buildSessionView(ctx.db, row, ctx.membership?.homeId ?? null);
});

router.add('PATCH', '/api/me', async (ctx) => {
  const user = requireUser(ctx);
  const input = body(ctx);
  const row = await userById(ctx.db, user.id);
  if (!row) throw new ApiError(404, 'Account not found.', 'not_found');
  const displayName =
    input.displayName === undefined ? row.display_name : str(input.displayName, 'Name', { min: 1, max: 40 });
  const locale: Locale =
    input.locale === 'ar' || input.locale === 'en' || input.locale === 'de'
      ? input.locale
      : (row.locale as Locale);
  const settings = normalizedSettings(input.settings, parseSettings(row.settings_json));
  await ctx.db.batch([
    ctx.db
      .prepare(
        'UPDATE users SET display_name = ?, locale = ?, settings_json = ?, updated_at = ? WHERE id = ?',
      )
      .bind(
        displayName,
        // The legacy column cannot hold `de` on databases created before
        // German existed; the override table below is authoritative.
        locale === 'de' ? 'en' : locale,
        JSON.stringify(settings),
        now(),
        row.id,
      ),
    ctx.db
      .prepare(
        `INSERT INTO user_locales (user_id, locale) VALUES (?, ?)
         ON CONFLICT(user_id) DO UPDATE SET locale = excluded.locale`,
      )
      .bind(row.id, locale),
  ]);
  if (ctx.membership) {
    await touchPresence(ctx.db, ctx.membership.homeId, row.id);
    publish(ctx, {
      t: 'presence',
      userId: row.id,
      presence: { status: 'online', lastSeenAt: now(), lastActiveAt: now() },
    });
  }
  const fresh = await userById(ctx.db, row.id);
  if (!fresh) throw new ApiError(500, 'Could not update profile.', 'server_error');
  return buildSessionView(ctx.db, fresh, ctx.membership?.homeId ?? null);
});

/* ------------------------------------------------------------------ */
/* Realtime authorization                                             */
/* ------------------------------------------------------------------ */

router.add('POST', '/api/realtime/ticket', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  if (!ctx.env.REALTIME) {
    throw new ApiError(503, 'Realtime is not configured.', 'realtime_unavailable');
  }
  await touchPresence(ctx.db, membership.homeId, user.id);
  ctx.headers.set('Cache-Control', 'private, no-store');
  return createTicket(ctx.env, ctx.url, membership.homeId, user.id);
});

router.add('POST', '/api/realtime/typing', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  if (!ctx.env.REALTIME) return { ok: false };
  publish(ctx, { t: 'typing', userId: user.id, at: now() }, membership.homeId);
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Home + pairing                                                      */
/* ------------------------------------------------------------------ */

router.add('POST', '/api/home', async (ctx) => {
  const user = requireUser(ctx);
  if (ctx.membership) throw new ApiError(409, 'You already belong to a home.', 'already_member');
  const name = optionalStr(body(ctx).name, 40) ?? 'Our Little World';
  const id = newId();
  const stamp = now();
  try {
    await ctx.db.batch([
      ctx.db
        .prepare(
          'INSERT INTO homes (id, name, config_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(id, name, JSON.stringify(DEFAULT_HOME_CONFIG), user.id, stamp, stamp),
      ctx.db
        .prepare('INSERT INTO home_members (home_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .bind(id, user.id, 'owner', stamp),
    ]);
  } catch (error) {
    if (isUniqueError(error)) {
      throw new ApiError(409, 'You already belong to a home.', 'already_member');
    }
    throw error;
  }
  await ensureHomeScaffold(ctx, id, user.id);
  await logEvent(ctx, id, 'home.created', user.id, { name });
  const fresh = await userById(ctx.db, user.id);
  if (!fresh) throw new ApiError(500, 'Could not load the home.', 'server_error');
  return buildSessionView(ctx.db, fresh, id);
});

router.add('PATCH', '/api/home', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  const current = await getHome(ctx.db, membership.homeId);
  if (!current) throw new ApiError(404, 'Home not found.', 'not_found');
  const name =
    input.name === undefined ? current.name : str(input.name, 'Home name', { min: 1, max: 40 });
  let nextConfig: HomeConfig = current.config;
  if (input.config !== undefined) {
    const validated = validateHomeConfig(input.config);
    if (!validated) throw new ApiError(400, 'That home style is not available.', 'invalid_config');
    nextConfig = validated;
  }
  await run(
    ctx.db,
    'UPDATE homes SET name = ?, config_json = ?, updated_at = ? WHERE id = ?',
    name,
    JSON.stringify(nextConfig),
    now(),
    membership.homeId,
  );
  await logEvent(ctx, membership.homeId, 'home.updated', user.id, { name });
  const home = (await getHome(ctx.db, membership.homeId)) as HomeView;
  publish(ctx, { t: 'home', home });
  return { home };
});

router.add('GET', '/api/home/invitations', async (ctx) => {
  const membership = requireMembership(ctx);
  const rows = await all<{ token_hash: string; created_at: number; expires_at: number }>(
    ctx.db,
    `SELECT token_hash, created_at, expires_at FROM invitations
     WHERE home_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
     ORDER BY created_at DESC`,
    membership.homeId,
    now(),
  );
  return {
    invitations: rows.map((row) => ({
      id: row.token_hash,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    })),
    seatsAvailable: membership.partnerId ? 0 : 1,
  };
});

router.add('POST', '/api/home/invitations', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  if (membership.partnerId) {
    throw new ApiError(409, 'This home already belongs to two people.', 'home_full');
  }
  const stamp = now();
  const expiresAt = stamp + inviteTtlMs(ctx.env);
  const token = newToken();
  await run(
    ctx.db,
    `INSERT INTO invitations (token_hash, home_id, created_by, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    await sha256(token),
    membership.homeId,
    user.id,
    stamp,
    expiresAt,
  );
  await logEvent(ctx, membership.homeId, 'invitation.created', user.id, { expiresAt });
  return {
    token,
    url: `${originOf(ctx)}/join/${token}`,
    expiresAt,
  };
});

router.add('DELETE', '/api/home/invitations/:token', async (ctx) => {
  const membership = requireMembership(ctx);
  const tokenHash = /^[a-f0-9]{64}$/.test(ctx.params.token)
    ? ctx.params.token
    : await sha256(ctx.params.token);
  const result = await run(
    ctx.db,
    'UPDATE invitations SET revoked_at = ? WHERE token_hash = ? AND home_id = ? AND accepted_at IS NULL',
    now(),
    tokenHash,
    membership.homeId,
  );
  if (!result.changes) throw new ApiError(404, 'That invitation is no longer active.', 'not_found');
  return { ok: true };
});

router.add('GET', '/api/invitations/:token', async (ctx) => {
  const row = await one<{
    home_id: string;
    expires_at: number;
    accepted_at: number | null;
    revoked_at: number | null;
    inviter: string;
    home_name: string;
    seats: number;
  }>(
    ctx.db,
    `SELECT i.home_id, i.expires_at, i.accepted_at, i.revoked_at,
            u.display_name AS inviter, h.name AS home_name,
            (SELECT COUNT(*) FROM home_members m WHERE m.home_id = i.home_id) AS seats
     FROM invitations i
     JOIN users u ON u.id = i.created_by
     JOIN homes h ON h.id = i.home_id
     WHERE i.token_hash = ?`,
    await sha256(ctx.params.token),
  );
  if (!row) return { valid: false, reason: 'not_found' as const };
  const reason =
    row.accepted_at !== null
      ? ('used' as const)
      : row.revoked_at !== null
        ? ('revoked' as const)
        : row.expires_at < now()
          ? ('expired' as const)
          : row.seats >= 2
            ? ('full' as const)
            : null;
  return {
    valid: reason === null,
    reason,
    homeName: row.home_name,
    inviterName: row.inviter,
    expiresAt: row.expires_at,
  };
});

router.add('POST', '/api/invitations/:token/accept', async (ctx) => {
  const user = requireUser(ctx);
  if (ctx.membership) throw new ApiError(409, 'You already belong to a home.', 'already_member');
  const tokenHash = await sha256(ctx.params.token);
  const invite = await one<{
    home_id: string;
    created_by: string;
    expires_at: number;
    accepted_at: number | null;
    revoked_at: number | null;
    inviter: string;
    home_name: string;
  }>(
    ctx.db,
    `SELECT i.home_id, i.created_by, i.expires_at, i.accepted_at, i.revoked_at,
            u.display_name AS inviter, h.name AS home_name
     FROM invitations i JOIN users u ON u.id = i.created_by JOIN homes h ON h.id = i.home_id
     WHERE i.token_hash = ?`,
    tokenHash,
  );
  if (!invite) throw new ApiError(404, 'That invitation does not exist.', 'invalid_invitation');
  if (invite.revoked_at) throw new ApiError(410, 'That invitation was revoked.', 'revoked');
  if (invite.accepted_at) throw new ApiError(410, 'That invitation was already used.', 'used');
  if (invite.expires_at < now()) throw new ApiError(410, 'That invitation has expired.', 'expired');
  if (invite.created_by === user.id) throw new ApiError(400, 'You cannot join your own home.', 'self_join');
  const stamp = now();
  const results = await ctx.db
    .batch([
      ctx.db
        .prepare(
          `INSERT INTO home_members (home_id, user_id, role, joined_at)
           SELECT ?, ?, 'partner', ?
           WHERE (SELECT COUNT(*) FROM home_members WHERE home_id = ?) < 2
             AND NOT EXISTS (SELECT 1 FROM home_members WHERE user_id = ?)`,
        )
        .bind(invite.home_id, user.id, stamp, invite.home_id, user.id),
      ctx.db
        .prepare(
          `UPDATE invitations SET accepted_at = ?, accepted_by = ?
           WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL
             AND EXISTS (SELECT 1 FROM home_members WHERE home_id = ? AND user_id = ?)`,
        )
        .bind(stamp, user.id, tokenHash, invite.home_id, user.id),
    ])
    .catch((error: unknown) => {
      if (error instanceof Error && error.message.includes('home_members_max_two')) {
        throw new ApiError(409, 'That home is already full.', 'home_full');
      }
      throw error;
    });
  if (!(results[0]?.meta?.changes ?? 0)) {
    const seats = await one<{ c: number }>(
      ctx.db,
      'SELECT COUNT(*) AS c FROM home_members WHERE home_id = ?',
      invite.home_id,
    );
    if ((seats?.c ?? 0) >= 2) throw new ApiError(409, 'That home is already full.', 'home_full');
    throw new ApiError(409, 'You already belong to a home.', 'already_member');
  }
  await ensureHomeScaffold(ctx, invite.home_id, user.id);
  await logEvent(ctx, invite.home_id, 'home.joined', user.id, { displayName: user.displayName });
  const home = await getHome(ctx.db, invite.home_id);
  if (home) publish(ctx, { t: 'home', home }, invite.home_id);
  const fresh = await userById(ctx.db, user.id);
  if (!fresh) throw new ApiError(500, 'Could not join the home.', 'server_error');
  return buildSessionView(ctx.db, fresh, invite.home_id);
});

/* ------------------------------------------------------------------ */
/* Character + wardrobe                                                */
/* ------------------------------------------------------------------ */

router.add('PUT', '/api/character', async (ctx) => {
  const user = requireUser(ctx);
  const appearance = validateAppearance(body(ctx).appearance);
  const name = str(body(ctx).name, 'Character name', { min: 1, max: 24 });
  if (!appearance) throw new ApiError(400, 'That appearance is not available.', 'invalid_appearance');
  await run(
    ctx.db,
    `INSERT INTO characters (user_id, name, appearance_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET name = excluded.name,
       appearance_json = excluded.appearance_json, updated_at = excluded.updated_at`,
    user.id,
    name,
    JSON.stringify(appearance),
    now(),
  );
  const row = await one<{ user_id: string; name: string; appearance_json: string; updated_at: number }>(
    ctx.db,
    'SELECT * FROM characters WHERE user_id = ?',
    user.id,
  );
  if (!row) throw new ApiError(500, 'Could not save the character.', 'server_error');
  const character = {
    userId: row.user_id,
    name: row.name,
    appearance: parseJson<Appearance>(row.appearance_json, DEFAULT_APPEARANCE),
    updatedAt: row.updated_at,
  };
  if (ctx.membership) {
    publish(ctx, { t: 'character', userId: user.id, character });
    await logEvent(ctx, ctx.membership.homeId, 'character.updated', user.id, { name });
  }
  return { character };
});

router.add('GET', '/api/outfits', async (ctx) => {
  const user = requireUser(ctx);
  const rows = await all<{ id: string; name: string; appearance_json: string; created_at: number }>(
    ctx.db,
    'SELECT id, name, appearance_json, created_at FROM outfits WHERE user_id = ? ORDER BY created_at DESC',
    user.id,
  );
  return {
    outfits: rows.map((row) => ({
      id: row.id,
      name: row.name,
      appearance: parseJson<Appearance>(row.appearance_json, DEFAULT_APPEARANCE),
      createdAt: row.created_at,
    })),
  };
});

router.add('POST', '/api/outfits', async (ctx) => {
  const user = requireUser(ctx);
  const name = str(body(ctx).name, 'Outfit name', { min: 1, max: 30 });
  const character = await one<{ appearance_json: string }>(
    ctx.db,
    'SELECT appearance_json FROM characters WHERE user_id = ?',
    user.id,
  );
  if (!character) throw new ApiError(409, 'Create your character first.', 'no_character');
  const count = await one<{ c: number }>(
    ctx.db,
    'SELECT COUNT(*) AS c FROM outfits WHERE user_id = ?',
    user.id,
  );
  if ((count?.c ?? 0) >= 20) {
    throw new ApiError(409, 'You have saved 20 outfits — remove one to save another.', 'outfit_limit');
  }
  const id = newId();
  const createdAt = now();
  await run(
    ctx.db,
    'INSERT INTO outfits (id, user_id, name, appearance_json, created_at) VALUES (?, ?, ?, ?, ?)',
    id,
    user.id,
    name,
    character.appearance_json,
    createdAt,
  );
  return {
    outfit: {
      id,
      name,
      appearance: parseJson<Appearance>(character.appearance_json, DEFAULT_APPEARANCE),
      createdAt,
    },
  };
});

router.add('POST', '/api/outfits/:id/wear', async (ctx) => {
  const user = requireUser(ctx);
  const outfit = await one<{ appearance_json: string; name: string }>(
    ctx.db,
    'SELECT appearance_json, name FROM outfits WHERE id = ? AND user_id = ?',
    ctx.params.id,
    user.id,
  );
  if (!outfit) throw new ApiError(404, 'Outfit not found.', 'not_found');
  const appearance = validateAppearance(parseJson(outfit.appearance_json, DEFAULT_APPEARANCE));
  if (!appearance) throw new ApiError(400, 'That outfit is damaged.', 'invalid_appearance');
  await run(
    ctx.db,
    `INSERT INTO characters (user_id, name, appearance_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET appearance_json = excluded.appearance_json,
       updated_at = excluded.updated_at`,
    user.id,
    user.displayName,
    JSON.stringify(appearance),
    now(),
  );
  const existing = await one<{ name: string }>(
    ctx.db,
    'SELECT name FROM characters WHERE user_id = ?',
    user.id,
  );
  const character = {
    userId: user.id,
    name: existing?.name ?? user.displayName,
    appearance,
    updatedAt: now(),
  };
  if (ctx.membership) publish(ctx, { t: 'character', userId: user.id, character });
  return { character };
});

router.add('DELETE', '/api/outfits/:id', async (ctx) => {
  const user = requireUser(ctx);
  const result = await run(
    ctx.db,
    'DELETE FROM outfits WHERE id = ? AND user_id = ?',
    ctx.params.id,
    user.id,
  );
  if (!result.changes) throw new ApiError(404, 'Outfit not found.', 'not_found');
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Shared state                                                        */
/* ------------------------------------------------------------------ */

router.add('POST', '/api/state', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  const nav = str(input.nav, 'Destination', { max: 40 });
  const node = NAV_BY_ID[nav];
  if (!node) throw new ApiError(400, 'That place does not exist.', 'invalid_nav');
  const pose = str(input.pose, 'Pose', { max: 20 }) as PoseKey;
  if (!POSE_KEYS.includes(pose)) throw new ApiError(400, 'Unknown pose.', 'invalid_pose');
  if ((pose === 'sit' || pose === 'sleep') && !node.seat) {
    throw new ApiError(400, 'There is nothing to sit on there.', 'invalid_pose');
  }
  const previous = await one<{ room: string; nav: string; revision: number }>(
    ctx.db,
    'SELECT room, nav, revision FROM member_state WHERE home_id = ? AND user_id = ?',
    membership.homeId,
    user.id,
  );
  const revision = (previous?.revision ?? 0) + 1;
  const stamp = now();
  await run(
    ctx.db,
    `INSERT INTO member_state (home_id, user_id, room, nav, pose, revision, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(home_id, user_id) DO UPDATE SET room = excluded.room, nav = excluded.nav,
       pose = excluded.pose, revision = excluded.revision, updated_at = excluded.updated_at`,
    membership.homeId,
    user.id,
    node.room,
    nav,
    pose,
    revision,
    stamp,
  );
  if (previous && previous.room !== node.room) {
    await logEvent(ctx, membership.homeId, 'room.enter', user.id, { room: node.room, nav });
  }
  const state = { room: node.room, nav, pose, revision, updatedAt: stamp };
  publish(ctx, { t: 'state', userId: user.id, state });
  return { state };
});

router.add('POST', '/api/mood', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  if (input.mood === null) {
    await run(ctx.db, 'DELETE FROM member_moods WHERE home_id = ? AND user_id = ?', membership.homeId, user.id);
    publish(ctx, { t: 'mood', userId: user.id, mood: null });
    return { mood: null };
  }
  const mood = str(input.mood, 'Mood', { max: 20 });
  if (!MOOD_KEYS.includes(mood as MoodKey)) {
    throw new ApiError(400, 'That mood is not available.', 'invalid_mood');
  }
  const note = optionalStr(input.note, 120);
  const visibility: Visibility = input.visibility === 'private' ? 'private' : 'shared';
  const stamp = now();
  await run(
    ctx.db,
    `INSERT INTO member_moods (home_id, user_id, mood, note, visibility, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(home_id, user_id) DO UPDATE SET mood = excluded.mood, note = excluded.note,
       visibility = excluded.visibility, updated_at = excluded.updated_at`,
    membership.homeId,
    user.id,
    mood,
    note,
    visibility,
    stamp,
  );
  const view = { mood: mood as MoodKey, note, visibility, updatedAt: stamp };
  publish(ctx, { t: 'mood', userId: user.id, mood: view });
  return { mood: view };
});

router.add('POST', '/api/activity', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  if (input.key === null) {
    await run(ctx.db, 'DELETE FROM member_activity WHERE home_id = ? AND user_id = ?', membership.homeId, user.id);
    publish(ctx, { t: 'activity', userId: user.id, activity: null });
    return { activity: null };
  }
  const key = str(input.key, 'Activity', { max: 20 }) as ActivityKey;
  if (!ACTIVITY_KEYS.includes(key)) {
    throw new ApiError(400, 'That activity is not available.', 'invalid_activity');
  }
  const label =
    key === 'custom'
      ? (optionalStr(input.label, 40) ?? 'Something of my own')
      : optionalStr(input.label, 60);
  const minutesRaw = input.minutes;
  const minutes =
    typeof minutesRaw === 'number' && Number.isFinite(minutesRaw)
      ? Math.max(5, Math.min(1440, Math.round(minutesRaw)))
      : null;
  const visibility: Visibility = input.visibility === 'private' ? 'private' : 'shared';
  const startedAt = now();
  // Expiry is derived on the server. A device clock cannot keep a stale
  // "studying for 30 minutes" state alive indefinitely.
  const expiresAt = minutes ? startedAt + minutes * 60_000 : null;
  await run(
    ctx.db,
    `INSERT INTO member_activity (home_id, user_id, activity_key, label, minutes, visibility, started_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(home_id, user_id) DO UPDATE SET activity_key = excluded.activity_key,
       label = excluded.label, minutes = excluded.minutes, visibility = excluded.visibility,
       started_at = excluded.started_at, expires_at = excluded.expires_at`,
    membership.homeId,
    user.id,
    key,
    label,
    minutes,
    visibility,
    startedAt,
    expiresAt,
  );
  const view = { key, label, minutes, visibility, startedAt, expiresAt };
  publish(ctx, { t: 'activity', userId: user.id, activity: view });
  return { activity: view };
});

/* ------------------------------------------------------------------ */
/* Decoration                                                          */
/* ------------------------------------------------------------------ */

const DECOR_KINDS = ['plant', 'vase', 'candle', 'rug', 'art', 'books', 'basket', 'lamp', 'stool'];

router.add('GET', '/api/decor', async (ctx) => {
  const membership = requireMembership(ctx);
  const rows = await all<{
    id: string;
    room: string;
    kind: string;
    x: number;
    z: number;
    rotation: number;
    variant: string;
    created_by: string;
  }>(
    ctx.db,
    'SELECT id, room, kind, x, z, rotation, variant, created_by FROM room_objects WHERE home_id = ? ORDER BY created_at ASC',
    membership.homeId,
  );
  return { decor: rows };
});

router.add('POST', '/api/decor', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  const room = str(input.room, 'Room', { max: 16 });
  const kind = str(input.kind, 'Object', { max: 24 });
  if (!DECOR_KINDS.includes(kind)) throw new ApiError(400, 'That object is not available.', 'invalid_object');
  const x = Number(input.x);
  const z = Number(input.z);
  const rotation = Number.isFinite(Number(input.rotation)) ? Number(input.rotation) : 0;
  const bounds = {
    living: [0.3, 8.1, 0.3, 7.1],
    kitchen: [5.7, 10.1, -4.3, -0.3],
    bedroom: [0.3, 5.1, -4.3, -0.3],
    balcony: [8.7, 12.9, 0.7, 5.3],
  }[room];
  if (!bounds) throw new ApiError(400, 'Unknown room.', 'invalid_room');
  const [x0, x1, z0, z1] = bounds;
  if (!Number.isFinite(x) || !Number.isFinite(z) || x < x0 || x > x1 || z < z0 || z > z1) {
    throw new ApiError(400, 'That spot is not part of the room.', 'invalid_position');
  }
  const count = await one<{ c: number }>(
    ctx.db,
    'SELECT COUNT(*) AS c FROM room_objects WHERE home_id = ?',
    membership.homeId,
  );
  if ((count?.c ?? 0) >= 24) {
    throw new ApiError(409, 'The home is full of beautiful things — remove one first.', 'decor_limit');
  }
  await run(
    ctx.db,
    `INSERT INTO room_objects (id, home_id, room, kind, x, z, rotation, variant, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    membership.homeId,
    room,
    kind,
    x,
    z,
    rotation,
    optionalStr(input.variant, 24) ?? 'default',
    user.id,
    now(),
  );
  await logEvent(ctx, membership.homeId, 'decor.changed', user.id, { room, kind });
  const decor = await all<{
    id: string;
    room: string;
    kind: string;
    x: number;
    z: number;
    rotation: number;
    variant: string;
    created_by: string;
  }>(
    ctx.db,
    'SELECT id, room, kind, x, z, rotation, variant, created_by FROM room_objects WHERE home_id = ? ORDER BY created_at ASC',
    membership.homeId,
  );
  publish(ctx, { t: 'decor', decor: decor.map(serializeDecor) });
  return { decor: decor.map(serializeDecor) };
});

router.add('DELETE', '/api/decor/:id', async (ctx) => {
  const membership = requireMembership(ctx);
  const result = await run(
    ctx.db,
    'DELETE FROM room_objects WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!result.changes) throw new ApiError(404, 'Object not found.', 'not_found');
  const decor = await all<{
    id: string;
    room: string;
    kind: string;
    x: number;
    z: number;
    rotation: number;
    variant: string;
    created_by: string;
  }>(
    ctx.db,
    'SELECT id, room, kind, x, z, rotation, variant, created_by FROM room_objects WHERE home_id = ? ORDER BY created_at ASC',
    membership.homeId,
  );
  publish(ctx, { t: 'decor', decor: decor.map(serializeDecor) });
  return { decor: decor.map(serializeDecor) };
});

/* ------------------------------------------------------------------ */
/* Privacy: export, leave, deletion                                    */
/* ------------------------------------------------------------------ */

router.add('GET', '/api/export', async (ctx) => {
  const user = requireUser(ctx);
  const membership = ctx.membership;
  const profile = await userById(ctx.db, user.id);
  const data: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    profile: profile ? toUserView(profile) : null,
    character: membership
      ? await one(
          ctx.db,
          'SELECT name, appearance_json, updated_at FROM characters WHERE user_id = ?',
          user.id,
        )
      : null,
    home: membership ? await getHome(ctx.db, membership.homeId) : null,
  };
  if (membership) {
    data.members = await all(
      ctx.db,
      `SELECT u.display_name AS name, m.role, m.joined_at FROM home_members m
       JOIN users u ON u.id = m.user_id WHERE m.home_id = ?`,
      membership.homeId,
    );
    data.messages = await all(
      ctx.db,
      'SELECT * FROM messages WHERE home_id = ? ORDER BY created_at ASC',
      membership.homeId,
    );
    data.voiceMessages = await all(
      ctx.db,
      `SELECT id, message_id, duration_ms, mime, size_bytes, created_at
       FROM voice_messages WHERE home_id = ?`,
      membership.homeId,
    );
    data.memories = await all(
      ctx.db,
      'SELECT * FROM memories WHERE home_id = ? ORDER BY created_at ASC',
      membership.homeId,
    );
    data.wishlist = await all(
      ctx.db,
      'SELECT * FROM wishlist_items WHERE home_id = ? ORDER BY created_at ASC',
      membership.homeId,
    );
    data.rituals = await all(
      ctx.db,
      'SELECT id, kind, period_key, prompt, created_at, updated_at FROM rituals WHERE home_id = ? ORDER BY created_at ASC',
      membership.homeId,
    );
    data.ritualEntries = await all(
      ctx.db,
      `SELECT e.ritual_id, e.user_id, e.text, e.at FROM ritual_entries e
       JOIN rituals r ON r.id = e.ritual_id WHERE r.home_id = ? ORDER BY e.at ASC`,
      membership.homeId,
    );
    data.gifts = await all(
      ctx.db,
      'SELECT * FROM gifts WHERE home_id = ? ORDER BY created_at ASC',
      membership.homeId,
    );
    data.decor = await all(ctx.db, 'SELECT * FROM room_objects WHERE home_id = ?', membership.homeId);
  }
  ctx.headers.set('Content-Disposition', 'attachment; filename="bayn-export.json"');
  return data;
});

router.add('POST', '/api/home/leave', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  if (body(ctx).confirm !== 'LEAVE') {
    throw new ApiError(400, 'Confirm leaving your home.', 'confirmation_required');
  }
  const partner = await one<{ user_id: string }>(
    ctx.db,
    'SELECT user_id FROM home_members WHERE home_id = ? AND user_id != ?',
    membership.homeId,
    user.id,
  );
  const files = partner ? [] : await filesForHome(ctx.db, membership.homeId);
  const statements: D1PreparedStatement[] = [];
  for (const table of [
    'member_state',
    'member_presence',
    'member_activity',
    'member_moods',
    'read_states',
  ]) {
    statements.push(
      ctx.db.prepare(`DELETE FROM ${table} WHERE home_id = ? AND user_id = ?`).bind(
        membership.homeId,
        user.id,
      ),
    );
  }
  if (partner) {
    statements.push(
      ctx.db
        .prepare('UPDATE homes SET created_by = ? WHERE id = ? AND created_by = ?')
        .bind(partner.user_id, membership.homeId, user.id),
    );
  }
  statements.push(
    ctx.db
      .prepare('DELETE FROM home_members WHERE home_id = ? AND user_id = ?')
      .bind(membership.homeId, user.id),
  );
  statements.push(
    ctx.db
      .prepare('DELETE FROM homes WHERE id = ? AND NOT EXISTS (SELECT 1 FROM home_members WHERE home_id = ?)')
      .bind(membership.homeId, membership.homeId),
  );
  await ctx.db.batch(statements);
  for (const file of files) await deleteVoiceFile(ctx.env.FILES, file);
  const homeAfter = await getHome(ctx.db, membership.homeId);
  if (homeAfter) publish(ctx, { t: 'home', home: homeAfter });
  else publish(ctx, { t: 'error', message: 'The home was closed.' });
  const fresh = await userById(ctx.db, user.id);
  if (!fresh) throw new ApiError(500, 'Could not load your account.', 'server_error');
  return buildSessionView(ctx.db, fresh, null);
});

router.add('DELETE', '/api/account', async (ctx) => {
  const user = requireUser(ctx);
  const input = body(ctx);
  if (input.confirm !== 'DELETE') {
    throw new ApiError(400, 'Confirm account deletion.', 'confirmation_required');
  }
  const password = str(input.password, 'Password', { min: 1, max: 200 });
  const row = await one<UserRow>(ctx.db, 'SELECT * FROM users WHERE id = ?', user.id);
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw new ApiError(403, 'Password is incorrect.', 'invalid_credentials');
  }
  const deletion = await deleteAccountCompletely(ctx.db, user.id);
  for (const file of deletion.files) await deleteVoiceFile(ctx.env.FILES, file);
  ctx.cookies.push(clearSessionCookie());
  if (ctx.membership) publish(ctx, { t: 'error', message: 'This account was closed.' });
  return { ok: true };
});

// Imported lazily to avoid a circular dependency with auth.ts in the browser
// bundle; the Worker only calls this small cookie parser.
function readCookieToken(request: Request): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== 'bayn_session') continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return part.slice(index + 1).trim();
    }
  }
  return null;
}

export type { Locale };
