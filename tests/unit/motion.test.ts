import { describe, expect, it } from 'vitest';
import { NAV_BY_ID } from '../../shared/world';
import { ActorMotion } from '../../src/scene/motion';

const T0 = 10_000;

function runUntil(motion: ActorMotion, at: number, step = 50): ReturnType<ActorMotion['update']> {
  const events: ReturnType<ActorMotion['update']> = [];
  let now = at;
  while (motion.isMoving && now < at + 30_000) {
    now += step;
    events.push(...motion.update(now));
  }
  return events;
}

describe('actor motion contract', () => {
  it('reports reachable results with a valid path', () => {
    const motion = new ActorMotion('l.entry');
    const result = motion.moveTo('l.sofaA', T0);
    expect(result.ok).toBe(true);
    expect(motion.state.status).toBe('moving');
    const events = runUntil(motion, T0);
    expect(events.some((event) => event.type === 'arrived')).toBe(true);
    expect(motion.currentNav).toBe('l.sofaA');
    expect(motion.state.status).toBe('idle');
  });

  it('never teleports for an invalid node', () => {
    const motion = new ActorMotion('l.entry');
    const before = motion.position;
    const result = motion.moveTo('does.not.exist', T0);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid-node');
    expect(motion.position).toEqual(before);
    expect(motion.currentNav).toBe('l.entry');
  });

  it('never teleports when the route is unreachable', () => {
    const motion = new ActorMotion('l.entry');
    const before = motion.position;
    const result = motion.moveTo('l.sofaA', T0, {
      blocked: ['l.center', 'l.window', 'l.doorBedroom'],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('unreachable');
    expect(motion.position).toEqual(before);
    expect(motion.state.status).toBe('blocked');
    expect(motion.currentNav).toBe('l.entry');
  });

  it('does not claim the destination room while still walking', () => {
    const motion = new ActorMotion('l.entry');
    motion.moveTo('k.counter', T0);
    motion.update(T0 + 120);
    expect(motion.currentRoom).toBe('living');
    expect(motion.targetRoom).toBe('kitchen');
    expect(motion.currentNav).not.toBe('k.counter');
  });

  it('keeps a retargeted route continuous from the live position', () => {
    const motion = new ActorMotion('l.entry');
    motion.moveTo('l.sofaA', T0);
    motion.update(T0 + 400);
    const live = motion.position;
    const retarget = motion.moveTo('k.counter', T0 + 420);
    expect(retarget.ok).toBe(true);
    const firstSegmentStart = motion.update(T0 + 430);
    expect(firstSegmentStart).toEqual([]);
    const next = motion.position;
    expect(Math.hypot(next.x - live.x, next.z - live.z)).toBeLessThan(0.4);
    const events = runUntil(motion, T0 + 430);
    expect(events.some((event) => event.type === 'arrived')).toBe(true);
    expect(motion.currentNav).toBe('k.counter');
  });

  it('ignores a stale completion after a newer command', () => {
    const motion = new ActorMotion('l.entry');
    const first = motion.moveTo('l.sofaA', T0);
    motion.update(T0 + 300);
    const second = motion.moveTo('b.bedA', T0 + 320);
    expect(second.movementId).toBeGreaterThan(first.movementId);
    const events = runUntil(motion, T0 + 330);
    expect(events.every((event) => event.movementId === second.movementId)).toBe(true);
    expect(motion.currentNav).toBe('b.bedA');
  });

  it('stops mid-edge without teleporting when retargeting fails', () => {
    const motion = new ActorMotion('l.entry');
    motion.moveTo('l.sofaA', T0);
    motion.update(T0 + 350);
    const mid = motion.position;
    const result = motion.moveTo('b.bedA', T0 + 360, { blocked: ['l.center'] });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('blocked');
    expect(motion.position.x).toBeCloseTo(mid.x, 5);
    expect(motion.position.z).toBeCloseTo(mid.z, 5);
    expect(motion.isMoving).toBe(false);
    expect(motion.currentNav).not.toBe('b.bedA');
  });

  it('treats already-there as success, not as a failed route', () => {
    const motion = new ActorMotion('b.bedA');
    const result = motion.moveTo('b.bedA', T0);
    expect(result.ok).toBe(true);
    expect(result.alreadyThere).toBe(true);
    expect(motion.currentNav).toBe('b.bedA');
  });

  it('snaps only on an explicit server correction', () => {
    const motion = new ActorMotion('l.entry');
    motion.moveTo('o.seat', T0);
    motion.update(T0 + 200);
    motion.snapTo('o.seat');
    expect(motion.currentNav).toBe('o.seat');
    expect(motion.position.x).toBe(NAV_BY_ID['o.seat'].x);
    expect(motion.position.z).toBe(NAV_BY_ID['o.seat'].z);
    expect(motion.isMoving).toBe(false);
  });

  it('reports both sides of a threshold while crossing it', () => {
    const motion = new ActorMotion('l.doorBedroom');
    motion.moveTo('b.center', T0);
    motion.update(T0 + 100);
    const rooms = motion.visibleRooms();
    expect(rooms.has('living')).toBe(true);
    expect(rooms.has('bedroom')).toBe(true);
  });
});
