import { describe, expect, it } from 'vitest';
import { outbox } from '../../src/lib/outbox';

describe('durable outbox', () => {
  it('degrades to an honest no-op when IndexedDB is unavailable', async () => {
    // The unit environment has no indexedDB. Every operation must resolve
    // without throwing and must report that it did not persist anything.
    expect(await outbox.available()).toBe(false);
    expect(await outbox.list('home', 'user')).toEqual([]);
    expect(
      await outbox.put({
        clientId: 'client',
        homeId: 'home',
        userId: 'user',
        body: 'hello',
        createdAt: 1,
        state: 'queued',
        attempts: 0,
        lastAttemptAt: null,
        error: null,
      }),
    ).toBe(false);
    expect(await outbox.patch('client', { state: 'sending' })).toBe(false);
    expect(await outbox.remove('client')).toBe(false);
    expect(await outbox.clearUser('user')).toBe(false);
  });
});
