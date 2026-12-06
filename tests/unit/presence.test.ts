import { describe, expect, it } from 'vitest';
import type { PresenceView } from '../../shared/types';
import { reconcilePresenceSnapshot } from '../../src/lib/socket';

function previous(entries: [string, PresenceView][]): Map<string, PresenceView> {
  return new Map(entries);
}

describe('presence snapshot reconciliation', () => {
  it('marks a partner who disappears from a complete snapshot offline with last-seen', () => {
    const before = previous([
      ['partner', { status: 'online', lastSeenAt: null, lastActiveAt: 1000 }],
    ]);
    const updates = reconcilePresenceSnapshot(before, [], 'self', 50_000);
    expect(updates).toEqual([
      {
        userId: 'partner',
        status: 'offline',
        lastSeenAt: 50_000,
        lastActiveAt: 1000,
      },
    ]);
  });

  it('keeps members present in the snapshot and does not duplicate them', () => {
    const before = previous([
      ['a', { status: 'online', lastSeenAt: null, lastActiveAt: 1000 }],
      ['b', { status: 'online', lastSeenAt: null, lastActiveAt: 1000 }],
    ]);
    const updates = reconcilePresenceSnapshot(
      before,
      [
        { connectionId: 'c1', userId: 'a', data: { visible: true, lastActiveAt: 49_000 } },
        { connectionId: 'c2', userId: 'b', data: { visible: false, lastActiveAt: 40_000 } },
      ],
      'self',
      50_000,
    );
    expect(updates).toHaveLength(2);
    expect(updates.find((update) => update.userId === 'a')?.status).toBe('online');
    expect(updates.find((update) => update.userId === 'b')?.status).toBe('away');
  });

  it('marks a stale foreground member idle instead of online', () => {
    const updates = reconcilePresenceSnapshot(
      new Map(),
      [{ connectionId: 'c1', userId: 'a', data: { visible: true, lastActiveAt: 10_000 } }],
      'self',
      200_000,
    );
    expect(updates[0]).toMatchObject({ status: 'idle', lastActiveAt: 10_000 });
  });

  it('never emits the signed-in user as a partner', () => {
    const updates = reconcilePresenceSnapshot(
      new Map(),
      [
        { connectionId: 'mine', userId: 'self', data: { visible: true, lastActiveAt: 1 } },
        { connectionId: 'theirs', userId: 'partner', data: { visible: true, lastActiveAt: 1 } },
      ],
      'self',
      2,
    );
    expect(updates.map((update) => update.userId)).toEqual(['partner']);
  });

  it('is stable when an already-offline member is still missing', () => {
    const before = previous([
      ['partner', { status: 'offline', lastSeenAt: 100, lastActiveAt: 50 }],
    ]);
    expect(reconcilePresenceSnapshot(before, [], 'self', 500)).toEqual([]);
  });
});
