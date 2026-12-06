import type {
  ActivityKey,
  ActivityView,
  Appearance,
  CharacterView,
  HomeConfig,
  HomeView,
  MemberState,
  MemberView,
  MessageView,
  MoodKey,
  MoodView,
  PresenceView,
  ReactionView,
  RitualView,
  SessionView,
  UserSettings,
  UserView,
  Visibility,
  WishView,
  GiftView,
  MemoryView,
  DecorView,
} from '../shared/types';
import { DEFAULT_APPEARANCE, validateAppearance } from '../shared/appearance';
import { DEFAULT_HOME_CONFIG, validateHomeConfig } from '../shared/world';
import { all, one, parseJson } from './db';
import { presenceFor } from './realtime';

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
  const parsed = validateHomeConfig(parseJson<unknown>(raw, DEFAULT_HOME_CONFIG));
  return parsed ?? DEFAULT_HOME_CONFIG;
}

interface UserRow {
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
    locale: row.locale === 'ar' ? 'ar' : 'en',
    settings: parseSettings(row.settings_json),
    createdAt: row.created_at,
  };
}

export function userById(id: string): UserRow | null {
  return one<UserRow>('SELECT * FROM users WHERE id = ?', id);
}

export function getHome(homeId: string): HomeView | null {
  const row = one<{
    id: string;
    name: string;
    config_json: string;
    created_at: number;
  }>('SELECT id, name, config_json, created_at FROM homes WHERE id = ?', homeId);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    config: homeConfig(row.config_json),
    createdAt: row.created_at,
  };
}

export function getCharacter(userId: string): CharacterView | null {
  const row = one<{ user_id: string; name: string; appearance_json: string; updated_at: number }>(
    'SELECT user_id, name, appearance_json, updated_at FROM characters WHERE user_id = ?',
    userId,
  );
  if (!row) return null;
  const appearance = validateAppearance(parseJson<Appearance>(row.appearance_json, DEFAULT_APPEARANCE));
  if (!appearance) return null;
  return { userId: row.user_id, name: row.name, appearance, updatedAt: row.updated_at };
}

export function getMood(homeId: string, userId: string): MoodView | null {
  const row = one<{
    mood: string;
    note: string | null;
    visibility: Visibility;
    updated_at: number;
  }>(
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

export function getActivity(homeId: string, userId: string): ActivityView | null {
  const row = one<{
    activity_key: string;
    label: string | null;
    minutes: number | null;
    visibility: Visibility;
    started_at: number;
  }>(
    `SELECT activity_key, label, minutes, visibility, started_at
     FROM member_activity WHERE home_id = ? AND user_id = ?`,
    homeId,
    userId,
  );
  if (!row) return null;
  return {
    key: row.activity_key as ActivityKey,
    label: row.label,
    minutes: row.minutes,
    visibility: row.visibility,
    startedAt: row.started_at,
    expiresAt: row.minutes ? row.started_at + row.minutes * 60_000 : null,
  };
}

const DEFAULT_STATE: MemberState = {
  room: 'living',
  nav: 'l.entry',
  pose: 'idle',
  revision: 0,
  updatedAt: 0,
};

export function getMemberState(homeId: string, userId: string): MemberState {
  const row = one<{
    room: MemberState['room'];
    nav: string;
    pose: MemberState['pose'];
    revision: number;
    updated_at: number;
  }>(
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

/** The partner's view of a member, with privacy rules applied server side. */
export function memberView(
  homeId: string,
  userId: string,
  viewerId: string,
  joinedAt: number,
): MemberView {
  const user = userById(userId);
  const isSelf = userId === viewerId;
  const settings = parseSettings(user?.settings_json);
  const mood = getMood(homeId, userId);
  const activity = getActivity(homeId, userId);
  const state = getMemberState(homeId, userId);

  const visibleMood = isSelf || mood?.visibility === 'shared' ? mood : null;
  const visibleActivity =
    isSelf || (settings.privacy.shareActivity && activity?.visibility === 'shared')
      ? activity
      : null;
  const shareRoom = isSelf || settings.privacy.shareVirtualRoom;

  return {
    id: userId,
    displayName: user?.display_name ?? 'Someone',
    joinedAt,
    character: getCharacter(userId),
    mood: visibleMood,
    activity: visibleActivity,
    state: shareRoom ? state : { ...DEFAULT_STATE, hidden: true },
    presence: presenceFor(homeId, userId),
  };
}

export function memberJoinedAt(homeId: string, userId: string): number {
  return (
    one<{ joined_at: number }>(
      'SELECT joined_at FROM home_members WHERE home_id = ? AND user_id = ?',
      homeId,
      userId,
    )?.joined_at ?? Date.now()
  );
}

export function buildSessionView(user: UserRow, homeId: string | null): SessionView {
  const view = toUserView(user);
  if (!homeId) {
    return {
      user: view,
      home: null,
      me: {
        id: user.id,
        displayName: user.display_name,
        joinedAt: user.created_at,
        character: getCharacter(user.id),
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
  const home = getHome(homeId);
  const members = all<{ user_id: string; joined_at: number }>(
    'SELECT user_id, joined_at FROM home_members WHERE home_id = ? ORDER BY joined_at ASC',
    homeId,
  );
  const partnerRow = members.find((m) => m.user_id !== user.id);
  const me = memberView(homeId, user.id, user.id, memberJoinedAt(homeId, user.id));
  const partner = partnerRow
    ? memberView(homeId, partnerRow.user_id, user.id, partnerRow.joined_at)
    : null;
  const read = one<{ last_read_at: number }>(
    'SELECT last_read_at FROM read_states WHERE home_id = ? AND user_id = ?',
    homeId,
    user.id,
  );
  const unread =
    one<{ c: number }>(
      'SELECT COUNT(*) AS c FROM messages WHERE home_id = ? AND sender_id != ? AND created_at > ?',
      homeId,
      user.id,
      read?.last_read_at ?? 0,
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
  id: string;
  duration_ms: number;
  peaks_json: string;
  mime: string;
  size_bytes: number;
}

export function serializeMessage(row: MessageRow): MessageView {
  const reactions = new Map<string, ReactionView>();
  for (const reaction of all<{ emoji: string; user_id: string }>(
    'SELECT emoji, user_id FROM message_reactions WHERE message_id = ? ORDER BY created_at ASC',
    row.id,
  )) {
    const existing = reactions.get(reaction.emoji);
    if (existing) existing.userIds.push(reaction.user_id);
    else reactions.set(reaction.emoji, { emoji: reaction.emoji, userIds: [reaction.user_id] });
  }
  const voice = one<VoiceRow>(
    'SELECT id, duration_ms, peaks_json, mime, size_bytes FROM voice_messages WHERE message_id = ?',
    row.id,
  );
  return {
    id: row.id,
    senderId: row.sender_id,
    kind: row.kind,
    body: row.deleted_at ? null : row.body,
    clientId: row.client_id,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
    reactions: [...reactions.values()],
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

export function getMessage(messageId: string): MessageView | null {
  const row = one<MessageRow>('SELECT * FROM messages WHERE id = ?', messageId);
  return row ? serializeMessage(row) : null;
}

export function presenceShape(homeId: string, userId: string): PresenceView {
  return presenceFor(homeId, userId);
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

export function serializeRitual(row: {
  id: string;
  kind: string;
  period_key: string;
  prompt: string;
  entries_json: string;
  created_at: number;
}): RitualView {
  return {
    id: row.id,
    kind: row.kind as RitualView['kind'],
    periodKey: row.period_key,
    prompt: row.prompt,
    entries: parseJson(row.entries_json, []),
    createdAt: row.created_at,
  };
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
