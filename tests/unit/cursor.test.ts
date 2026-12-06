import { describe, expect, it } from 'vitest';
import { decodeMessageCursor, encodeMessageCursor } from '../../worker/cursor';

describe('message cursor', () => {
  it('round-trips a compound cursor with the row id intact', () => {
    const cursor = { createdAt: 1_765_000_000_123, id: '0b0c1d2e-aaaa-bbbb-cccc-1234567890ab' };
    expect(decodeMessageCursor(encodeMessageCursor(cursor))).toEqual(cursor);
  });

  it('distinguishes rows that share a timestamp', () => {
    const at = 1_765_000_000_123;
    expect(encodeMessageCursor({ createdAt: at, id: 'a' })).not.toBe(
      encodeMessageCursor({ createdAt: at, id: 'b' }),
    );
  });

  it('rejects malformed or unsafe cursors instead of guessing', () => {
    expect(decodeMessageCursor(null)).toBeNull();
    expect(decodeMessageCursor('')).toBeNull();
    expect(decodeMessageCursor('123')).toBeNull();
    expect(decodeMessageCursor(':abc')).toBeNull();
    expect(decodeMessageCursor('123:')).toBeNull();
    expect(decodeMessageCursor('abc:def')).toBeNull();
    expect(decodeMessageCursor('-1:abc')).toBeNull();
    expect(decodeMessageCursor('12:has space')).toBeNull();
    expect(decodeMessageCursor("12:id' OR 1=1--")).toBeNull();
    expect(decodeMessageCursor(`${'9'.repeat(17)}:abc`)).toBeNull();
  });
});
