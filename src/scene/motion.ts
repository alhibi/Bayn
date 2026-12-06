import type { RoomId } from '../../shared/types';
import { NAV_BY_ID, findPath, roomOfNav, type PathFailureReason } from '../../shared/world';

/**
 * The movement lifecycle of one character, kept deliberately independent of
 * Three.js so it can be tested without a renderer.
 *
 * A character has a last *reached* location and a separate intended target.
 * Current location only advances when a segment is actually completed; an
 * unreachable target never moves the body.
 */

export type MovementStatus = 'idle' | 'moving' | 'blocked';

export interface MovementState {
  currentNav: string;
  targetNav: string;
  status: MovementStatus;
  movementId: number;
  routeVersion: number;
  blockedReason: PathFailureReason | null;
  arrivedAt: number | null;
}

export type MovementEvent =
  | { type: 'node'; nav: string; movementId: number; room: RoomId }
  | { type: 'arrived'; nav: string; movementId: number; room: RoomId; at: number }
  | { type: 'blocked'; reason: PathFailureReason; movementId: number; at: number };

export interface MoveResult {
  ok: boolean;
  movementId: number;
  reason?: PathFailureReason;
  /** true when the actor was already standing at the requested node */
  alreadyThere?: boolean;
}

interface Segment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  start: number;
  duration: number;
  node: string;
  movementId: number;
}

const WALK_SPEED = 0.95;
/** Shortest visual segment; prevents a one-frame snap between close nodes. */
const MIN_SEGMENT_MS = 180;

function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export class ActorMotion {
  private nav: string;
  private target: string;
  private status: MovementStatus = 'idle';
  private movementId = 0;
  private routeVersion = 0;
  private blockedReason: PathFailureReason | null = null;
  private arrivedAt: number | null = null;
  private segments: Segment[] = [];
  private x: number;
  private z: number;
  private facing: 1 | -1 = 1;
  /** Node whose coordinates the body last truly occupied. */
  private safeNode: string;

  constructor(navId: string) {
    const node = NAV_BY_ID[navId] ?? NAV_BY_ID['l.entry'];
    this.nav = node.id;
    this.target = node.id;
    this.safeNode = node.id;
    this.x = node.x;
    this.z = node.z;
  }

  get state(): MovementState {
    return {
      currentNav: this.nav,
      targetNav: this.target,
      status: this.status,
      movementId: this.movementId,
      routeVersion: this.routeVersion,
      blockedReason: this.blockedReason,
      arrivedAt: this.arrivedAt,
    };
  }

  get currentNav(): string {
    return this.nav;
  }

  get targetNav(): string {
    return this.target;
  }

  get currentRoom(): RoomId {
    return roomOfNav(this.nav) ?? 'living';
  }

  get targetRoom(): RoomId {
    return roomOfNav(this.target) ?? this.currentRoom;
  }

  get isMoving(): boolean {
    return this.segments.length > 0;
  }

  get position(): { x: number; z: number; facing: 1 | -1 } {
    return { x: this.x, z: this.z, facing: this.facing };
  }

  get isSeated(): boolean {
    return this.status === 'idle' && Boolean(NAV_BY_ID[this.nav]?.seat);
  }

  /** Rooms this body physically occupies right now (including a segment in progress). */
  visibleRooms(): Set<RoomId> {
    const rooms = new Set<RoomId>();
    const current = roomOfNav(this.nav);
    if (current) rooms.add(current);
    for (const segment of this.segments) {
      const room = roomOfNav(segment.node);
      if (room) rooms.add(room);
    }
    if (this.status === 'moving') {
      // An actor crossing a threshold is legible from both adjoining rooms.
      const targetRoom = roomOfNav(this.target);
      if (targetRoom) rooms.add(targetRoom);
    }
    return rooms;
  }

  private nearestKnownNode(): string {
    let best = this.safeNode;
    let bestDistance = Infinity;
    const candidates = new Set<string>([this.safeNode, this.nav, ...this.segments.map((s) => s.node)]);
    for (const id of candidates) {
      const node = NAV_BY_ID[id];
      if (!node) continue;
      const d = distance(this.x, this.z, node.x, node.z);
      if (d < bestDistance) {
        bestDistance = d;
        best = id;
      }
    }
    return best;
  }

  /**
   * Request a destination. A new request supersedes the old movement id, so any
   * late completion from the previous route is ignored by the caller.
   */
  moveTo(navId: string, at: number, options: { blocked?: Iterable<string> } = {}): MoveResult {
    const node = NAV_BY_ID[navId];
    if (!node) {
      this.status = 'blocked';
      this.blockedReason = 'invalid-node';
      this.movementId += 1;
      return { ok: false, movementId: this.movementId, reason: 'invalid-node' };
    }

    // A repeated tap on the destination must not restart or jitter the walk.
    if (navId === this.target && this.isMoving) {
      return { ok: true, movementId: this.movementId };
    }
    if (navId === this.nav && !this.isMoving) {
      this.target = navId;
      this.status = 'idle';
      this.blockedReason = null;
      this.arrivedAt = at;
      this.movementId += 1;
      this.routeVersion += 1;
      return { ok: true, movementId: this.movementId, alreadyThere: true };
    }

    const wasMoving = this.segments.length > 0;
    const origin = wasMoving ? this.segments[0].node : this.nearestKnownNode();
    const projected = findPath(origin, navId, options);
    if (!projected.reachable) {
      // Do not teleport and do not silently keep walking somewhere else: stop
      // where the body actually is and report the failure.
      this.segments = [];
      this.status = 'blocked';
      this.target = navId;
      this.blockedReason = projected.reason;
      this.arrivedAt = null;
      this.movementId += 1;
      this.routeVersion += 1;
      return { ok: false, movementId: this.movementId, reason: projected.reason };
    }

    this.movementId += 1;
    this.routeVersion += 1;
    this.target = navId;
    this.blockedReason = null;
    this.arrivedAt = null;

    const path = projected.path;
    const segments: Segment[] = [];
    let fromX = this.x;
    let fromZ = this.z;
    let start = at;

    // When retargeting mid-edge, walk from the interpolated body position back
    // onto the next valid node of the new route, never from a stale node.
    for (const id of path) {
      const next = NAV_BY_ID[id];
      if (!next) continue;
      if (distance(fromX, fromZ, next.x, next.z) < 0.02) {
        this.nav = next.id;
        this.safeNode = next.id;
        fromX = next.x;
        fromZ = next.z;
        continue;
      }
      const length = distance(fromX, fromZ, next.x, next.z);
      const duration = Math.max(MIN_SEGMENT_MS, (length / WALK_SPEED) * 1000);
      segments.push({
        x0: fromX,
        z0: fromZ,
        x1: next.x,
        z1: next.z,
        start,
        duration,
        node: next.id,
        movementId: this.movementId,
      });
      start += duration;
      fromX = next.x;
      fromZ = next.z;
    }

    if (!segments.length) {
      this.status = 'idle';
      this.arrivedAt = at;
      this.segments = [];
      return { ok: true, movementId: this.movementId, alreadyThere: true };
    }

    this.segments = segments;
    this.status = 'moving';
    return { ok: true, movementId: this.movementId };
  }

  /** Advance the body along its current route. Safe to call every frame. */
  update(at: number): MovementEvent[] {
    const events: MovementEvent[] = [];
    while (this.segments.length) {
      const segment = this.segments[0];
      const progress = (at - segment.start) / segment.duration;
      if (progress >= 1) {
        this.x = segment.x1;
        this.z = segment.z1;
        this.nav = segment.node;
        this.safeNode = segment.node;
        this.segments.shift();
        const room = roomOfNav(segment.node);
        if (room) events.push({ type: 'node', nav: segment.node, movementId: segment.movementId, room });
        if (!this.segments.length) {
          this.status = 'idle';
          this.target = this.nav;
          this.arrivedAt = at;
          if (room) {
            events.push({
              type: 'arrived',
              nav: this.nav,
              movementId: segment.movementId,
              room,
              at,
            });
          }
        }
        continue;
      }
      const eased = Math.max(0, progress);
      this.x = segment.x0 + (segment.x1 - segment.x0) * eased;
      this.z = segment.z0 + (segment.z1 - segment.z0) * eased;
      if (Math.abs(segment.x1 - segment.x0) > 0.04) {
        this.facing = segment.x1 < segment.x0 ? -1 : 1;
      }
      break;
    }
    return events;
  }

  /** Place the body at a node immediately (initial sync, server correction). */
  snapTo(navId: string): void {
    const node = NAV_BY_ID[navId] ?? NAV_BY_ID['l.entry'];
    this.nav = node.id;
    this.target = node.id;
    this.safeNode = node.id;
    this.x = node.x;
    this.z = node.z;
    this.segments = [];
    this.status = 'idle';
    this.blockedReason = null;
    this.arrivedAt = null;
    this.movementId += 1;
    this.routeVersion += 1;
  }
}
