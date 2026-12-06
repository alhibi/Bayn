import type { D1Database } from '@cloudflare/workers-types';
import type {
  ActivityKey,
  ActivityView,
  Appearance,
  CharacterView,
  DecorView,
  GiftView,
  HomeConfig,
  HomeView,
  MemberState,
  MemberView,
  MemoryView,
  MessageView,
  MoodKey,
  MoodView,
  PresenceView,
  ReactionView,
  RitualEntry,
  RitualView,
  SessionView,
  UserSettings,
  UserView,
  Visibility,
  WishView,
} from '../shared/types';
import { DEFAULT_APPEARANCE, validateAppearance } from '../shared/appearance';
import { DEFAULT_HOME_CONFIG, validateHomeConfig } from '../shared/world';
import { all, one, parseJson, placeholders } from './db';

export const DEFAULT_SETTINGS: UserSettings = {
  notifications: { ambientBubbles: true, sounds: false },
  privacy: { shareActivity: true, shareMood: true, shareVirtualRoom: true },
  reducedMotion: 'system',
};

export function parseSettings(raw: string | null | undefined): UserSettings {
  const stored = parseJson<Partial<UserSettings>>(raw, {});
  return {
    notifications: { ...DEFAULT_SETTINGS.notifications, ...(stored.notifications ?? {}) },
    privacy: { ...DEFAULT_SETTINGS.privacy, ...(stored.privacy ?? {}) },
    reducedMotion: stored.reducedMotion ?? DEFAULT_SETTINGS.reducedMotion,
  };
}

export function homeConfig(raw: string | null | undefined): HomeConfig {
  return validateHomeConfig(parseJson<unknown>(raw, DEFAULT_HOME_CONFIG)) ?? DEFAULT_HOME_CONFIG;
}

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  locale: string;
  settings_json: string;
  created_at: number;
}

export function toUserView(row: UserRow): UserView {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    locale: row.locale === 'ar' ? 'ar' : row.locale === 'de' ? 'de' : 'en',
    settings: parseSettings(row.settings_json),
    createdAt: row.created_at,
  };
}

export async function userById(db: D1Database, id: string): Promise<UserRow | null> {
  return one<UserRow>(
    db,
    `SELECT u.id, u.email, u.display_name, u.settings_json, u.created_at,
            COALESCE(l.locale, u.locale) AS locale
     FROM users u LEFT JOIN user_locales l ON l.user_id = u.id
     WHERE u.id = ?`,
    id,
  );
}

export async function getHome(db: D1Database, homeId: string): Promise<HomeView | null> {
  const row = await one<{ id: string; name: string; config_json: string; created_at: number }>(
    db,
    'SELECT id, name, config_json, created_at FROM homes WHERE id = ?',
    homeId,
  );
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    config: homeConfig(row.config_json),
    createdAt: row.created_at,
  };
}

export async function getCharacter(db: D1Database, userId: string): Promise<CharacterView | null> {
  const row = await one<{
    user_id: string;
    name: string;
    appearance_json: string;
    updated_at: number;
  }>(db, 'SELECT user_id, name, appearance_json, updated_at FROM characters WHERE user_id = ?', userId);
  if (!row) return null;
  const appearance = validateAppearance(parseJson<Appearance>(row.appearance_json, DEFAULT_APPEARANCE));
  if (!appearance) return null;
  return { userId: row.user_id, name: row.name, appearance, updatedAt: row.updated_at };
}

export async function getMood(
  db: D1Database,
  homeId: string,
  userId: string,
): Promise<MoodView | null> {
  const row = await one<{
    mood: string;
    note: string | null;
    visibility: Visibility;
    updated_at: number;
  }>(
    db,
    'SELECT mood, note, visibility, updated_at FROM member_moods WHERE home_id = ? AND user_id = ?',
    homeId,
    userId,
  );
  if (!row) return null;
  return {
    mood: row.mood as MoodKey,
    note: row.note,
    visibility: row.visibility,
    updatedAt: row.updated_at,
  };
}

export async function getActivity(
  db: D1Database,
  homeId: string,
  userId: string,
  at = Date.now(),
): Promise<ActivityView | null> {
  const row = await one<{
    activity_key: string;
    label: string | null;
    minutes: number | null;
    visibility: Visibility;
    started_at: number;
    expires_at: number | null;
  }>(
    db,
    `SELECT activity_key, label, minutes, visibility, started_at, expires_at
     FROM member_activity WHERE home_id = ? AND user_id = ?`,
    homeId,
    userId,
  );
  if (!row) return null;
  // Expiry is server time. A device clock cannot extend or resurrect a state.
  if (row.expires_at !== null && row.expires_at <= at) return null;
  return {
    key: row.activity_key as ActivityKey,
    label: row.label,
    minutes: row.minutes,
    visibility: row.visibility,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
  };
}

const DEFAULT_STATE: MemberState = {
  room: 'living',
  nav: 'l.entry',
  pose: 'idle',
  revision: 0,
  updatedAt: 0,
};

export async function getMemberState(
  db: D1Database,
  homeId: string,
  userId: string,
): Promise<MemberState> {
  const row = await one<{
    room: MemberState['room'];
    nav: string;
    pose: MemberState['pose'];
    revision: number;
    updated_at: number;
  }>(
    db,
    'SELECT room, nav, pose, revision, updated_at FROM member_state WHERE home_id = ? AND user_id = ?',
    homeId,
    userId,
  );
  if (!row) return DEFAULT_STATE;
  return {
    room: row.room,
    nav: row.nav,
    pose: row.pose,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

/**
 * The live presence snapshot arrives over the realtime socket. D1 is the
 * durable fallback for last-seen and for the initial page load.
 */
export async function presenceFor(
  db: D1Database,
  homeId: string,
  userId: string,
  viewerId: string,
): Promise<PresenceView> {
  if (userId === viewerId) {
    return { status: 'online', lastSeenAt: Date.now(), lastActiveAt: Date.now() };
  }
  const row = await one<{ last_seen_at: number | null; last_active_at: number | null }>(
    db,
    'SELECT last_seen_at, last_active_at FROM member_presence WHERE home_id = ? AND user_id = ?',
    homeId,
    userId,
  );
  return {
    status: 'offline',
    lastSeenAt: row?.last_seen_at ?? null,
    lastActiveAt: row?.last_active_at ?? null,
  };
}

export async function memberJoinedAt(
  db: D1Database,
  homeId: string,
  userId: string,
): Promise<number> {
  const row = await one<{ joined_at: number }>(
    db,
    'SELECT joined_at FROM home_members WHERE home_id = ? AND user_id = ?',
    homeId,
    userId,
  );
  return row?.joined_at ?? Date.now();
}

export async function memberView(
  db: D1Database,
  homeId: string,
  userId: string,
  viewerId: string,
  joinedAt: number,
): Promise<MemberView> {
  const user = await userById(db, userId);
  const isSelf = userId === viewerId;
  const settings = parseSettings(user?.settings_json);
  const mood = await getMood(db, homeId, userId);
  const activity = await getActivity(db, homeId, userId);
  const state = await getMemberState(db, homeId, userId);
  const presence = await presenceFor(db, homeId, userId, viewerId);

  return {
    id: userId,
    displayName: user?.display_name ?? 'Someone',
    joinedAt,
    character: await getCharacter(db, userId),
    mood: isSelf || mood?.visibility === 'shared' ? mood : null,
    activity:
      isSelf || (settings.privacy.shareActivity && activity?.visibility === 'shared')
        ? activity
        : null,
    state: isSelf || settings.privacy.shareVirtualRoom ? state : { ...DEFAULT_STATE, hidden: true },
    presence,
  };
}

export async function buildSessionView(
  db: D1Database,
  user: UserRow,
  homeId: string | null,
): Promise<SessionView> {
  const view = toUserView(user);
  if (!homeId) {
    return {
      user: view,
      home: null,
      me: {
        id: user.id,
        displayName: user.display_name,
        joinedAt: user.created_at,
        character: await getCharacter(db, user.id),
        mood: null,
        activity: null,
        state: DEFAULT_STATE,
        presence: { status: 'online', lastSeenAt: null, lastActiveAt: Date.now() },
      },
      partner: null,
      unread: 0,
      serverTime: Date.now(),
    };
  }

  const home = await getHome(db, homeId);
  const members = await all<{ user_id: string; joined_at: number }>(
    db,
    'SELECT user_id, joined_at FROM home_members WHERE home_id = ? ORDER BY joined_at ASC',
    homeId,
  );
  const partnerRow = members.find((member) => member.user_id !== user.id);
  const me = await memberView(db, homeId, user.id, user.id, await memberJoinedAt(db, homeId, user.id));
  const partner = partnerRow
    ? await memberView(db, homeId, partnerRow.user_id, user.id, partnerRow.joined_at)
    : null;
  const read = await one<{ last_read_at: number }>(
    db,
    'SELECT last_read_at FROM read_states WHERE home_id = ? AND user_id = ?',
    homeId,
    user.id,
  );
  const unread =
    (
      await one<{ c: number }>(
        db,
        'SELECT COUNT(*) AS c FROM messages WHERE home_id = ? AND sender_id != ? AND created_at > ?',
        homeId,
        user.id,
        read?.last_read_at ?? 0,
      )
    )?.c ?? 0;

  return {
    user: view,
    home,
    me,
    partner,
    unread,
    serverTime: Date.now(),
  };
}

interface MessageRow {
  id: string;
  sender_id: string;
  kind: MessageView['kind'];
  body: string | null;
  client_id: string | null;
  created_at: number;
  deleted_at: number | null;
}

interface VoiceRow {
  message_id: string;
  id: string;
  duration_ms: number;
  peaks_json: string;
  mime: string;
  size_bytes: number;
}

function serializeMessageRow(
  row: MessageRow,
  reactions: ReactionView[],
  voice: VoiceRow | null,
): MessageView {
  return {
    id: row.id,
    senderId: row.sender_id,
    kind: row.kind,
    body: row.deleted_at ? null : row.body,
    clientId: row.client_id,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
    reactions,
    voice:
      voice && !row.deleted_at
        ? {
            id: voice.id,
            durationMs: voice.duration_ms,
            peaks: parseJson<number[]>(voice.peaks_json, []),
            mime: voice.mime,
            sizeBytes: voice.size_bytes,
          }
        : null,
  };
}

/**
 * Hydrate a conversation page with a bounded query plan instead of one
 * reaction and one voice query per message. Pages are capped at 60 rows, so a
 * single IN (...) pair per 50-row chunk stays far below D1's bind limit.
 */
export async function hydrateMessages(
  db: D1Database,
  rows: MessageRow[],
): Promise<MessageView[]> {
  if (!rows.length) return [];
  const reactions = new Map<string, ReactionView[]>();
  const voices = new Map<string, VoiceRow>();
  for (let index = 0; index < rows.length; index += 50) {
    const ids = rows.slice(index, index + 50).map((row) => row.id);
    const marks = placeholders(ids.length);
    const [reactionRows, voiceRows] = await Promise.all([
      all<{ message_id: string; emoji: string; user_id: string }>(
        db,
        `SELECT message_id, emoji, user_id FROM message_reactions
         WHERE message_id IN (${marks}) ORDER BY created_at ASC`,
        ...ids,
      ),
      all<VoiceRow>(
        db,
        `SELECT message_id, id, duration_ms, peaks_json, mime, size_bytes
         FROM voice_messages WHERE message_id IN (${marks})`,
        ...ids,
      ),
    ]);
    for (const reaction of reactionRows) {
      const list = reactions.get(reaction.message_id) ?? [];
      const existing = list.find((entry) => entry.emoji === reaction.emoji);
      if (existing) existing.userIds.push(reaction.user_id);
      else list.push({ emoji: reaction.emoji, userIds: [reaction.user_id] });
      reactions.set(reaction.message_id, list);
    }
    for (const voice of voiceRows) voices.set(voice.message_id, voice);
  }
  return rows.map((row) =>
    serializeMessageRow(row, reactions.get(row.id) ?? [], voices.get(row.id) ?? null),
  );
}

export async function serializeMessage(db: D1Database, row: MessageRow): Promise<MessageView> {
  const [view] = await hydrateMessages(db, [row]);
  return view;
}

export async function getMessage(db: D1Database, messageId: string): Promise<MessageView | null> {
  const row = await one<MessageRow>(db, 'SELECT * FROM messages WHERE id = ?', messageId);
  return row ? serializeMessage(db, row) : null;
}

export function serializeGift(row: {
  id: string;
  from_user: string;
  to_user: string;
  kind: string;
  note: string | null;
  room: string;
  nav: string;
  created_at: number;
  opened_at: number | null;
}): GiftView {
  return {
    id: row.id,
    fromId: row.from_user,
    toId: row.to_user,
    kind: row.kind as GiftView['kind'],
    note: row.note,
    room: row.room as GiftView['room'],
    nav: row.nav,
    createdAt: row.created_at,
    openedAt: row.opened_at,
  };
}

export function serializeMemory(row: {
  id: string;
  title: string;
  body: string | null;
  room: string | null;
  created_by: string;
  message_id: string | null;
  created_at: number;
}): MemoryView {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    room: row.room as MemoryView['room'],
    createdBy: row.created_by,
    messageId: row.message_id,
    createdAt: row.created_at,
  };
}

export function serializeWish(row: {
  id: string;
  title: string;
  category: string;
  notes: string | null;
  status: string;
  created_by: string;
  created_at: number;
  completed_at: number | null;
}): WishView {
  return {
    id: row.id,
    title: row.title,
    category: row.category as WishView['category'],
    notes: row.notes,
    status: row.status as WishView['status'],
    createdBy: row.created_by,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

export function serializeRitual(
  row: {
    id: string;
    kind: string;
    period_key: string;
    prompt: string;
    entries_json: string;
    created_at: number;
  },
  entries?: RitualEntry[],
): RitualView {
  return {
    id: row.id,
    kind: row.kind as RitualView['kind'],
    periodKey: row.period_key,
    prompt: row.prompt,
    // `entries_json` is only a legacy uploaded value; normalized rows win.
    entries: entries ?? parseJson<RitualEntry[]>(row.entries_json, []),
    createdAt: row.created_at,
  };
}

export async function ritualEntriesFor(
  db: D1Database,
  ritualIds: string[],
): Promise<Map<string, RitualEntry[]>> {
  const out = new Map<string, RitualEntry[]>();
  if (!ritualIds.length) return out;
  for (let index = 0; index < ritualIds.length; index += 50) {
    const ids = ritualIds.slice(index, index + 50);
    const rows = await all<{ ritual_id: string; user_id: string; text: string; at: number }>(
      db,
      `SELECT ritual_id, user_id, text, at FROM ritual_entries
       WHERE ritual_id IN (${placeholders(ids.length)}) ORDER BY at ASC`,
      ...ids,
    );
    for (const row of rows) {
      const list = out.get(row.ritual_id) ?? [];
      list.push({ userId: row.user_id, text: row.text, at: row.at });
      out.set(row.ritual_id, list);
    }
  }
  return out;
}

export function serializeDecor(row: {
  id: string;
  room: string;
  kind: string;
  x: number;
  z: number;
  rotation: number;
  variant: string;
  created_by: string;
}): DecorView {
  return {
    id: row.id,
    room: row.room as DecorView['room'],
    kind: row.kind,
    x: row.x,
    z: row.z,
    rotation: row.rotation,
    variant: row.variant,
    createdBy: row.created_by,
  };
}

export { DEFAULT_STATE };
