import { randomUUID } from 'node:crypto';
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
  createSession,
  destroySession,
  hashPassword,
  newToken,
  readToken,
  setSessionCookie,
  sha256,
  throttle,
  verifyPassword,
} from './auth';
import { config, publicOrigin } from './config';
import { all, now, one, parseJson, run, tx } from './db';
import {
  ApiError,
  optionalStr,
  originOf,
  requireMembership,
  requireUser,
  str,
  type Ctx,
} from './http';
import { hub } from './realtime';
import { deleteAccountCompletely, deleteHomeRows } from './account';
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

function logEvent(homeId: string, type: string, actorId: string | null, payload: unknown = {}): void {
  run(
    'INSERT INTO room_events (id, home_id, type, actor_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    randomUUID(),
    homeId,
    type,
    actorId,
    JSON.stringify(payload),
    now(),
  );
}

function ensureHomeScaffold(homeId: string, userId: string): void {
  run(
    `INSERT INTO member_state (home_id, user_id, room, nav, pose, revision, updated_at)
     VALUES (?, ?, 'living', 'l.entry', 'idle', 1, ?)
     ON CONFLICT(home_id, user_id) DO NOTHING`,
    homeId,
    userId,
    now(),
  );
  run(
    `INSERT INTO member_presence (home_id, user_id, last_seen_at, last_active_at, updated_at)
     VALUES (?, ?, NULL, NULL, ?)
     ON CONFLICT(home_id, user_id) DO NOTHING`,
    homeId,
    userId,
    now(),
  );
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

router.add('GET', '/api/health', () => {
  try {
    const probe = one<{ ok: number }>('SELECT 1 AS ok');
    if (!probe) throw new Error('no probe row');
    return { ok: true, time: Date.now(), uptime: Math.round(process.uptime()) };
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
  if (!throttle(`register:${ctx.ip}`, 30, 60_000)) {
    throw new ApiError(429, 'Too many attempts. Try again in a minute.', 'rate_limited');
  }
  if (one('SELECT id FROM users WHERE email = ?', email)) {
    throw new ApiError(409, 'An account with that email already exists.', 'email_taken');
  }
  const id = randomUUID();
  const passwordHash = await hashPassword(password);
  const stamp = now();
  try {
    run(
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
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed: users.email')) {
      throw new ApiError(409, 'An account with that email already exists.', 'email_taken');
    }
    throw error;
  }
  const token = createSession(id, ctx.req.headers['user-agent']);
  setSessionCookie(ctx.res, token, ctx.req);
  const row = userById(id);
  if (!row) throw new ApiError(500, 'Account creation failed.', 'server_error');
  return buildSessionView(row, null);
});

router.add('POST', '/api/auth/login', async (ctx) => {
  const input = body(ctx);
  const email = str(input.email, 'Email', { max: 200 }).toLowerCase();
  const password = str(input.password, 'Password', { min: 1, max: 200 });
  if (!throttle(`login:${ctx.ip}:${email}`, 20, 60_000)) {
    throw new ApiError(429, 'Too many attempts. Try again in a minute.', 'rate_limited');
  }
  const row = one<UserRow>('SELECT * FROM users WHERE email = ?', email);
  if (!row || row.password_hash.startsWith('!')) {
    throw new ApiError(401, 'Email or password is incorrect.', 'invalid_credentials');
  }
  const ok = await verifyPassword(password, row.password_hash);
  if (!ok) throw new ApiError(401, 'Email or password is incorrect.', 'invalid_credentials');
  const token = createSession(row.id, ctx.req.headers['user-agent']);
  setSessionCookie(ctx.res, token, ctx.req);
  const membership = one<{ home_id: string }>(
    'SELECT home_id FROM home_members WHERE user_id = ?',
    row.id,
  );
  return buildSessionView(row, membership?.home_id ?? null);
});

router.add('POST', '/api/auth/logout', (ctx) => {
  const token = readToken(ctx.req);
  if (token) destroySession(token);
  ctx.res.setHeader('Set-Cookie', clearSessionCookie());
  return { ok: true };
});

router.add('GET', '/api/me', (ctx) => {
  const user = requireUser(ctx);
  const row = userById(user.id);
  if (!row) throw new ApiError(401, 'Account not found.', 'unauthenticated');
  return buildSessionView(row, ctx.membership?.homeId ?? null);
});

router.add('PATCH', '/api/me', (ctx) => {
  const user = requireUser(ctx);
  const input = body(ctx);
  const row = userById(user.id);
  if (!row) throw new ApiError(404, 'Account not found.', 'not_found');
  const displayName =
    input.displayName === undefined ? row.display_name : str(input.displayName, 'Name', { min: 1, max: 40 });
  const locale: Locale =
    input.locale === 'ar' || input.locale === 'en' ? input.locale : (row.locale as Locale);
  const settings = normalizedSettings(input.settings, parseSettings(row.settings_json));
  run(
    'UPDATE users SET display_name = ?, locale = ?, settings_json = ?, updated_at = ? WHERE id = ?',
    displayName,
    locale,
    JSON.stringify(settings),
    now(),
    row.id,
  );
  if (ctx.membership) {
    const partnerId = ctx.membership.partnerId;
    if (partnerId) {
      run(
        'UPDATE member_state SET updated_at = ? WHERE home_id = ? AND user_id = ?',
        now(),
        ctx.membership.homeId,
        row.id,
      );
      // Privacy-affecting settings should be reflected for the partner.
      hub.broadcast(ctx.membership.homeId, {
        t: 'presence',
        userId: row.id,
        presence: hub.presenceOf(ctx.membership.homeId, row.id),
      });
    }
  }
  const fresh = userById(row.id);
  if (!fresh) throw new ApiError(500, 'Could not update profile.', 'server_error');
  return buildSessionView(fresh, ctx.membership?.homeId ?? null);
});

/* ------------------------------------------------------------------ */
/* Home + pairing                                                      */
/* ------------------------------------------------------------------ */

router.add('POST', '/api/home', (ctx) => {
  const user = requireUser(ctx);
  if (ctx.membership) throw new ApiError(409, 'You already belong to a home.', 'already_member');
  const name = optionalStr(body(ctx).name, 40) ?? 'Our Little World';
  const id = randomUUID();
  const stamp = now();
  try {
    tx(() => {
      run(
        'INSERT INTO homes (id, name, config_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        name,
        JSON.stringify(DEFAULT_HOME_CONFIG),
        user.id,
        stamp,
        stamp,
      );
      run(
        'INSERT INTO home_members (home_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)',
        id,
        user.id,
        'owner',
        stamp,
      );
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed: home_members.user_id')) {
      throw new ApiError(409, 'You already belong to a home.', 'already_member');
    }
    throw error;
  }
  ensureHomeScaffold(id, user.id);
  logEvent(id, 'home.created', user.id, { name });
  const fresh = userById(user.id);
  if (!fresh) throw new ApiError(500, 'Could not load the home.', 'server_error');
  return buildSessionView(fresh, id);
});

router.add('PATCH', '/api/home', (ctx) => {
  const membership = requireMembership(ctx);
  const input = body(ctx);
  const current = getHome(membership.homeId);
  if (!current) throw new ApiError(404, 'Home not found.', 'not_found');
  const name =
    input.name === undefined ? current.name : str(input.name, 'Home name', { min: 1, max: 40 });
  let homeConfigNext: HomeConfig = current.config;
  if (input.config !== undefined) {
    const validated = validateHomeConfig(input.config);
    if (!validated) throw new ApiError(400, 'That home style is not available.', 'invalid_config');
    homeConfigNext = validated;
  }
  run(
    'UPDATE homes SET name = ?, config_json = ?, updated_at = ? WHERE id = ?',
    name,
    JSON.stringify(homeConfigNext),
    now(),
    membership.homeId,
  );
  logEvent(membership.homeId, 'home.updated', requireUser(ctx).id, { name });
  const home = getHome(membership.homeId) as HomeView;
  hub.broadcast(membership.homeId, { t: 'home', home });
  return { home };
});

router.add('GET', '/api/home/invitations', (ctx) => {
  const membership = requireMembership(ctx);
  const rows = all<{ token_hash: string; created_at: number; expires_at: number }>(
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

router.add('POST', '/api/home/invitations', (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  if (membership.partnerId) {
    throw new ApiError(409, 'This home already belongs to two people.', 'home_full');
  }
  const stamp = now();
  const expiresAt = stamp + config.inviteTtlHours * 3600_000;
  const token = newToken();
  run(
    `INSERT INTO invitations (token_hash, home_id, created_by, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    sha256(token),
    membership.homeId,
    user.id,
    stamp,
    expiresAt,
  );
  logEvent(membership.homeId, 'invitation.created', user.id, { expiresAt });
  return {
    token,
    url: `${publicOrigin(originOf(ctx.req))}/join/${token}`,
    expiresAt,
  };
});

router.add('DELETE', '/api/home/invitations/:token', (ctx) => {
  const membership = requireMembership(ctx);
  // The invitation list returns the stored token hash (which is not usable as
  // a link). Accept it directly, while still supporting a raw token for API
  // callers that kept the value from creation time.
  const tokenHash = /^[a-f0-9]{64}$/.test(ctx.params.token)
    ? ctx.params.token
    : sha256(ctx.params.token);
  const result = run(
    'UPDATE invitations SET revoked_at = ? WHERE token_hash = ? AND home_id = ? AND accepted_at IS NULL',
    now(),
    tokenHash,
    membership.homeId,
  );
  if (!result.changes) throw new ApiError(404, 'That invitation is no longer active.', 'not_found');
  return { ok: true };
});

router.add('GET', '/api/invitations/:token', (ctx) => {
  const row = one<{
    home_id: string;
    expires_at: number;
    accepted_at: number | null;
    revoked_at: number | null;
    inviter: string;
    home_name: string;
    seats: number;
  }>(
    `SELECT i.home_id, i.expires_at, i.accepted_at, i.revoked_at,
            u.display_name AS inviter, h.name AS home_name,
            (SELECT COUNT(*) FROM home_members m WHERE m.home_id = i.home_id) AS seats
     FROM invitations i
     JOIN users u ON u.id = i.created_by
     JOIN homes h ON h.id = i.home_id
     WHERE i.token_hash = ?`,
    sha256(ctx.params.token),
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

router.add('POST', '/api/invitations/:token/accept', (ctx) => {
  const user = requireUser(ctx);
  if (ctx.membership) throw new ApiError(409, 'You already belong to a home.', 'already_member');
  const tokenHash = sha256(ctx.params.token);
  const invite = one<{
    home_id: string;
    created_by: string;
    expires_at: number;
    accepted_at: number | null;
    revoked_at: number | null;
    inviter: string;
    home_name: string;
  }>(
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
  if (invite.created_by === user.id) {
    throw new ApiError(400, 'You cannot join your own home.', 'self_join');
  }
  const stamp = now();
  try {
    tx(() => {
      const seats = one<{ c: number }>(
        'SELECT COUNT(*) AS c FROM home_members WHERE home_id = ?',
        invite.home_id,
      );
      if ((seats?.c ?? 0) >= 2) throw new ApiError(409, 'That home is already full.', 'home_full');
      run(
        'INSERT INTO home_members (home_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)',
        invite.home_id,
        user.id,
        'partner',
        stamp,
      );
      run(
        'UPDATE invitations SET accepted_at = ?, accepted_by = ? WHERE token_hash = ?',
        stamp,
        user.id,
        tokenHash,
      );
      run(
        `UPDATE member_state SET updated_at = ? WHERE home_id = ? AND user_id = ?`,
        stamp,
        invite.home_id,
        invite.created_by,
      );
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const message = error instanceof Error ? error.message : '';
    if (message.includes('home_full')) {
      throw new ApiError(409, 'That home is already full.', 'home_full');
    }
    if (message.includes('UNIQUE constraint failed: home_members.user_id')) {
      throw new ApiError(409, 'You already belong to a home.', 'already_member');
    }
    throw error;
  }
  ensureHomeScaffold(invite.home_id, user.id);
  logEvent(invite.home_id, 'home.joined', user.id, { displayName: user.displayName });
  hub.broadcast(invite.home_id, { t: 'home', home: getHome(invite.home_id) as HomeView });
  const fresh = userById(user.id);
  if (!fresh) throw new ApiError(500, 'Could not join the home.', 'server_error');
  return buildSessionView(fresh, invite.home_id);
});

/* ------------------------------------------------------------------ */
/* Character + wardrobe                                                */
/* ------------------------------------------------------------------ */

router.add('PUT', '/api/character', (ctx) => {
  const user = requireUser(ctx);
  const input = body(ctx);
  const name = str(input.name, 'Character name', { min: 1, max: 24 });
  const appearance = validateAppearance(input.appearance);
  if (!appearance) throw new ApiError(400, 'That appearance is not available.', 'invalid_appearance');
  run(
    `INSERT INTO characters (user_id, name, appearance_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET name = excluded.name,
       appearance_json = excluded.appearance_json, updated_at = excluded.updated_at`,
    user.id,
    name,
    JSON.stringify(appearance),
    now(),
  );
  const row = one<{ user_id: string; name: string; appearance_json: string; updated_at: number }>(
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
    hub.broadcast(ctx.membership.homeId, { t: 'character', userId: user.id, character });
    logEvent(ctx.membership.homeId, 'character.updated', user.id, { name });
  }
  return { character };
});

router.add('GET', '/api/outfits', (ctx) => {
  const user = requireUser(ctx);
  const rows = all<{ id: string; name: string; appearance_json: string; created_at: number }>(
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

router.add('POST', '/api/outfits', (ctx) => {
  const user = requireUser(ctx);
  const input = body(ctx);
  const name = str(input.name, 'Outfit name', { min: 1, max: 30 });
  const character = one<{ appearance_json: string }>(
    'SELECT appearance_json FROM characters WHERE user_id = ?',
    user.id,
  );
  if (!character) throw new ApiError(409, 'Create your character first.', 'no_character');
  const count = one<{ c: number }>('SELECT COUNT(*) AS c FROM outfits WHERE user_id = ?', user.id);
  if ((count?.c ?? 0) >= 20) {
    throw new ApiError(409, 'You have saved 20 outfits — remove one to save another.', 'outfit_limit');
  }
  const id = randomUUID();
  run(
    'INSERT INTO outfits (id, user_id, name, appearance_json, created_at) VALUES (?, ?, ?, ?, ?)',
    id,
    user.id,
    name,
    character.appearance_json,
    now(),
  );
  return {
    outfit: {
      id,
      name,
      appearance: parseJson<Appearance>(character.appearance_json, DEFAULT_APPEARANCE),
      createdAt: now(),
    },
  };
});

router.add('POST', '/api/outfits/:id/wear', (ctx) => {
  const user = requireUser(ctx);
  const outfit = one<{ appearance_json: string; name: string }>(
    'SELECT appearance_json, name FROM outfits WHERE id = ? AND user_id = ?',
    ctx.params.id,
    user.id,
  );
  if (!outfit) throw new ApiError(404, 'Outfit not found.', 'not_found');
  const appearance = validateAppearance(parseJson(outfit.appearance_json, DEFAULT_APPEARANCE));
  if (!appearance) throw new ApiError(400, 'That outfit is damaged.', 'invalid_appearance');
  run(
    `INSERT INTO characters (user_id, name, appearance_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET appearance_json = excluded.appearance_json,
       updated_at = excluded.updated_at`,
    user.id,
    user.displayName,
    JSON.stringify(appearance),
    now(),
  );
  const existing = one<{ name: string }>('SELECT name FROM characters WHERE user_id = ?', user.id);
  const character = {
    userId: user.id,
    name: existing?.name ?? user.displayName,
    appearance,
    updatedAt: now(),
  };
  if (ctx.membership) hub.broadcast(ctx.membership.homeId, { t: 'character', userId: user.id, character });
  return { character };
});

router.add('DELETE', '/api/outfits/:id', (ctx) => {
  const user = requireUser(ctx);
  const result = run('DELETE FROM outfits WHERE id = ? AND user_id = ?', ctx.params.id, user.id);
  if (!result.changes) throw new ApiError(404, 'Outfit not found.', 'not_found');
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Shared state                                                        */
/* ------------------------------------------------------------------ */

router.add('POST', '/api/state', (ctx) => {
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
  const previous = one<{ room: string; nav: string; revision: number }>(
    'SELECT room, nav, revision FROM member_state WHERE home_id = ? AND user_id = ?',
    membership.homeId,
    user.id,
  );
  const revision = (previous?.revision ?? 0) + 1;
  run(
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
    now(),
  );
  if (previous && previous.room !== node.room) {
    logEvent(membership.homeId, 'room.enter', user.id, { room: node.room, nav });
  }
  const state = {
    room: node.room,
    nav,
    pose,
    revision,
    updatedAt: now(),
  };
  hub.notifyState(membership.homeId, user.id, state);
  return { state };
});

router.add('POST', '/api/mood', (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  if (input.mood === null) {
    run(
      'DELETE FROM member_moods WHERE home_id = ? AND user_id = ?',
      membership.homeId,
      user.id,
    );
    hub.broadcast(membership.homeId, { t: 'mood', userId: user.id, mood: null });
    return { mood: null };
  }
  const mood = str(input.mood, 'Mood', { max: 20 });
  if (!MOOD_KEYS.includes(mood as MoodKey)) {
    throw new ApiError(400, 'That mood is not available.', 'invalid_mood');
  }
  const note = optionalStr(input.note, 120);
  const visibility: Visibility = input.visibility === 'private' ? 'private' : 'shared';
  const stamp = now();
  run(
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
  hub.broadcast(membership.homeId, { t: 'mood', userId: user.id, mood: view });
  return { mood: view };
});

router.add('POST', '/api/activity', (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  if (input.key === null) {
    run(
      'DELETE FROM member_activity WHERE home_id = ? AND user_id = ?',
      membership.homeId,
      user.id,
    );
    hub.broadcast(membership.homeId, { t: 'activity', userId: user.id, activity: null });
    return { activity: null };
  }
  const key = str(input.key, 'Activity', { max: 20 }) as ActivityKey;
  if (!ACTIVITY_KEYS.includes(key)) {
    throw new ApiError(400, 'That activity is not available.', 'invalid_activity');
  }
  const label = key === 'custom' ? (optionalStr(input.label, 40) ?? 'Something of my own') : optionalStr(input.label, 60);
  const minutesRaw = input.minutes;
  const minutes =
    typeof minutesRaw === 'number' && Number.isFinite(minutesRaw)
      ? Math.max(5, Math.min(1440, Math.round(minutesRaw)))
      : null;
  const visibility: Visibility = input.visibility === 'private' ? 'private' : 'shared';
  const startedAt = now();
  run(
    `INSERT INTO member_activity (home_id, user_id, activity_key, label, minutes, visibility, started_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(home_id, user_id) DO UPDATE SET activity_key = excluded.activity_key,
       label = excluded.label, minutes = excluded.minutes, visibility = excluded.visibility,
       started_at = excluded.started_at`,
    membership.homeId,
    user.id,
    key,
    label,
    minutes,
    visibility,
    startedAt,
  );
  const view = {
    key,
    label,
    minutes,
    visibility,
    startedAt,
    expiresAt: minutes ? startedAt + minutes * 60_000 : null,
  };
  hub.broadcast(membership.homeId, { t: 'activity', userId: user.id, activity: view });
  return { activity: view };
});

/* ------------------------------------------------------------------ */
/* Decoration                                                          */
/* ------------------------------------------------------------------ */

const DECOR_KINDS = ['plant', 'vase', 'candle', 'rug', 'art', 'books', 'basket', 'lamp', 'stool'];

router.add('GET', '/api/decor', (ctx) => {
  const membership = requireMembership(ctx);
  const rows = all<{
    id: string;
    room: string;
    kind: string;
    x: number;
    z: number;
    rotation: number;
    variant: string;
    created_by: string;
  }>(
    'SELECT id, room, kind, x, z, rotation, variant, created_by FROM room_objects WHERE home_id = ? ORDER BY created_at ASC',
    membership.homeId,
  );
  return { decor: rows };
});

router.add('POST', '/api/decor', (ctx) => {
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
  const count = one<{ c: number }>(
    'SELECT COUNT(*) AS c FROM room_objects WHERE home_id = ?',
    membership.homeId,
  );
  if ((count?.c ?? 0) >= 24) {
    throw new ApiError(409, 'The home is full of beautiful things — remove one first.', 'decor_limit');
  }
  const id = randomUUID();
  run(
    `INSERT INTO room_objects (id, home_id, room, kind, x, z, rotation, variant, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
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
  logEvent(membership.homeId, 'decor.changed', user.id, { room, kind });
  const decor = all<{
    id: string;
    room: string;
    kind: string;
    x: number;
    z: number;
    rotation: number;
    variant: string;
    created_by: string;
  }>(
    'SELECT id, room, kind, x, z, rotation, variant, created_by FROM room_objects WHERE home_id = ? ORDER BY created_at ASC',
    membership.homeId,
  );
  hub.broadcast(membership.homeId, { t: 'decor', decor: decor.map(serializeDecor) });
  return { decor: decor.map(serializeDecor) };
});

router.add('DELETE', '/api/decor/:id', (ctx) => {
  const membership = requireMembership(ctx);
  const result = run(
    'DELETE FROM room_objects WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!result.changes) throw new ApiError(404, 'Object not found.', 'not_found');
  const decor = all<{ id: string; room: string; kind: string; x: number; z: number; rotation: number; variant: string; created_by: string }>(
    'SELECT id, room, kind, x, z, rotation, variant, created_by FROM room_objects WHERE home_id = ? ORDER BY created_at ASC',
    membership.homeId,
  );
  hub.broadcast(membership.homeId, { t: 'decor', decor: decor.map(serializeDecor) });
  return { decor: decor.map(serializeDecor) };
});

/* ------------------------------------------------------------------ */
/* Privacy: export, leave, deletion                                    */
/* ------------------------------------------------------------------ */

router.add('GET', '/api/export', (ctx) => {
  const user = requireUser(ctx);
  const membership = ctx.membership;
  const profile = userById(user.id);
  const data: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    profile: profile ? toUserView(profile) : null,
    character: membership
      ? one('SELECT name, appearance_json, updated_at FROM characters WHERE user_id = ?', user.id)
      : null,
    home: membership ? getHome(membership.homeId) : null,
  };
  if (membership) {
    data.members = all(
      `SELECT u.display_name AS name, m.role, m.joined_at FROM home_members m
       JOIN users u ON u.id = m.user_id WHERE m.home_id = ?`,
      membership.homeId,
    );
    data.messages = all(
      `SELECT * FROM messages WHERE home_id = ? ORDER BY created_at ASC`,
      membership.homeId,
    );
    data.voiceMessages = all(
      `SELECT id, message_id, duration_ms, mime, size_bytes, created_at
       FROM voice_messages WHERE home_id = ?`,
      membership.homeId,
    );
    data.memories = all(
      'SELECT * FROM memories WHERE home_id = ? ORDER BY created_at ASC',
      membership.homeId,
    );
    data.wishlist = all(
      'SELECT * FROM wishlist_items WHERE home_id = ? ORDER BY created_at ASC',
      membership.homeId,
    );
    data.rituals = all('SELECT * FROM rituals WHERE home_id = ? ORDER BY created_at ASC', membership.homeId);
    data.gifts = all('SELECT * FROM gifts WHERE home_id = ? ORDER BY created_at ASC', membership.homeId);
    data.decor = all('SELECT * FROM room_objects WHERE home_id = ?', membership.homeId);
  }
  ctx.res.setHeader('Content-Disposition', 'attachment; filename="bayn-export.json"');
  return data;
});

router.add('POST', '/api/home/leave', (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  if (input.confirm !== 'LEAVE') {
    throw new ApiError(400, 'Confirm leaving your home.', 'confirmation_required');
  }
  const files = tx(() => {
    // These rows are scoped to a membership, not just to a user. Remove them
    // before the seat is freed so a later rejoin never resurrects old mood,
    // room, presence or read state.
    for (const table of [
      'member_state',
      'member_presence',
      'member_activity',
      'member_moods',
      'read_states',
    ]) {
      run(`DELETE FROM ${table} WHERE home_id = ? AND user_id = ?`, membership.homeId, user.id);
    }
    run('DELETE FROM home_members WHERE home_id = ? AND user_id = ?', membership.homeId, user.id);
    const remaining = one<{ c: number }>(
      'SELECT COUNT(*) AS c FROM home_members WHERE home_id = ?',
      membership.homeId,
    );
    if ((remaining?.c ?? 0) === 0) {
      return deleteHomeRows(membership.homeId);
    }
    return [];
  });
  for (const file of files) deleteVoiceFile(file);
  const homeAfter = getHome(membership.homeId);
  if (homeAfter) hub.broadcast(membership.homeId, { t: 'home', home: homeAfter });
  hub.closeUser(user.id);
  const fresh = userById(user.id);
  if (!fresh) throw new ApiError(500, 'Could not load your account.', 'server_error');
  return buildSessionView(fresh, null);
});

router.add('DELETE', '/api/account', async (ctx) => {
  const user = requireUser(ctx);
  const input = body(ctx);
  if (input.confirm !== 'DELETE') {
    throw new ApiError(400, 'Confirm account deletion.', 'confirmation_required');
  }
  const password = str(input.password, 'Password', { min: 1, max: 200 });
  const row = one<UserRow>('SELECT * FROM users WHERE id = ?', user.id);
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw new ApiError(403, 'Password is incorrect.', 'invalid_credentials');
  }
  const files = deleteAccountCompletely(user.id);
  for (const file of files) deleteVoiceFile(file);
  hub.closeUser(user.id);
  ctx.res.setHeader('Set-Cookie', clearSessionCookie());
  return { ok: true };
});

export type { Locale };
