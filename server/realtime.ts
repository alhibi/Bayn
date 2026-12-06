import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  ClientEvent,
  MemberState,
  PresenceStatus,
  PresenceUpdate,
  PresenceView,
  ServerEvent,
} from '../shared/types';
import { readToken, sessionUser } from './auth';
import { config } from './config';
import { one, run } from './db';

interface Conn {
  id: string;
  ws: WebSocket;
  userId: string;
  homeId: string;
  visible: boolean;
  lastPingAt: number;
  lastActiveAt: number;
  connectedAt: number;
  lastTypingAt: number;
}

interface PresenceRow {
  last_seen_at: number | null;
  last_active_at: number | null;
}

const STALE_AFTER = config.heartbeatMs * 3;

class Hub {
  private connections = new Map<string, Conn>();
  private wss: WebSocketServer | null = null;
  private sweeper: NodeJS.Timeout | null = null;
  private lastStatus = new Map<string, PresenceStatus>();

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
    server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== '/api/ws') return;
      this.authorize(req, socket, head);
    });
    this.sweeper = setInterval(() => this.sweep(), 10_000);
    this.sweeper.unref?.();
  }

  private authorize(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    // Browsers send Origin on the WebSocket handshake. Reject a page from a
    // different origin so a cookie cannot be borrowed by a cross-site socket.
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    }
    const token = readToken(req);
    const user = token ? sessionUser(token) : null;
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const member = one<{ home_id: string }>(
      'SELECT home_id FROM home_members WHERE user_id = ?',
      user.id,
    );
    if (!member) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    this.wss?.handleUpgrade(req, socket, head, (ws) => {
      this.onConnection(ws, user.id, member.home_id);
    });
  }

  private onConnection(ws: WebSocket, userId: string, homeId: string): void {
    const conn: Conn = {
      id: `${userId}:${Math.random().toString(36).slice(2)}`,
      ws,
      userId,
      homeId,
      visible: true,
      lastPingAt: Date.now(),
      lastActiveAt: Date.now(),
      connectedAt: Date.now(),
      lastTypingAt: 0,
    };
    this.connections.set(conn.id, conn);
    this.touchPresence(homeId, userId, true);

    const presence: PresenceUpdate[] = [];
    for (const row of this.otherMemberIds(homeId, userId)) {
      presence.push({ userId: row, ...this.presenceOf(homeId, row) });
    }
    presence.push({ userId, ...this.presenceOf(homeId, userId) });
    this.send(conn, {
      t: 'hello',
      serverTime: Date.now(),
      presence,
    });

    ws.on('message', (data) => this.onMessage(conn, data.toString()));
    ws.on('close', () => this.onClose(conn));
    ws.on('error', () => this.onClose(conn));

    this.broadcastPresence(homeId, userId);
  }

  private onMessage(conn: Conn, raw: string): void {
    let event: ClientEvent;
    try {
      event = JSON.parse(raw) as ClientEvent;
    } catch {
      return;
    }
    const now = Date.now();
    if (event.t === 'ping') {
      conn.lastPingAt = now;
      if (event.active) conn.lastActiveAt = now;
      if (typeof event.visible === 'boolean' && event.visible !== conn.visible) {
        conn.visible = event.visible;
        this.broadcastPresence(conn.homeId, conn.userId);
      }
      this.maybeRecover(conn);
      return;
    }
    if (event.t === 'visibility') {
      conn.lastPingAt = now;
      if (typeof event.visible === 'boolean' && event.visible !== conn.visible) {
        conn.visible = event.visible;
        if (event.visible) conn.lastActiveAt = now;
        this.broadcastPresence(conn.homeId, conn.userId);
      }
      return;
    }
    if (event.t === 'typing') {
      conn.lastPingAt = now;
      conn.lastActiveAt = now;
      if (now - conn.lastTypingAt < 1200) return;
      conn.lastTypingAt = now;
      this.sendToPartner(conn, { t: 'typing', userId: conn.userId, at: now });
    }
  }

  private maybeRecover(conn: Conn): void {
    this.touchPresence(conn.homeId, conn.userId, false);
  }

  private onClose(conn: Conn): void {
    if (!this.connections.has(conn.id)) return;
    this.connections.delete(conn.id);
    if (!this.hasConnections(conn.homeId, conn.userId)) {
      this.markLastSeen(conn.homeId, conn.userId);
    }
    this.broadcastPresence(conn.homeId, conn.userId);
    this.broadcast(conn.homeId, { t: 'presence', userId: conn.userId, presence: this.presenceOf(conn.homeId, conn.userId) });
  }

  private sweep(): void {
    const now = Date.now();
    for (const conn of [...this.connections.values()]) {
      if (now - conn.lastPingAt > STALE_AFTER) {
        try {
          conn.ws.close(4000, 'stale');
        } catch {
          /* ignore */
        }
        this.onClose(conn);
      }
    }
    // Broadcast idle/online transitions so the partner sees truthful presence.
    for (const conn of this.connections.values()) {
      const status = this.presenceOf(conn.homeId, conn.userId).status;
      const key = `${conn.homeId}:${conn.userId}`;
      if (this.lastStatus.get(key) !== status) {
        this.lastStatus.set(key, status);
        this.broadcast(conn.homeId, {
          t: 'presence',
          userId: conn.userId,
          presence: this.presenceOf(conn.homeId, conn.userId),
        });
      }
    }
  }

  /* ---------------------------------------------------------------- */

  private otherMemberIds(homeId: string, userId: string): string[] {
    const row = one<{ user_id: string }>(
      'SELECT user_id FROM home_members WHERE home_id = ? AND user_id != ?',
      homeId,
      userId,
    );
    return row ? [row.user_id] : [];
  }

  private hasConnections(homeId: string, userId: string): boolean {
    const now = Date.now();
    for (const conn of this.connections.values()) {
      if (conn.homeId === homeId && conn.userId === userId && now - conn.lastPingAt <= STALE_AFTER) {
        return true;
      }
    }
    return false;
  }

  presenceOf(homeId: string, userId: string): PresenceView {
    const now = Date.now();
    const mine: Conn[] = [];
    for (const conn of this.connections.values()) {
      if (conn.homeId === homeId && conn.userId === userId && now - conn.lastPingAt <= STALE_AFTER) {
        mine.push(conn);
      }
    }
    const stored = one<PresenceRow>(
      'SELECT last_seen_at, last_active_at FROM member_presence WHERE home_id = ? AND user_id = ?',
      homeId,
      userId,
    );
    if (!mine.length) {
      return {
        status: 'offline',
        lastSeenAt: stored?.last_seen_at ?? null,
        lastActiveAt: stored?.last_active_at ?? null,
      };
    }
    const visible = mine.some((c) => c.visible);
    const lastActiveAt = Math.max(...mine.map((c) => c.lastActiveAt));
    const status: PresenceStatus = !visible
      ? 'away'
      : now - lastActiveAt > config.idleAfterMs
        ? 'idle'
        : 'online';
    return {
      status,
      lastSeenAt: stored?.last_seen_at ?? null,
      lastActiveAt,
    };
  }

  presenceSnapshot(homeId: string): PresenceUpdate[] {
    const ids = new Set<string>();
    for (const conn of this.connections.values()) {
      if (conn.homeId === homeId) ids.add(conn.userId);
    }
    return [...ids].map((userId) => ({ userId, ...this.presenceOf(homeId, userId) }));
  }

  private touchPresence(homeId: string, userId: string, seen: boolean): void {
    if (!this.isStillMember(homeId, userId)) return;
    const stamp = Date.now();
    try {
      run(
        `INSERT INTO member_presence (home_id, user_id, last_seen_at, last_active_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(home_id, user_id) DO UPDATE SET
           last_seen_at = COALESCE(excluded.last_seen_at, member_presence.last_seen_at),
           last_active_at = excluded.last_active_at,
           updated_at = excluded.updated_at`,
        homeId,
        userId,
        seen ? stamp : null,
        stamp,
        stamp,
      );
    } catch (error) {
      console.error('[presence] update failed', error);
    }
  }

  private markLastSeen(homeId: string, userId: string): void {
    if (!this.isStillMember(homeId, userId)) return;
    const stamp = Date.now();
    try {
      run(
        `INSERT INTO member_presence (home_id, user_id, last_seen_at, last_active_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(home_id, user_id) DO UPDATE SET
           last_seen_at = excluded.last_seen_at,
           updated_at = excluded.updated_at`,
        homeId,
        userId,
        stamp,
        stamp,
        stamp,
      );
    } catch (error) {
      console.error('[presence] last-seen update failed', error);
    }
  }

  private isStillMember(homeId: string, userId: string): boolean {
    return Boolean(
      one('SELECT 1 AS x FROM home_members WHERE home_id = ? AND user_id = ?', homeId, userId),
    );
  }

  /** Close every socket for an account after it leaves or is deleted. */
  closeUser(userId: string): void {
    for (const conn of [...this.connections.values()]) {
      if (conn.userId !== userId) continue;
      try {
        conn.ws.close(4001, 'account closed');
      } catch {
        /* ignore */
      }
      this.onClose(conn);
    }
  }

  private broadcastPresence(homeId: string, userId: string): void {
    this.broadcast(homeId, { t: 'presence', userId, presence: this.presenceOf(homeId, userId) });
  }

  send(conn: Conn, event: ServerEvent): void {
    if (conn.ws.readyState === WebSocket.OPEN) conn.ws.send(JSON.stringify(event));
  }

  sendTo(homeId: string, userId: string, event: ServerEvent): void {
    for (const conn of this.connections.values()) {
      if (conn.homeId === homeId && conn.userId === userId) this.send(conn, event);
    }
  }

  broadcast(homeId: string, event: ServerEvent, exceptUserId?: string): void {
    for (const conn of this.connections.values()) {
      if (conn.homeId !== homeId) continue;
      if (exceptUserId && conn.userId === exceptUserId) continue;
      this.send(conn, event);
    }
  }

  private sendToPartner(conn: Conn, event: ServerEvent): void {
    for (const other of this.connections.values()) {
      if (other.homeId === conn.homeId && other.userId !== conn.userId) this.send(other, event);
    }
  }

  /** Used when a REST call changes durable state that the partner must see. */
  notifyState(homeId: string, userId: string, state: MemberState): void {
    this.broadcast(homeId, { t: 'state', userId, state }, userId);
  }

  closeAll(): void {
    if (this.sweeper) clearInterval(this.sweeper);
    for (const conn of this.connections.values()) {
      try {
        conn.ws.close(1001, 'server closing');
      } catch {
        /* ignore */
      }
    }
    this.connections.clear();
  }
}

export const hub = new Hub();

export function presenceFor(homeId: string, userId: string): PresenceView {
  return hub.presenceOf(homeId, userId);
}
