// Shared domain types for BAYN. Imported by the client, the server and tests.
// Keeping one vocabulary prevents drift between durable state, the realtime
// channel and the rendered world.

export type Locale = 'en' | 'ar' | 'de';

export type RoomId = 'living' | 'kitchen' | 'bedroom' | 'balcony';

export type PoseKey =
  | 'idle'
  | 'stand'
  | 'walk'
  | 'sit'
  | 'read'
  | 'relax'
  | 'cook'
  | 'sleep'
  | 'greet'
  | 'wave'
  | 'react'
  | 'celebrate'
  | 'affection'
  | 'receive';

export type MoodKey =
  | 'happy'
  | 'calm'
  | 'excited'
  | 'tired'
  | 'missing'
  | 'distracted'
  | 'overwhelmed'
  | 'quiet';

export type ActivityKey =
  | 'studying'
  | 'working'
  | 'reading'
  | 'gaming'
  | 'relaxing'
  | 'cooking'
  | 'watching'
  | 'sleeping'
  | 'break'
  | 'dnd'
  | 'custom';

export type PresenceStatus = 'online' | 'idle' | 'away' | 'offline';

export type Visibility = 'shared' | 'private';

export type InteractionId =
  | 'sit'
  | 'stand'
  | 'note'
  | 'gift'
  | 'memories'
  | 'lamp'
  | 'window'
  | 'coffee'
  | 'tea'
  | 'cook'
  | 'rest'
  | 'sleep'
  | 'read'
  | 'music'
  | 'water'
  | 'open'
  | 'affection'
  | 'relax';

/* ------------------------------------------------------------------ */
/* Character appearance                                                */
/* ------------------------------------------------------------------ */

export type FaceShape = 'oval' | 'heart' | 'round';
export type HairStyle = 'long-waves' | 'straight-long' | 'bob' | 'short' | 'bun' | 'curly' | 'braid';
export type EyeShape = 'almond' | 'round' | 'wide';
export type BrowShape = 'soft' | 'straight' | 'arched';
export type MouthShape = 'soft' | 'smile' | 'full';
export type TopStyle = 'sweater' | 'shirt' | 'tee' | 'blouse' | 'hoodie';
export type SleeveStyle = 'long' | 'short' | 'sleeveless';
export type BottomStyle = 'trousers' | 'jeans' | 'skirt' | 'lounge';
export type ShoeStyle = 'sneakers' | 'loafers' | 'slippers' | 'boots';
export type GlassesStyle = 'none' | 'round' | 'square' | 'thin';
export type AccessoryStyle = 'none' | 'necklace' | 'scarf' | 'earrings' | 'tote';
export type BuildStyle = 'slim' | 'soft' | 'athletic';

export interface Appearance {
  v: 1;
  height: number; // 0.94 .. 1.06
  build: BuildStyle;
  face: FaceShape;
  skin: string; // palette id
  hairStyle: HairStyle;
  hairColor: string; // palette id
  eyeShape: EyeShape;
  eyeColor: string; // palette id
  brows: BrowShape;
  mouth: MouthShape;
  topStyle: TopStyle;
  topColor: string;
  sleeve: SleeveStyle;
  bottomStyle: BottomStyle;
  bottomColor: string;
  shoes: ShoeStyle;
  shoeColor: string;
  glasses: GlassesStyle;
  accessory: AccessoryStyle;
  accessoryColor: string;
}

export interface CharacterView {
  userId: string;
  name: string;
  appearance: Appearance;
  updatedAt: number;
}

export interface OutfitView {
  id: string;
  name: string;
  appearance: Appearance;
  createdAt: number;
}

/* ------------------------------------------------------------------ */
/* Presence / mood / activity                                          */
/* ------------------------------------------------------------------ */

export interface MoodView {
  mood: MoodKey;
  note: string | null;
  visibility: Visibility;
  updatedAt: number;
}

export interface ActivityView {
  key: ActivityKey;
  label: string | null;
  minutes: number | null;
  visibility: Visibility;
  startedAt: number;
  /** Server-computed expiry. The activity is inactive once this passes. */
  expiresAt: number | null;
}

export interface MemberState {
  room: RoomId;
  nav: string;
  pose: PoseKey;
  revision: number;
  updatedAt: number;
  /** true when the owner keeps their in-world position private */
  hidden?: boolean;
}

export interface PresenceView {
  status: PresenceStatus;
  lastSeenAt: number | null;
  lastActiveAt: number | null;
}

export interface MemberView {
  id: string;
  displayName: string;
  joinedAt: number;
  character: CharacterView | null;
  mood: MoodView | null;
  activity: ActivityView | null;
  state: MemberState;
  presence: PresenceView;
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

export interface HomeConfig {
  sofaFabric: string;
  wallTone: string;
  rug: string;
  lamp: 'warm' | 'soft' | 'cool';
  plants: string;
  bedding: string;
  balcony: string;
  art: string;
}

export interface HomeView {
  id: string;
  name: string;
  config: HomeConfig;
  createdAt: number;
}

export interface NotificationSettings {
  ambientBubbles: boolean;
  sounds: boolean;
}

export interface PrivacySettings {
  shareActivity: boolean;
  shareMood: boolean;
  shareVirtualRoom: boolean;
}

export interface UserSettings {
  notifications: NotificationSettings;
  privacy: PrivacySettings;
  reducedMotion: 'system' | 'always' | 'never';
}

export interface UserView {
  id: string;
  email: string;
  displayName: string;
  locale: Locale;
  settings: UserSettings;
  createdAt: number;
}

export interface SessionView {
  user: UserView;
  home: HomeView | null;
  me: MemberView;
  partner: MemberView | null;
  unread: number;
  serverTime: number;
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

export type MessageKind = 'text' | 'voice' | 'system';

export interface ReactionView {
  emoji: string;
  userIds: string[];
}

export interface VoiceView {
  id: string;
  durationMs: number;
  peaks: number[];
  mime: string;
  sizeBytes: number;
}

export interface MessageView {
  id: string;
  senderId: string;
  kind: MessageKind;
  body: string | null;
  clientId: string | null;
  createdAt: number;
  deletedAt: number | null;
  reactions: ReactionView[];
  voice: VoiceView | null;
}

/**
 * Deterministic conversation page. `nextCursor` is an opaque compound
 * (created_at, id) cursor; timestamps alone are not a stable boundary.
 */
export interface MessagePage {
  messages: MessageView[];
  hasMore: boolean;
  nextCursor: string | null;
}

/* ------------------------------------------------------------------ */
/* Shared things                                                       */
/* ------------------------------------------------------------------ */

export type GiftKind = 'note' | 'flower' | 'giftbox' | 'book' | 'coffee' | 'object';

export interface GiftView {
  id: string;
  fromId: string;
  toId: string;
  kind: GiftKind;
  note: string | null;
  room: RoomId;
  nav: string;
  createdAt: number;
  openedAt: number | null;
}

export interface MemoryView {
  id: string;
  title: string;
  body: string | null;
  room: RoomId | null;
  createdBy: string;
  createdAt: number;
  messageId: string | null;
}

export type WishStatus = 'open' | 'done' | 'archived';
export type WishCategory = 'place' | 'food' | 'film' | 'activity' | 'book' | 'travel' | 'dream';

export interface WishView {
  id: string;
  title: string;
  category: WishCategory;
  notes: string | null;
  status: WishStatus;
  createdBy: string;
  createdAt: number;
  completedAt: number | null;
}

export type RitualKind = 'question' | 'morning' | 'evening' | 'gratitude' | 'weekly';

export interface RitualEntry {
  userId: string;
  text: string;
  at: number;
}

export interface RitualView {
  id: string;
  kind: RitualKind;
  periodKey: string;
  prompt: string;
  entries: RitualEntry[];
  createdAt: number;
}

export interface DecorView {
  id: string;
  room: RoomId;
  kind: string;
  x: number;
  z: number;
  rotation: number;
  variant: string;
  createdBy: string;
}

export interface HomeObjectView {
  id: string;
  room: RoomId;
  kind: string;
  x: number;
  z: number;
  rotation: number;
  variant: string;
}

/* ------------------------------------------------------------------ */
/* Realtime protocol                                                   */
/* ------------------------------------------------------------------ */

export interface PresenceUpdate extends PresenceView {
  userId: string;
}

export type ServerEvent =
  | { t: 'hello'; serverTime: number; presence: PresenceUpdate[] }
  /** A complete presence snapshot; members absent from it are offline. */
  | { t: 'presence:sync'; members: PresenceUpdate[] }
  | { t: 'presence'; userId: string; presence: PresenceView; state?: MemberState }
  | { t: 'state'; userId: string; state: MemberState }
  | { t: 'mood'; userId: string; mood: MoodView | null }
  | { t: 'activity'; userId: string; activity: ActivityView | null }
  | { t: 'character'; userId: string; character: CharacterView }
  | { t: 'message'; message: MessageView }
  | { t: 'message:update'; message: MessageView }
  | { t: 'message:delete'; id: string }
  | { t: 'read'; userId: string; at: number }
  | { t: 'typing'; userId: string; at: number }
  | { t: 'gift'; gift: GiftView }
  | { t: 'gift:open'; id: string; openedAt: number }
  | { t: 'memory'; memory: MemoryView; deleted?: boolean }
  | { t: 'wish'; item: WishView; deleted?: boolean }
  | { t: 'ritual'; ritual: RitualView }
  | { t: 'decor'; decor: DecorView[] }
  | { t: 'home'; home: HomeView }
  | { t: 'error'; message: string };

export type ClientEvent =
  | { t: 'ping'; active: boolean; visible: boolean }
  | { t: 'visibility'; visible: boolean }
  | { t: 'typing' };

/* ------------------------------------------------------------------ */
/* API envelope                                                        */
/* ------------------------------------------------------------------ */

export interface ApiErrorBody {
  error: string;
  code?: string;
  details?: unknown;
}
