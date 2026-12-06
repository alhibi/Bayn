import type { ClientEvent, PresenceUpdate, PresenceView, ServerEvent } from '../../shared/types';

export type SocketStatus = 'connecting' | 'open' | 'closed';

interface Handlers {
  onEvent: (event: ServerEvent) => void;
  onStatus: (status: SocketStatus) => void;
  onOpen: () => void;
}

interface Ticket {
  websocketUrl: string;
  expiresInMs?: number;
}

interface RealtimeMember {
  connectionId: string;
  userId: string;
  data?: unknown;
}

function presenceFor(member: RealtimeMember, at: number): PresenceView {
  const data = (member.data ?? {}) as { visible?: unknown; lastActiveAt?: unknown };
  const visible = data.visible !== false;
  const lastActiveAt =
    typeof data.lastActiveAt === 'number' && Number.isFinite(data.lastActiveAt)
      ? data.lastActiveAt
      : at;
  const status: PresenceView['status'] = !visible
    ? 'away'
    : at - lastActiveAt > 120_000
      ? 'idle'
      : 'online';
  return { status, lastSeenAt: null, lastActiveAt };
}

/**
 * A presence snapshot is authoritative for the whole home. Members that were
 * present in the previous snapshot and are missing from this one must be
 * emitted as offline, with a last-seen timestamp, instead of quietly keeping
 * their old online state.
 *
 * Pure so the reconciliation rules can be tested without a socket.
 */
export function reconcilePresenceSnapshot(
  previous: Map<string, PresenceView>,
  members: RealtimeMember[],
  selfId: string | null,
  at: number,
): PresenceUpdate[] {
  const updates: PresenceUpdate[] = [];
  const present = new Set<string>();
  for (const member of members) {
    if (!member || typeof member.userId !== 'string' || !member.userId) continue;
    if (selfId && member.userId === selfId) continue;
    present.add(member.userId);
    updates.push({ userId: member.userId, ...presenceFor(member, at) });
  }
  for (const [userId, presence] of previous) {
    if (present.has(userId)) continue;
    if (selfId && userId === selfId) continue;
    if (presence.status === 'offline') continue;
    updates.push({
      userId,
      status: 'offline',
      lastSeenAt: at,
      lastActiveAt: presence.lastActiveAt,
    });
  }
  return updates;
}

/**
 * One authenticated realtime connection per tab.
 *
 * The browser never chooses a room, a user id, or publish capabilities. It
 * asks our API for a single-use ticket, then connects to the platform-managed
 * socket. Durable state is always mutated through REST and republished by the
 * Worker, so a forged client frame cannot change shared data.
 */
export class Realtime {
  private ws: WebSocket | null = null;
  private handlers: Handlers;
  private closed = false;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private renewalTimer: number | null = null;
  private presenceTimer: number | null = null;
  private ticketAbort: AbortController | null = null;
  private selfId: string | null = null;
  /** Last complete authoritative snapshot, for offline reconciliation. */
  private snapshot = new Map<string, PresenceView>();
  private lastActivity = Date.now();
  private lastPresenceAt = 0;
  private lastTypingAt = 0;
  private visible = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
  private activityHandler = () => {
    this.lastActivity = Date.now();
    this.sendPresence();
  };
  private visibilityHandler = () => {
    const visible = document.visibilityState === 'visible';
    if (visible && !this.visible) this.lastActivity = Date.now();
    this.visible = visible;
    this.sendPresence(true);
  };

  constructor(handlers: Handlers) {
    this.handlers = handlers;
  }

  connect(): void {
    this.closed = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    void this.open();
  }

  private async open(): Promise<void> {
    if (this.closed || this.ticketAbort) return;
    this.handlers.onStatus('connecting');
    const controller = new AbortController();
    this.ticketAbort = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch('/api/realtime/ticket', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: 'home' }),
        signal: controller.signal,
      });
      if (this.closed) return;
      if (response.status === 401 || response.status === 403) {
        this.closed = true;
        this.handlers.onStatus('closed');
        return;
      }
      if (!response.ok) throw new Error('Ticket request failed.');
      const ticket = (await response.json()) as Ticket;
      if (this.closed) return;
      if (!ticket.websocketUrl) throw new Error('Ticket has no websocket URL.');
      this.connectSocket(ticket.websocketUrl, ticket.expiresInMs ?? 240_000);
    } catch {
      if (!this.closed) {
        this.handlers.onStatus('closed');
        this.scheduleReconnect();
      }
    } finally {
      window.clearTimeout(timeout);
      if (this.ticketAbort === controller) this.ticketAbort = null;
    }
  }

  private connectSocket(url: string, expiresInMs: number): void {
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onmessage = (event) => {
      let message: unknown;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      this.handleMessage(message);
    };

    ws.onclose = () => {
      this.snapshot.clear();
      this.stopPresence();
      removeActivityListeners(this.activityHandler, this.visibilityHandler);
      if (this.ws !== ws) return;
      this.ws = null;
      this.handlers.onStatus('closed');
      if (!this.closed) this.scheduleReconnect();
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    };

    ws.onopen = () => {
      // The socket is open, but we wait for the server's ready frame before
      // reporting a usable connection.
      this.startPresence();
      addActivityListeners(this.activityHandler, this.visibilityHandler);
      const renewalDelay = Math.max(5_000, Math.min(300_000, expiresInMs - 1_000));
      this.renewalTimer = window.setTimeout(() => {
        this.renewalTimer = null;
        if (this.closed || this.ws !== ws) return;
        try {
          ws.close(1000, 'Authorization renewal');
        } catch {
          /* ignore */
        }
        this.ws = null;
        void this.open();
      }, renewalDelay);
    };
  }

  private handleMessage(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const message = raw as {
      type?: string;
      userId?: string;
      data?: unknown;
      members?: RealtimeMember[];
      member?: RealtimeMember;
      event?: string;
    };
    if (message.type === 'ready') {
      this.attempt = 0;
      this.selfId = typeof message.userId === 'string' ? message.userId : null;
      this.handlers.onStatus('open');
      this.sendPresence(true);
      this.handlers.onOpen();
      return;
    }
    if (message.type === 'presence') {
      const updates = reconcilePresenceSnapshot(
        this.snapshot,
        message.members ?? [],
        this.selfId,
        Date.now(),
      );
      this.snapshot = new Map(
        updates
          .filter((update) => update.status !== 'offline')
          .map((update) => [update.userId, { ...update }]),
      );
      this.handlers.onEvent({ t: 'presence:sync', members: updates });
      return;
    }
    if (message.type === 'presence_update' && message.member) {
      this.handlePresence(message.member);
      return;
    }
    if (message.type === 'broadcast' && message.event === 'bayn') {
      const data = message.data as ServerEvent | undefined;
      if (data && typeof data === 'object' && typeof data.t === 'string') {
        this.handlers.onEvent(data);
      }
    }
  }

  private handlePresence(member: RealtimeMember): void {
    if (!member || typeof member.userId !== 'string') return;
    if (this.selfId && member.userId === this.selfId) return;
    const presence = presenceFor(member, Date.now());
    this.snapshot.set(member.userId, presence);
    this.handlers.onEvent({ t: 'presence', userId: member.userId, presence });
  }

  private startPresence(): void {
    this.stopPresence();
    this.presenceTimer = window.setInterval(() => this.sendPresence(), 30_000);
  }

  private stopPresence(): void {
    if (this.presenceTimer !== null) {
      window.clearInterval(this.presenceTimer);
      this.presenceTimer = null;
    }
  }

  private sendPresence(force = false): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (!force && now - this.lastPresenceAt < 5_000) return;
    this.lastPresenceAt = now;
    try {
      const message = JSON.stringify({
        type: 'presence',
        data: { visible: this.visible, lastActiveAt: this.lastActivity },
      });
      if (message.length <= 1024) this.ws.send(message);
    } catch {
      /* a reconnect will rebuild presence */
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.closed) return;
    const delay = Math.min(20_000, 900 * Math.pow(1.7, this.attempt));
    this.attempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closed) void this.open();
    }, delay + Math.random() * 400);
  }

  /** Typing is ephemeral: a missed frame is harmless, so it never retries. */
  noteTyping(): void {
    const now = Date.now();
    if (now - this.lastTypingAt < 1_200) return;
    this.lastTypingAt = now;
    void fetch('/api/realtime/typing', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => undefined);
  }

  close(): void {
    this.closed = true;
    this.snapshot.clear();
    this.stopPresence();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.renewalTimer !== null) {
      window.clearTimeout(this.renewalTimer);
      this.renewalTimer = null;
    }
    this.ticketAbort?.abort();
    this.ticketAbort = null;
    removeActivityListeners(this.activityHandler, this.visibilityHandler);
    try {
      this.ws?.close(1000, 'client closed');
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.handlers.onStatus('closed');
  }
}

function addActivityListeners(activity: () => void, visibility: () => void): void {
  window.addEventListener('pointerdown', activity, { passive: true });
  window.addEventListener('keydown', activity);
  document.addEventListener('visibilitychange', visibility);
}

function removeActivityListeners(activity: () => void, visibility: () => void): void {
  window.removeEventListener('pointerdown', activity);
  window.removeEventListener('keydown', activity);
  document.removeEventListener('visibilitychange', visibility);
}

// Kept for callers that want to type the outbound shape without importing the
// store's internal event union.
export type { ClientEvent };
