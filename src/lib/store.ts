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
  MemoryView,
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
import { api, ApiRequestError, uploadVoice } from './api';
import { Realtime, type SocketStatus } from './socket';

export type Panel = 'chat' | 'memories' | 'wardrobe' | 'settings' | 'customize' | 'more' | null;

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
  sceneRoom: RoomId;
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
    byId.set(message.id, { ...(local ?? {}), ...message, pending: undefined, localUrl: local?.localUrl });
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

  /* ---------------------------------------------------------------- */
  /* Boot + auth                                                       */
  /* ---------------------------------------------------------------- */

  async init(): Promise<void> {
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

  private applySession(session: SessionView): void {
    this.set({
      session,
      boot: 'ready',
      unread: session.unread,
      sceneRoom: session.me.state.room,
      lastSyncedAt: Date.now(),
    });
    if (session.home) {
      this.ensureRealtime();
      void this.hydrate();
    }
  }

  async refreshSession(): Promise<SessionView | null> {
    try {
      const session = await api<SessionView>('/api/me');
      this.applySession(session);
      return session;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        this.signOutLocal();
      }
      return null;
    }
  }

  async hydrate(): Promise<void> {
    this.set({ refreshing: true });
    const results = await Promise.allSettled([
      api<{ messages: MessageView[]; hasMore: boolean }>('/api/messages?limit=40'),
      api<{ gifts: GiftView[] }>('/api/gifts'),
      api<{ memories: MemoryView[] }>('/api/memories'),
      api<{ wishes: WishView[] }>('/api/wishlist'),
      api<{ rituals: RitualView[] }>('/api/rituals'),
      api<{ decor: DecorView[] }>('/api/decor'),
      api<{ outfits: OutfitView[] }>('/api/outfits'),
    ]);
    const [messages, gifts, memories, wishes, rituals, decor, outfits] = results;
    const patch: Partial<AppState> = { hydrated: true, refreshing: false, lastSyncedAt: Date.now() };
    if (messages.status === 'fulfilled') {
      patch.messages = mergeMessages(this.state.messages, messages.value.messages);
      patch.hasMore = messages.value.hasMore;
    }
    if (gifts.status === 'fulfilled') patch.gifts = gifts.value.gifts;
    if (memories.status === 'fulfilled') patch.memories = memories.value.memories;
    if (wishes.status === 'fulfilled') patch.wishes = wishes.value.wishes;
    if (rituals.status === 'fulfilled') patch.rituals = rituals.value.rituals;
    if (decor.status === 'fulfilled') patch.decor = decor.value.decor;
    if (outfits.status === 'fulfilled') patch.outfits = outfits.value.outfits;
    this.set(patch);
  }

  /** Reconcile authoritative state after a reconnect. */
  async reconcile(): Promise<void> {
    if (!this.state.session?.home) return;
    this.set({ refreshing: true });
    await this.refreshSession();
    await this.hydrate();
    this.set({ refreshing: false });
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
    this.set({
      ...initialState,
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
    locale?: 'en' | 'ar';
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
      this.updateMember(session.me.id, (member) => ({ ...member, state }));
      this.set({ sceneRoom: state.room });
    } catch (error) {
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
    const optimistic: ActivityView | null = key
      ? { key, label, minutes, visibility, startedAt: Date.now() }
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
    const local: UiMessage = {
      id: `local:${clientId}`,
      senderId: session.me.id,
      kind: 'text',
      body,
      clientId,
      createdAt: Date.now(),
      deletedAt: null,
      reactions: [],
      voice: null,
      pending: 'sending',
    };
    this.set({ messages: [...this.state.messages, local] });
    try {
      const { message } = await api<{ message: MessageView }>('/api/messages', {
        method: 'POST',
        body: { clientId, body },
      });
      this.replaceLocal(clientId, message);
    } catch (error) {
      this.markPending(clientId, 'failed');
      if (error instanceof ApiRequestError && error.offline) {
        this.toast('chat:savedOffline');
      } else {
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
        const { message } = await api<{ message: MessageView }>('/api/messages', {
          method: 'POST',
          body: { clientId, body: failed.body },
        });
        this.replaceLocal(clientId, message);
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
      this.toast(errorMessage(error));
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
    const local = this.state.messages.find((m) => m.clientId === clientId && m.id.startsWith('local:'));
    const merged = this.state.messages
      .filter((m) => !(m.clientId === clientId))
      .concat({ ...message, localUrl: local?.localUrl });
    this.set({ messages: mergeMessages(merged, [{ ...message }]) });
  }

  async sendVoice(blob: Blob, durationMs: number, peaks: number[]): Promise<void> {
    const session = this.state.session;
    if (!session?.home) return;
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
      this.replaceLocal(clientId, message);
    } catch (error) {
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
      /* read state is non-critical */
    }
  }

  async loadOlder(): Promise<void> {
    if (!this.state.session?.home || this.state.loadingOlder || !this.state.hasMore) return;
    const earliest = this.state.messages.find((m) => !m.id.startsWith('local:'));
    if (!earliest) return;
    this.set({ loadingOlder: true });
    try {
      const result = await api<{ messages: MessageView[]; hasMore: boolean }>(
        `/api/messages?limit=40&before=${earliest.createdAt}`,
      );
      this.set({
        messages: mergeMessages(this.state.messages, result.messages),
        hasMore: result.hasMore,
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
    this.set({
      gifts: this.state.gifts.map((g) => (g.id === id ? { ...g, openedAt: Date.now() } : g)),
    });
    try {
      await api(`/api/gifts/${id}/open`, { method: 'POST', body: {} });
    } catch (error) {
      this.toast(errorMessage(error));
    }
  }

  /* ---------------------------------------------------------------- */
  /* Account                                                           */
  /* ---------------------------------------------------------------- */

  async leaveHome(): Promise<void> {
    const session = await api<SessionView>('/api/home/leave', {
      method: 'POST',
      body: { confirm: 'LEAVE' },
    });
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
      invite: null,
      sceneRoom: 'living',
    });
  }

  async deleteAccount(password: string): Promise<void> {
    await api('/api/account', { method: 'DELETE', body: { confirm: 'DELETE', password } });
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
