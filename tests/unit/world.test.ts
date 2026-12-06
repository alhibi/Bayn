import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HOME_CONFIG,
  DOORWAYS,
  NAV_BY_ID,
  findPath,
  isSeat,
  isWalkable,
  roomOfNav,
  validateHomeConfig,
} from '../../shared/world';

function assertValidPath(path: string[]): void {
  expect(path.length).toBeGreaterThan(1);
  for (const id of path) expect(NAV_BY_ID[id]).toBeTruthy();
  for (let i = 1; i < path.length; i++) {
    expect(isWalkable(path[i - 1], path[i])).toBe(true);
  }
}

describe('navigation graph', () => {
  it('walks from the front door to the sofa', () => {
    const result = findPath('l.entry', 'l.sofaB');
    expect(result.reachable).toBe(true);
    if (!result.reachable) return;
    assertValidPath(result.path);
    expect(result.path[0]).toBe('l.entry');
    expect(result.path.at(-1)).toBe('l.sofaB');
    expect(result.cost).toBeGreaterThan(0);
  });

  it('crosses rooms only through doorways', () => {
    const result = findPath('l.entry', 'o.seat');
    expect(result.reachable).toBe(true);
    if (!result.reachable) return;
    assertValidPath(result.path);
    expect(result.path).toContain('l.doorBalcony');
    expect(result.path).toContain('o.door');
    expect(result.path.at(-1)).toBe('o.seat');
  });

  it('finds a route from the kitchen to the bed', () => {
    const result = findPath('k.stove', 'b.bedA');
    expect(result.reachable).toBe(true);
    if (!result.reachable) return;
    assertValidPath(result.path);
    expect(result.path).toContain('k.door');
    expect(result.path).toContain('b.door');
    expect(result.path.at(-1)).toBe('b.bedA');
  });

  it('distinguishes already-there from failure', () => {
    const here = findPath('l.center', 'l.center');
    expect(here).toEqual({ reachable: true, path: ['l.center'], cost: 0 });
  });

  it('reports invalid nodes without inventing a route', () => {
    expect(findPath('l.center', 'nope')).toEqual({ reachable: false, reason: 'invalid-node' });
    expect(findPath('nope', 'l.center')).toEqual({ reachable: false, reason: 'invalid-node' });
  });

  it('reports no route when a required node is blocked', () => {
    expect(findPath('l.center', 'l.sofaA', { blocked: ['l.rug'] })).toEqual({
      reachable: false,
      reason: 'unreachable',
    });
    expect(findPath('l.center', 'l.sofaA', { blocked: ['l.center'] })).toEqual({
      reachable: false,
      reason: 'blocked',
    });
  });

  it('reports unreachable rooms when every entrance is closed', () => {
    const result = findPath('l.entry', 'b.bedA', {
      blocked: ['l.doorBedroom', 'b.door'],
    });
    expect(result).toEqual({ reachable: false, reason: 'unreachable' });
  });

  it('defines every doorway with portals on both sides', () => {
    for (const doorway of DOORWAYS) {
      expect(NAV_BY_ID[doorway.navFrom]?.room).toBe(doorway.from);
      expect(NAV_BY_ID[doorway.navTo]?.room).toBe(doorway.to);
      const outbound = findPath(doorway.navFrom, doorway.navTo);
      const inbound = findPath(doorway.navTo, doorway.navFrom);
      expect(outbound.reachable).toBe(true);
      expect(inbound.reachable).toBe(true);
      expect(doorway.opensInto).toBe(doorway.to);
    }
  });

  it('reports rooms and seats from the shared vocabulary', () => {
    expect(roomOfNav('b.bedA')).toBe('bedroom');
    expect(roomOfNav('nope')).toBeNull();
    expect(isSeat('b.bedA')).toBe(true);
    expect(isSeat('b.center')).toBe(false);
  });
});

describe('home configuration', () => {
  it('accepts the default configuration', () => {
    expect(validateHomeConfig(DEFAULT_HOME_CONFIG)).toEqual(DEFAULT_HOME_CONFIG);
  });

  it('rejects values outside the curated palettes', () => {
    expect(validateHomeConfig({ ...DEFAULT_HOME_CONFIG, lamp: 'neon' })).toBeNull();
    expect(validateHomeConfig({ ...DEFAULT_HOME_CONFIG, rug: 'invisible' })).toBeNull();
  });

  it('rejects incomplete configuration', () => {
    const { art, ...rest } = DEFAULT_HOME_CONFIG;
    void art;
    expect(validateHomeConfig(rest)).toBeNull();
  });
});
