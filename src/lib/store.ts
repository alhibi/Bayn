import { useSyncExternalStore } from 'react';
import type {
  ActivityKey,
  ActivityView,
  MemberView,
  Appearance,
  DecorView,
  GiftKind,
  GiftView,
  HomeConfig,
  Locale,
  MemoryView,
  MessagePage,
  MessageView,
  MoodKey,
  MoodView,
  OutfitView,
  PoseKey,
  PresenceView,
  RitualKind,
  RitualView,
  RoomId,
  ServerEvent,
  SessionView,
  UserSettings,
  Visibility,
  WishCategory,
  WishStatus,
  WishView,
} from '../../shared/types';
import { findPath } from '../../shared/world';
import { api, ApiRequestError, uploadVoice } from './api';
import { outbox, type OutboxMessage } from './outbox';
import { Realtime, type SocketStatus } from './socket';

export type Panel = 'chat' | 'memories' | 'wardrobe' | 'settings' | 'customize' | 'more' | null;

export type SyncCollection =
  | 'messages'
  | 'gifts'
  | 'memories'
  | 'wishes'
  | 'rituals'
  | 'decor'
  | 'outfits';

export type SyncStatus = 'idle' | 'loading' | 'fresh' | 'stale' | 'failed';

export interface SyncEntry {
  status: SyncStatus;
  at: number | null;
  error: string | null;
}

export type SyncState = Record<SyncCollection, SyncEntry>;

const SYNC_COLLECTIONS: SyncCollection[] = [
  'messages',
  'gifts',
  'memories',
  'wishes',
  'rituals',
  'decor',
  'outfits',
];

function idleSync(): SyncState {
  return Object.fromEntries(
    SYNC_COLLECTIONS.map((name) => [name, { status: 'idle', at: null, error: null }]),
  ) as SyncState;
}

/** Compound, deterministic cursor: created_at and id, never the time alone. */
function cursorFor(message: MessageView | undefined): string | null {
  if (!message || message.id.startsWith('local:')) return null;
  return `${message.createdAt}_${message.id}`;
}

export type UiMessage = MessageView & {
  pending?: 'sending' | 'failed';
  localUrl?: string;
};

export interface Bubble {
  id: string;
  text: string | null;
  voice: boolean;
  at: number;
}

export interface InvitePreview {
  valid: boolean;
  reason?: 'not_found' | 'used' | 'revoked' | 'expired' | 'full' | null;
  homeName?: string;
  inviterName?: string;
  expiresAt?: number;
}

export interface Toast {
  id: number;
  message: string;
}

export interface AppState {
  boot: 'loading' | 'signedOut' | 'ready' | 'error';
  session: SessionView | null;
  messages: UiMessage[];
  hasMore: boolean;
  loadingOlder: boolean;
  gifts: GiftView[];
  memories: MemoryView[];
  wishes: WishView[];
  rituals: RitualView[];
  decor: DecorView[];
  outfits: OutfitView[];
  socket: SocketStatus;
  online: boolean;
  hydrated: boolean;
  sync: SyncState;
  messageCursor: string | null;
  unread: number;
  typingAt: number | null;
  partnerReadAt: number | null;
  bubbles: Bubble[];
  panel: Panel;
  selectedObject: string | null;
  selectedGift: string | null;
  placing: string | null;
  joinToken: string | null;
  invitePreview: InvitePreview | null;
  invite: { token: string; url: string; expiresAt: number } | null;
  toast: Toast | null;
  error: string | null;
  refreshing: boolean;
  lastSyncedAt: number | null;
  /** Last room the signed-in body physically reached. */
  sceneRoom: RoomId;
  /** Last room the other body physically reached. */
  partnerSceneRoom: RoomId | null;
}

const initialState: AppState = {
  boot: 'loading',
  session: null,
  messages: [],
  hasMore: false,
  loadingOlder: false,
  gifts: [],
  memories: [],
  wishes: [],
  rituals: [],
  decor: [],
  outfits: [],
  socket: 'closed',
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  hydrated: false,
  sync: idleSync(),
  messageCursor: null,
  unread: 0,
  typingAt: null,
  partnerReadAt: null,
  bubbles: [],
  panel: null,
  selectedObject: null,
  selectedGift: null,
  placing: null,
  joinToken: null,
  invitePreview: null,
  invite: null,
  toast: null,
  error: null,
  refreshing: false,
  lastSyncedAt: null,
  sceneRoom: 'living',
  partnerSceneRoom: null,
};

function joinTokenFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const match = /^\/join\/([A-Za-z0-9_-]+)/.exec(window.location.pathname);
  return match ? match[1] : null;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something did not work.';
}

function mergeMessages(existing: UiMessage[], incoming: UiMessage[]): UiMessage[] {
  const byId = new Map<string, UiMessage>();
  const byClient = new Map<string, UiMessage>();
  for (const message of existing) {
    byId.set(message.id, message);
    if (message.clientId) byClient.set(message.clientId, message);
  }
  for (const message of incoming) {
    const local = message.clientId ? byClient.get(message.clientId) : undefined;
    if (local && local.id !== message.id) byId.delete(local.id);
    // A server message is authoritative: an acknowledged voice note must use
    // the authenticated attachment route, never the optimistic blob URL.
    byId.set(message.id, { ...(local ?? {}), ...message, pending: undefined, localUrl: undefined });
  }
  return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
}

class Store {
  state: AppState = initialState;
  private listeners = new Set<() => void>();
  private realtime: Realtime | null = null;
  private bubbleTimers = new Map<string, number>();
  private toastTimer: number | null = null;
  private typingTimer: number | null = null;
  private hydratePromise: Promise<void> | null = null;
  private hydrateGeneration = 0;
  /** Bumped only when the account scope changes, not on every refresh. */
  private sessionGeneration = 0;
  /** Orders session responses without invalidating in-flight message sends. */
  private sessionRequest = 0;
  private reconcilePromise: Promise<void> | null = null;
  private outboxUser: string | null = null;
  private flushPromise: Promise<void> | null = null;
  private moveCommand = 0;
  private activityTimer: number | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AppState => this.state;

  private set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private patchSession(updater: (session: SessionView) => SessionView): void {
    if (!this.state.session) return;
    this.set({ session: updater(this.state.session) });
  }

  private updateMember(userId: string, updater: (member: MemberView) => MemberView): void {
    this.patchSession((session) => ({
      ...session,
      me: session.me.id === userId ? updater(session.me) : session.me,
      partner:
        session.partner && session.partner.id === userId ? updater(session.partner) : session.partner,
    }));
  }

  toast(message: string): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    const toast = { id: Date.now(), message };
    this.set({ toast });
    this.toastTimer = window.setTimeout(() => {
      if (this.state.toast?.id === toast.id) this.set({ toast: null });
    }, 3600);
  }

  setPanel(panel: Panel): void {
    this.set({ panel, selectedObject: null });
    if (panel === 'chat') void this.markRead();
  }

  openObject(objectId: string): void {
    this.set({ selectedObject: objectId, selectedGift: null });
  }

  closeObject(): void {
    this.set({ selectedObject: null });
  }

  selectGift(giftId: string | null): void {
    this.set({ selectedGift: giftId, selectedObject: null });
  }

  setPlacing(kind: string | null): void {
    this.set({ placing: kind, panel: kind ? null : this.state.panel });
  }

  setSceneRoom(room: RoomId): void {
    if (this.state.sceneRoom !== room) this.set({ sceneRoom: room });
  }

  setPartnerRoom(room: RoomId): void {
    if (this.state.partnerSceneRoom !== room) this.set({ partnerSceneRoom: room });
  }

  /** Expire self-declared activities on the client clock as well. */
  private startActivityClock(): void {
    if (this.activityTimer !== null || typeof window === 'undefined') return;
    this.activityTimer = window.setInterval(() => {
      const session = this.state.session;
      if (!session?.home) return;
      const now = Date.now();
      const trim = (member: MemberView): MemberView =>
        member.activity?.expiresAt && member.activity.expiresAt <= now
          ? { ...member, activity: null }
          : member;
      const me = trim(session.me);
      const partner = session.partner ? trim(session.partner) : null;
      if (me !== session.me || partner !== session.partner) {
        this.set({ session: { ...session, me, partner } });
      }
    }, 15_000);
  }

  /* ---------------------------------------------------------------- */
  /* Boot + auth                                                       */
  /* ---------------------------------------------------------------- */

  async init(): Promise<void> {
    this.startActivityClock();
    const joinToken = joinTokenFromLocation();
    this.set({ joinToken });
    if (joinToken) {
      try {
        const preview = await api<InvitePreview>(`/api/invitations/${joinToken}`);
        this.set({ invitePreview: preview });
      } catch {
        this.set({ invitePreview: { valid: false, reason: 'not_found' } });
      }
    }
    window.addEventListener('online', () => {
      this.set({ online: true });
      void this.reconcile();
    });
    window.addEventListener('offline', () => this.set({ online: false }));
    try {
      const session = await api<SessionView>('/api/me');
      this.applySession(session);
      if (joinToken && !session.home) {
        this.set({ boot: 'signedOut' });
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        this.set({ boot: 'signedOut' });
      } else if (error instanceof ApiRequestError && error.offline) {
        this.set({ boot: 'error', error: error.message });
      } else {
        this.set({ boot: 'error', error: errorMessage(error) });
      }
    }
  }

  private applySession(session: SessionView, opts: { hydrate?: boolean } = {}): void {
    this.set({
      session,
      boot: 'ready',
      unread: session.unread,
      sceneRoom: session.me.state.room,
      partnerSceneRoom: session.partner?.state.room ?? null,
    });
    if (session.home) {
      this.ensureRealtime();
      if (opts.hydrate !== false) void this.hydrate();
      void this.restoreOutbox();
    }
  }

  /**
   * A session refresh is generation-guarded: a slow response from an older
   * request can never overwrite a newer account or home state.
   */
  async refreshSession(opts: { hydrate?: boolean } = {}): Promise<SessionView | null> {
    const request = ++this.sessionRequest;
    try {
      const session = await api<SessionView>('/api/me');
      if (request !== this.sessionRequest) return null;
      this.applySession(session, opts);
      return session;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        this.signOutLocal();
      }
      return null;
    }
  }

  private async fetchCollection(name: SyncCollection): Promise<Partial<AppState>> {
    switch (name) {
      case 'messages': {
        const page = await api<MessagePage>('/api/messages?limit=40');
        const incoming = page.messages;
        this.releaseAcknowledgedVoiceUrls(incoming);
        const merged = mergeMessages(this.state.messages, incoming);
        return {
          messages: merged,
          hasMore: page.hasMore,
          // Keep the cursor on the oldest message actually held, so a
          // reconnect that reloads page one cannot forget older pages.
          messageCursor: page.hasMore
            ? (page.nextCursor ?? cursorFor(merged[0]) ?? cursorFor(incoming[0]))
            : null,
        };
      }
      case 'gifts':
        return { gifts: (await api<{ gifts: GiftView[] }>('/api/gifts')).gifts };
      case 'memories':
        return { memories: (await api<{ memories: MemoryView[] }>('/api/memories')).memories };
      case 'wishes':
        return { wishes: (await api<{ wishes: WishView[] }>('/api/wishlist')).wishes };
      case 'rituals':
        return { rituals: (await api<{ rituals: RitualView[] }>('/api/rituals')).rituals };
      case 'decor':
        return { decor: (await api<{ decor: DecorView[] }>('/api/decor')).decor };
      case 'outfits':
        return { outfits: (await api<{ outfits: OutfitView[] }>('/api/outfits')).outfits };
      default:
        return {};
    }
  }

  private async loadCollections(names: SyncCollection[]): Promise<void> {
    const session = this.state.session;
    if (!session?.home || !names.length) return;
    const generation = this.hydrateGeneration;
    const sync: SyncState = { ...this.state.sync };
    for (const name of names) {
      sync[name] = { status: 'loading', at: sync[name].at, error: null };
    }
    this.set({ sync, refreshing: true });
    const results = await Promise.allSettled(names.map((name) => this.fetchCollection(name)));
    if (generation !== this.hydrateGeneration) return;
    const patch: Partial<AppState> = {};
    let failed = 0;
    names.forEach((name, index) => {
      const result = results[index];
      const entry = { ...sync[name] };
      if (result.status === 'fulfilled') {
        Object.assign(patch, result.value);
        entry.status = 'fresh';
        entry.at = Date.now();
        entry.error = null;
      } else {
        entry.status = 'failed';
        entry.error = errorMessage(result.reason);
        failed += 1;
      }
      sync[name] = entry;
    });
    // A global sync timestamp is only honest when every collection is fresh.
    const allFresh = SYNC_COLLECTIONS.every((name) => sync[name].status === 'fresh');
    this.set({
      ...patch,
      sync,
      hydrated: true,
      refreshing: false,
      lastSyncedAt: failed === 0 && allFresh ? Date.now() : this.state.lastSyncedAt,
    });
  }

  hydrate(): Promise<void> {
    if (this.hydratePromise) return this.hydratePromise;
    this.hydratePromise = this.loadCollections(SYNC_COLLECTIONS).finally(() => {
      this.hydratePromise = null;
    });
    return this.hydratePromise;
  }

  /** Retry only collections that failed (or that never loaded). */
  async retryHydration(): Promise<void> {
    if (this.hydratePromise) await this.hydratePromise;
    const failed = SYNC_COLLECTIONS.filter((name) => this.state.sync[name].status === 'failed');
    const stale = failed.length
      ? failed
      : SYNC_COLLECTIONS.filter((name) => this.state.sync[name].status !== 'fresh');
    await this.loadCollections(stale);
  }

  /** Reconcile authoritative state after a reconnect, exactly once. */
  reconcile(): Promise<void> {
    if (this.reconcilePromise) return this.reconcilePromise;
    if (!this.state.session?.home) return Promise.resolve();
    this.reconcilePromise = (async () => {
      this.set({ refreshing: true });
      // The reconciler owns hydration; the session refresh must not start a
      // second, parallel hydrate as a side effect.
      await this.refreshSession({ hydrate: false });
      if (this.state.session?.home) {
        await this.hydrate();
        await this.flushOutbox();
      }
      this.set({ refreshing: false });
    })().finally(() => {
      this.reconcilePromise = null;
    });
    return this.reconcilePromise;
  }

  /** Revoke optimistic blob URLs for messages the server has acknowledged. */
  private releaseAcknowledgedVoiceUrls(incoming: MessageView[]): void {
    const clientIds = new Set<string>();
    for (const message of incoming) if (message.clientId) clientIds.add(message.clientId);
    if (!clientIds.size) return;
    for (const message of this.state.messages) {
      if (message.localUrl && message.clientId && clientIds.has(message.clientId)) {
        URL.revokeObjectURL(message.localUrl);
      }
    }
  }

  private revokeAllLocalUrls(): void {
    for (const message of this.state.messages) {
      if (message.localUrl) URL.revokeObjectURL(message.localUrl);
    }
  }

  /** Called when the app unmounts so no blob survives the session. */
  releaseMedia(): void {
    this.revokeAllLocalUrls();
  }

  /** Restore this account's durable queue after a reload, never another's. */
  private async restoreOutbox(): Promise<void> {
    const session = this.state.session;
    if (!session?.home) return;
    const key = `${session.home.id}:${session.me.id}`;
    if (this.outboxUser === key) return;
    this.outboxUser = key;
    const generation = this.sessionGeneration;
    const rows = await outbox.list(session.home.id, session.me.id);
    if (generation !== this.sessionGeneration || !rows.length) return;
    const known = new Set(this.state.messages.map((message) => message.clientId));
    const locals: UiMessage[] = rows
      .filter((row) => !known.has(row.clientId))
      .map((row) => ({
        id: `local:${row.clientId}`,
        senderId: row.userId,
        kind: 'text',
        body: row.body,
        clientId: row.clientId,
        createdAt: row.createdAt,
        deletedAt: null,
        reactions: [],
        voice: null,
        pending: 'failed',
      }));
    if (locals.length) {
      this.set({
        messages: [...this.state.messages, ...locals].sort((a, b) => a.createdAt - b.createdAt),
      });
    }
    void this.flushOutbox();
  }

  /** Send queued text messages once, in order, with idempotent client ids. */
  flushOutbox(): Promise<void> {
    if (this.flushPromise) return this.flushPromise;
    const session = this.state.session;
    const home = session?.home;
    if (!session || !home) return Promise.resolve();
    this.flushPromise = (async () => {
      const generation = this.sessionGeneration;
      const rows = await outbox.list(home.id, session.me.id);
      for (const row of rows) {
        if (generation !== this.sessionGeneration) break;
        if (row.state === 'failed') continue;
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        await outbox.patch(row.clientId, {
          state: 'sending',
          attempts: row.attempts + 1,
          lastAttemptAt: Date.now(),
        });
        this.markPending(row.clientId, 'sending');
        try {
          const { message } = await api<{ message: MessageView }>('/api/messages', {
            method: 'POST',
            body: { clientId: row.clientId, body: row.body },
          });
          if (generation !== this.sessionGeneration) break;
          this.replaceLocal(row.clientId, message);
          await outbox.remove(row.clientId);
        } catch (error) {
          if (generation !== this.sessionGeneration) break;
          if (error instanceof ApiRequestError && error.offline) {
            await outbox.patch(row.clientId, { state: 'queued', error: 'offline' });
            this.markPending(row.clientId, 'failed');
            break;
          }
          await outbox.patch(row.clientId, { state: 'failed', error: errorMessage(error) });
          this.markPending(row.clientId, 'failed');
          this.toast(errorMessage(error));
          // A permanent client error should not block later messages.
          if (error instanceof ApiRequestError && error.status >= 400 && error.status < 500) {
            continue;
          }
          break;
        }
      }
    })().finally(() => {
      this.flushPromise = null;
    });
    return this.flushPromise;
  }

  async signIn(email: string, password: string): Promise<void> {
    const session = await api<SessionView>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    this.applySession(session);
  }

  async register(email: string, password: string, displayName: string): Promise<void> {
    const session = await api<SessionView>('/api/auth/register', {
      method: 'POST',
      body: { email, password, displayName },
    });
    this.applySession(session);
  }

  async signOut(): Promise<void> {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* session is local too */
    }
    this.signOutLocal();
  }

  private signOutLocal(): void {
    this.realtime?.close();
    this.realtime = null;
    // Invalidate in-flight hydration, movement and outbox work, then release
    // every local media URL so nothing survives the account boundary.
    this.hydrateGeneration += 1;
    this.sessionGeneration += 1;
    this.sessionRequest += 1;
    this.moveCommand += 1;
    this.revokeAllLocalUrls();
    this.outboxUser = null;
    this.set({
      ...initialState,
      sync: idleSync(),
      messageCursor: null,
      boot: 'signedOut',
      online: this.state.online,
      joinToken: this.state.joinToken,
      invitePreview: this.state.invitePreview,
    });
  }

  async createHome(name: string): Promise<void> {
    const session = await api<SessionView>('/api/home', { method: 'POST', body: { name } });
    this.applySession(session);
  }

  async createInvite(): Promise<{ token: string; url: string; expiresAt: number }> {
    const invite = await api<{ token: string; url: string; expiresAt: number }>(
      '/api/home/invitations',
      { method: 'POST', body: {} },
    );
    this.set({ invite });
    return invite;
  }

  async acceptInvite(token: string): Promise<void> {
    const session = await api<SessionView>(`/api/invitations/${token}/accept`, {
      method: 'POST',
      body: {},
    });
    if (window.location.pathname.startsWith('/join/')) {
      window.history.replaceState({}, '', '/');
    }
    this.set({ joinToken: null, invitePreview: null });
    this.applySession(session);
  }

  async previewInvite(token: string): Promise<InvitePreview> {
    const preview = await api<InvitePreview>(`/api/invitations/${token}`);
    this.set({ invitePreview: preview });
    return preview;
  }

  async updateProfile(patch: {
    displayName?: string;
    locale?: Locale;
    settings?: Partial<UserSettings>;
  }): Promise<void> {
    const session = await api<SessionView>('/api/me', { method: 'PATCH', body: patch });
    this.applySession(session);
  }

  /* ---------------------------------------------------------------- */
  /* Character                                                         */
  /* ---------------------------------------------------------------- */

  async saveCharacter(name: string, appearance: Appearance): Promise<void> {
    const { character } = await api<{ character: NonNullable<SessionView['me']['character']> }>(
      '/api/character',
      { method: 'PUT', body: { name, appearance } },
    );
    this.updateMember(character.userId, (member) => ({ ...member, character }));
    this.toast('characterSaved');
  }

  async saveOutfit(name: string): Promise<void> {
    const { outfit } = await api<{ outfit: OutfitView }>('/api/outfits', {
      method: 'POST',
      body: { name },
    });
    this.set({ outfits: [outfit, ...this.state.outfits] });
  }

  async wearOutfit(id: string): Promise<void> {
    const { character } = await api<{ character: NonNullable<SessionView['me']['character']> }>(
      `/api/outfits/${id}/wear`,
      { method: 'POST', body: {} },
    );
    this.updateMember(character.userId, (member) => ({ ...member, character }));
    this.toast('outfitWorn');
  }

  async deleteOutfit(id: string): Promise<void> {
    await api(`/api/outfits/${id}`, { method: 'DELETE', body: {} });
    this.set({ outfits: this.state.outfits.filter((outfit) => outfit.id !== id) });
  }

  /* ---------------------------------------------------------------- */
  /* Shared state                                                      */
  /* ---------------------------------------------------------------- */

  async moveTo(nav: string, pose: PoseKey): Promise<void> {
    const session = this.state.session;
    if (!session?.home) return;
    // Refuse an impossible destination before it can move the camera or
    // persuade the other person that someone is on their way.
    const route = findPath(session.me.state.nav, nav);
    if (!route.reachable) {
      this.toast('home.noRoute');
      return;
    }
    const command = ++this.moveCommand;
    const previous = session.me.state;
    this.updateMember(session.me.id, (member) => ({
      ...member,
      state: { ...member.state, nav, pose, updatedAt: Date.now() },
    }));
    try {
      const { state } = await api<{ state: SessionView['me']['state'] }>('/api/state', {
        method: 'POST',
        body: { nav, pose },
      });
      // A newer movement has superseded this one: never let an old ack move her.
      if (command !== this.moveCommand) return;
      this.updateMember(session.me.id, (member) => ({ ...member, state }));
      this.set({ sceneRoom: state.room });
    } catch (error) {
      if (command !== this.moveCommand) return;
      this.updateMember(session.me.id, (member) => ({ ...member, state: previous }));
      this.toast(errorMessage(error));
    }
  }

  async setMood(mood: MoodKey | null, note: string | null, visibility: Visibility): Promise<void> {
    const session = this.state.session;
    if (!session?.home) return;
    const optimistic: MoodView | null = mood
      ? { mood, note, visibility, updatedAt: Date.now() }
      : null;
    this.updateMember(session.me.id, (member) => ({ ...member, mood: optimistic }));
    try {
      await api('/api/mood', { method: 'POST', body: { mood, note, visibility } });
    } catch (error) {
      this.toast(errorMessage(error));
      await this.refreshSession();
    }
  }

  async setActivity(
    key: ActivityKey | null,
    label: string | null,
    minutes: number | null,
    visibility: Visibility,
  ): Promise<void> {
    const session = this.state.session;
    if (!session?.home) return;
    const startedAt = Date.now();
    const optimistic: ActivityView | null = key
      ? {
          key,
          label,
          minutes,
          visibility,
          startedAt,
          // Mirrors the server rule; the server timestamp wins on ack.
          expiresAt: minutes ? startedAt + minutes * 60_000 : null,
        }
      : null;
    this.updateMember(session.me.id, (member) => ({ ...member, activity: optimistic }));
    try {
      await api('/api/activity', { method: 'POST', body: { key, label, minutes, visibility } });
    } catch (error) {
      this.toast(errorMessage(error));
      await this.refreshSession();
    }
  }

  async updateHome(patch: { name?: string; config?: HomeConfig }): Promise<void> {
    const { home } = await api<{ home: NonNullable<SessionView['home']> }>('/api/home', {
      method: 'PATCH',
      body: patch,
    });
    this.patchSession((session) => ({ ...session, home }));
  }

  async placeDecor(room: RoomId, kind: string, x: number, z: number): Promise<void> {
    const { decor } = await api<{ decor: DecorView[] }>('/api/decor', {
      method: 'POST',
      body: { room, kind, x, z },
    });
    this.set({ decor, placing: null });
    this.toast('decorPlaced');
  }

  async removeDecor(id: string): Promise<void> {
    const { decor } = await api<{ decor: DecorView[] }>(`/api/decor/${id}`, {
      method: 'DELETE',
      body: {},
    });
    this.set({ decor });
  }

  /* ---------------------------------------------------------------- */
  /* Conversation                                                      */
  /* ---------------------------------------------------------------- */

  private ensureRealtime(): void {
    if (this.realtime) return;
    this.realtime = new Realtime({
      onStatus: (status) => this.set({ socket: status }),
      onOpen: () => {
        void this.reconcile();
      },
      onEvent: (event) => this.handleEvent(event),
    });
    this.realtime.connect();
  }

  private handleEvent(event: ServerEvent): void {
    switch (event.t) {
      case 'hello': {
        const mine = event.presence.find((p) => p.userId === this.state.session?.me.id);
        const theirs = event.presence.find((p) => p.userId === this.state.session?.partner?.id);
        if (mine) this.updateMember(mine.userId, (member) => ({ ...member, presence: mine }));
        if (theirs) this.updateMember(theirs.userId, (member) => ({ ...member, presence: theirs }));
        break;
      }
      case 'presence:sync': {
        const session = this.state.session;
        if (!session) break;
        const mine = event.members.find((member) => member.userId === session.me.id);
        if (mine) {
          this.updateMember(mine.userId, (member) => ({ ...member, presence: mine }));
        }
        if (session.partner) {
          const partnerId = session.partner.id;
          const theirs = event.members.find((member) => member.userId === partnerId);
          this.updateMember(partnerId, (member) => ({
            ...member,
            // Absence from a complete snapshot is authoritative: offline now,
            // with an honest last-seen, never a stale "online".
            presence: theirs ?? {
              status: 'offline',
              lastSeenAt: Date.now(),
              lastActiveAt: member.presence.lastActiveAt,
            },
          }));
        }
        break;
      }
      case 'presence': {
        this.updateMember(event.userId, (member) => ({ ...member, presence: event.presence }));
        break;
      }
      case 'state':
        this.updateMember(event.userId, (member) => ({ ...member, state: event.state }));
        break;
      case 'mood':
        this.updateMember(event.userId, (member) => ({ ...member, mood: event.mood }));
        break;
      case 'activity':
        this.updateMember(event.userId, (member) => ({ ...member, activity: event.activity }));
        if (event.userId !== this.state.session?.me.id && event.activity) {
          this.toast(`activity:${event.activity.key}`);
        }
        break;
      case 'character':
        this.updateMember(event.userId, (member) => ({ ...member, character: event.character }));
        break;
      case 'message': {
        this.receiveMessage(event.message);
        break;
      }
      case 'message:update': {
        this.set({
          messages: this.state.messages.map((message) =>
            message.id === event.message.id ? { ...message, ...event.message } : message,
          ),
        });
        break;
      }
      case 'message:delete': {
        this.set({
          messages: this.state.messages.map((message) =>
            message.id === event.id ? { ...message, body: null, voice: null, deletedAt: Date.now() } : message,
          ),
        });
        break;
      }
      case 'read':
        if (event.userId !== this.state.session?.me.id) {
          this.set({ partnerReadAt: event.at });
        }
        break;
      case 'typing': {
        this.set({ typingAt: event.at });
        if (this.typingTimer !== null) window.clearTimeout(this.typingTimer);
        this.typingTimer = window.setTimeout(() => this.set({ typingAt: null }), 3200);
        break;
      }
      case 'gift': {
        const gifts = [event.gift, ...this.state.gifts.filter((gift) => gift.id !== event.gift.id)];
        this.set({ gifts });
        if (event.gift.fromId !== this.state.session?.me.id) {
          this.toast('gift:incoming');
        }
        break;
      }
      case 'gift:open':
        this.set({
          gifts: this.state.gifts.map((gift) =>
            gift.id === event.id ? { ...gift, openedAt: event.openedAt } : gift,
          ),
        });
        break;
      case 'memory': {
        if (event.deleted) {
          this.set({ memories: this.state.memories.filter((memory) => memory.id !== event.memory.id) });
        } else {
          this.set({
            memories: [event.memory, ...this.state.memories.filter((m) => m.id !== event.memory.id)],
          });
        }
        break;
      }
      case 'wish': {
        if (event.deleted) {
          this.set({ wishes: this.state.wishes.filter((wish) => wish.id !== event.item.id) });
        } else {
          this.set({
            wishes: [
              event.item,
              ...this.state.wishes.filter((wish) => wish.id !== event.item.id),
            ].sort((a, b) => b.createdAt - a.createdAt),
          });
        }
        break;
      }
      case 'ritual':
        this.set({
          rituals: [
            ...this.state.rituals.filter((ritual) => ritual.id !== event.ritual.id),
            event.ritual,
          ],
        });
        break;
      case 'decor':
        this.set({ decor: event.decor });
        break;
      case 'home':
        void this.refreshSession();
        break;
      case 'error':
        this.toast(event.message);
        break;
      default:
        break;
    }
  }

  private receiveMessage(message: MessageView): void {
    const mine = message.senderId === this.state.session?.me.id;
    const local = this.state.messages.find(
      (existing) => message.clientId && existing.clientId === message.clientId,
    );
    // The server echo is authoritative; release the optimistic blob now.
    if (local?.localUrl) URL.revokeObjectURL(local.localUrl);
    const merged = [
      ...this.state.messages.filter(
        (existing) => existing.clientId !== message.clientId || existing.id === message.id,
      ),
      message,
    ].sort((a, b) => a.createdAt - b.createdAt);
    this.set({ messages: mergeMessages(merged, [message as UiMessage]) });
    if (!mine) {
      const notifications = this.state.session?.user.settings.notifications;
      if (this.state.panel !== 'chat') {
        this.set({ unread: this.state.unread + 1 });
        if (notifications?.ambientBubbles !== false && document.visibilityState === 'visible') {
          this.pushBubble({
            id: message.id,
            text: message.kind === 'text' ? message.body : null,
            voice: message.kind === 'voice',
            at: Date.now(),
          });
        }
      }
    }
  }

  private pushBubble(bubble: Bubble): void {
    const bubbles = [...this.state.bubbles.filter((b) => b.id !== bubble.id), bubble].slice(-2);
    this.set({ bubbles });
    const timer = window.setTimeout(() => {
      this.bubbleTimers.delete(bubble.id);
      this.set({ bubbles: this.state.bubbles.filter((b) => b.id !== bubble.id) });
    }, 7000);
    this.bubbleTimers.set(bubble.id, timer);
  }

  dismissBubble(id: string): void {
    const timer = this.bubbleTimers.get(id);
    if (timer) window.clearTimeout(timer);
    this.set({ bubbles: this.state.bubbles.filter((bubble) => bubble.id !== id) });
  }

  async sendMessage(text: string): Promise<void> {
    const session = this.state.session;
    if (!session?.home) return;
    const body = text.trim();
    if (!body) return;
    const clientId = crypto.randomUUID();
    const createdAt = Date.now();
    const record: OutboxMessage = {
      clientId,
      homeId: session.home.id,
      userId: session.me.id,
      body,
      createdAt,
      state: 'queued',
      attempts: 0,
      lastAttemptAt: null,
      error: null,
    };
    // Persist before the network attempt: if the thread dies here, the text
    // and its idempotency key still survive a reload.
    const persisted = await outbox.put(record);
    const local: UiMessage = {
      id: `local:${clientId}`,
      senderId: session.me.id,
      kind: 'text',
      body,
      clientId,
      createdAt,
      deletedAt: null,
      reactions: [],
      voice: null,
      pending: 'sending',
    };
    this.set({ messages: [...this.state.messages, local] });
    const generation = this.sessionGeneration;
    try {
      const { message } = await api<{ message: MessageView }>('/api/messages', {
        method: 'POST',
        body: { clientId, body },
      });
      if (generation !== this.sessionGeneration) return;
      this.replaceLocal(clientId, message);
      await outbox.remove(clientId);
    } catch (error) {
      if (generation !== this.sessionGeneration) return;
      this.markPending(clientId, 'failed');
      if (error instanceof ApiRequestError && error.offline) {
        await outbox.patch(clientId, {
          state: 'queued',
          attempts: 1,
          lastAttemptAt: Date.now(),
          error: 'offline',
        });
        // Only claim a durable save when IndexedDB actually accepted it.
        this.toast(persisted ? 'chat:queued' : 'chat:notSent');
      } else {
        await outbox.patch(clientId, { state: 'failed', error: errorMessage(error) });
        this.toast(errorMessage(error));
      }
    }
  }

  async retryMessage(clientId: string): Promise<void> {
    const failed = this.state.messages.find((message) => message.clientId === clientId);
    if (!failed) return;
    this.markPending(clientId, 'sending');
    try {
      if (failed.kind === 'text' && failed.body) {
        const session = this.state.session;
        if (session?.home) {
          // A retry is also a durability point: restore the row if an older
          // build failed before writing it.
          await outbox.put({
            clientId,
            homeId: session.home.id,
            userId: session.me.id,
            body: failed.body,
            createdAt: failed.createdAt,
            state: 'queued',
            attempts: 1,
            lastAttemptAt: null,
            error: null,
          });
        }
        await outbox.patch(clientId, { state: 'sending', lastAttemptAt: Date.now() });
        const { message } = await api<{ message: MessageView }>('/api/messages', {
          method: 'POST',
          body: { clientId, body: failed.body },
        });
        this.replaceLocal(clientId, message);
        await outbox.remove(clientId);
      } else if (failed.kind === 'voice' && failed.voice && failed.localUrl) {
        const blob = await (await fetch(failed.localUrl)).blob();
        const message = await uploadVoice(
          blob,
          failed.voice.durationMs,
          failed.voice.peaks,
          clientId,
        );
        this.replaceLocal(clientId, message);
      } else {
        this.markPending(clientId, 'failed');
      }
    } catch (error) {
      this.markPending(clientId, 'failed');
      if (
        failed.kind === 'text' &&
        error instanceof ApiRequestError &&
        error.offline
      ) {
        await outbox.patch(clientId, { state: 'queued', error: 'offline' });
        this.toast('chat:queued');
      } else {
        if (failed.kind === 'text') {
          await outbox.patch(clientId, { state: 'failed', error: errorMessage(error) });
        }
        this.toast(errorMessage(error));
      }
    }
  }

  private markPending(clientId: string, status: 'sending' | 'failed'): void {
    this.set({
      messages: this.state.messages.map((message) =>
        message.clientId === clientId ? { ...message, pending: status } : message,
      ),
    });
  }

  private replaceLocal(clientId: string, message: MessageView): void {
    const local = this.state.messages.find((m) => m.clientId === clientId);
    if (local?.localUrl) URL.revokeObjectURL(local.localUrl);
    const merged = this.state.messages.filter((m) => m.clientId !== clientId).concat(message);
    this.set({ messages: mergeMessages(merged, [message]) });
  }

  async sendVoice(blob: Blob, durationMs: number, peaks: number[]): Promise<void> {
    const session = this.state.session;
    if (!session?.home) return;
    const generation = this.sessionGeneration;
    const clientId = crypto.randomUUID();
    const localUrl = URL.createObjectURL(blob);
    const local: UiMessage = {
      id: `local:${clientId}`,
      senderId: session.me.id,
      kind: 'voice',
      body: null,
      clientId,
      createdAt: Date.now(),
      deletedAt: null,
      reactions: [],
      voice: {
        id: `local:${clientId}`,
        durationMs,
        peaks,
        mime: blob.type,
        sizeBytes: blob.size,
      },
      localUrl,
      pending: 'sending',
    };
    this.set({ messages: [...this.state.messages, local] });
    try {
      const message = await uploadVoice(blob, durationMs, peaks, clientId);
      if (generation !== this.sessionGeneration) return;
      this.replaceLocal(clientId, message);
    } catch (error) {
      if (generation !== this.sessionGeneration) return;
      // The realtime echo can beat a failed upload response. If the server
      // already has the note, never paint it as failed.
      const acknowledged = this.state.messages.some(
        (message) => message.clientId === clientId && !message.id.startsWith('local:'),
      );
      if (acknowledged) return;
      this.markPending(clientId, 'failed');
      this.toast(errorMessage(error));
    }
  }

  async toggleReaction(messageId: string, emoji: string): Promise<void> {
    const session = this.state.session;
    if (!session?.home || messageId.startsWith('local:')) return;
    try {
      const { message } = await api<{ message: MessageView }>(
        `/api/messages/${messageId}/reactions`,
        { method: 'POST', body: { emoji } },
      );
      this.set({
        messages: this.state.messages.map((m) => (m.id === message.id ? { ...m, ...message } : m)),
      });
    } catch (error) {
      this.toast(errorMessage(error));
    }
  }

  async deleteMessage(messageId: string): Promise<void> {
    const target = this.state.messages.find((message) => message.id === messageId);
    if (target?.localUrl) URL.revokeObjectURL(target.localUrl);
    if (messageId.startsWith('local:')) {
      this.set({ messages: this.state.messages.filter((m) => m.id !== messageId) });
      return;
    }
    try {
      await api(`/api/messages/${messageId}`, { method: 'DELETE', body: {} });
      this.set({
        messages: this.state.messages.map((m) =>
          m.id === messageId ? { ...m, body: null, voice: null, deletedAt: Date.now() } : m,
        ),
      });
    } catch (error) {
      this.toast(errorMessage(error));
    }
  }

  async markRead(): Promise<void> {
    if (!this.state.session?.home) return;
    const at = Date.now();
    this.set({ unread: 0 });
    try {
      await api('/api/messages/read', { method: 'POST', body: { at } });
    } catch {
      // Do not claim a read that the server did not accept: restore the
      // authoritative unread count without reloading the whole home.
      await this.refreshSession({ hydrate: false });
    }
  }

  async loadOlder(): Promise<void> {
    if (!this.state.session?.home || this.state.loadingOlder || !this.state.hasMore) return;
    const earliest = this.state.messages.find((m) => !m.id.startsWith('local:'));
    const cursor = this.state.messageCursor;
    const query = cursor
      ? `cursor=${encodeURIComponent(cursor)}`
      : earliest
        ? `before=${earliest.createdAt}`
        : null;
    if (!query) return;
    this.set({ loadingOlder: true });
    try {
      const result = await api<MessagePage>(`/api/messages?limit=40&${query}`);
      this.releaseAcknowledgedVoiceUrls(result.messages);
      const merged = mergeMessages(this.state.messages, result.messages);
      this.set({
        messages: merged,
        hasMore: result.hasMore,
        messageCursor: result.hasMore
          ? (result.nextCursor ?? cursorFor(merged[0]) ?? cursorFor(result.messages[0]))
          : null,
        loadingOlder: false,
      });
    } catch {
      this.set({ loadingOlder: false });
    }
  }

  typing(): void {
    this.realtime?.noteTyping();
  }

  /* ---------------------------------------------------------------- */
  /* Shared history                                                    */
  /* ---------------------------------------------------------------- */

  async saveMemory(input: {
    title: string;
    body: string | null;
    room: RoomId | null;
    messageId?: string | null;
  }): Promise<MemoryView | null> {
    try {
      const { memory } = await api<{ memory: MemoryView }>('/api/memories', {
        method: 'POST',
        body: input,
      });
      this.set({
        memories: [memory, ...this.state.memories.filter((m) => m.id !== memory.id)],
      });
      return memory;
    } catch (error) {
      this.toast(errorMessage(error));
      return null;
    }
  }

  async deleteMemory(id: string): Promise<void> {
    try {
      await api(`/api/memories/${id}`, { method: 'DELETE', body: {} });
      this.set({ memories: this.state.memories.filter((m) => m.id !== id) });
    } catch (error) {
      this.toast(errorMessage(error));
    }
  }

  async addWish(title: string, category: WishCategory, notes: string | null): Promise<void> {
    try {
      const { wish } = await api<{ wish: WishView }>('/api/wishlist', {
        method: 'POST',
        body: { title, category, notes },
      });
      this.set({
        wishes: [wish, ...this.state.wishes.filter((w) => w.id !== wish.id)],
      });
    } catch (error) {
      this.toast(errorMessage(error));
    }
  }

  async updateWish(
    id: string,
    patch: Partial<{ title: string; category: WishCategory; notes: string | null; status: WishStatus }>,
  ): Promise<void> {
    const previous = this.state.wishes;
    this.set({
      wishes: this.state.wishes.map((wish) => (wish.id === id ? { ...wish, ...patch } : wish)),
    });
    try {
      const { wish } = await api<{ wish: WishView }>(`/api/wishlist/${id}`, {
        method: 'PATCH',
        body: patch,
      });
      this.set({
        wishes: this.state.wishes.map((w) => (w.id === id ? wish : w)),
      });
    } catch (error) {
      this.set({ wishes: previous });
      this.toast(errorMessage(error));
    }
  }

  async answerRitual(kind: RitualKind, text: string): Promise<void> {
    try {
      const { ritual } = await api<{ ritual: RitualView }>('/api/rituals', {
        method: 'POST',
        body: { kind, text },
      });
      this.set({
        rituals: [...this.state.rituals.filter((r) => r.id !== ritual.id), ritual],
      });
    } catch (error) {
      this.toast(errorMessage(error));
    }
  }

  async leaveGift(input: {
    kind: GiftKind;
    note: string | null;
    room: RoomId;
    nav: string;
  }): Promise<boolean> {
    try {
      const { gift } = await api<{ gift: GiftView }>('/api/gifts', {
        method: 'POST',
        body: input,
      });
      this.set({
        gifts: [gift, ...this.state.gifts.filter((g) => g.id !== gift.id)],
      });
      return true;
    } catch (error) {
      this.toast(errorMessage(error));
      return false;
    }
  }

  async openGift(id: string): Promise<void> {
    const gift = this.state.gifts.find((g) => g.id === id);
    if (!gift) return;
    const previousOpenedAt = gift.openedAt;
    this.set({
      gifts: this.state.gifts.map((g) => (g.id === id ? { ...g, openedAt: Date.now() } : g)),
    });
    try {
      await api(`/api/gifts/${id}/open`, { method: 'POST', body: {} });
    } catch (error) {
      // Roll back the optimistic open, then reconcile with the authority.
      this.set({
        gifts: this.state.gifts.map((g) =>
          g.id === id ? { ...g, openedAt: previousOpenedAt } : g,
        ),
      });
      this.toast(errorMessage(error));
      await this.loadCollections(['gifts']);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Account                                                           */
  /* ---------------------------------------------------------------- */

  async leaveHome(): Promise<void> {
    const previous = this.state.session;
    const session = await api<SessionView>('/api/home/leave', {
      method: 'POST',
      body: { confirm: 'LEAVE' },
    });
    this.hydrateGeneration += 1;
    this.sessionGeneration += 1;
    this.sessionRequest += 1;
    this.revokeAllLocalUrls();
    if (previous) await outbox.clearUser(previous.me.id);
    this.outboxUser = null;
    this.realtime?.close();
    this.realtime = null;
    this.set({
      session,
      panel: null,
      messages: [],
      gifts: [],
      memories: [],
      wishes: [],
      rituals: [],
      decor: [],
      outfits: [],
      hydrated: false,
      sync: idleSync(),
      messageCursor: null,
      invite: null,
      sceneRoom: 'living',
      partnerSceneRoom: null,
    });
  }

  async deleteAccount(password: string): Promise<void> {
    const userId = this.state.session?.me.id;
    await api('/api/account', { method: 'DELETE', body: { confirm: 'DELETE', password } });
    if (userId) await outbox.clearUser(userId);
    this.signOutLocal();
  }

  get presence(): PresenceView | null {
    return this.state.session?.partner?.presence ?? null;
  }
}

export const store = new Store();

export function useStore<T>(selector: (state: AppState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getSnapshot()),
    () => selector(store.getSnapshot()),
  );
}

export { joinTokenFromLocation };
