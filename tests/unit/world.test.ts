import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HOME_CONFIG,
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
    const path = findPath('l.entry', 'l.sofaB');
    assertValidPath(path);
    expect(path[0]).toBe('l.entry');
    expect(path.at(-1)).toBe('l.sofaB');
  });

  it('crosses rooms only through doorways', () => {
    const path = findPath('l.entry', 'o.seat');
    assertValidPath(path);
    expect(path).toContain('l.doorBalcony');
    expect(path).toContain('o.door');
    expect(path.at(-1)).toBe('o.seat');
  });

  it('finds a route from the kitchen to the bed', () => {
    const path = findPath('k.stove', 'b.bedA');
    assertValidPath(path);
    expect(path).toContain('k.door');
    expect(path).toContain('b.door');
    expect(path.at(-1)).toBe('b.bedA');
  });

  it('returns the start node when already there', () => {
    expect(findPath('l.center', 'l.center')).toEqual(['l.center']);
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
