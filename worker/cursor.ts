/**
 * Opaque conversation cursor.
 *
 * A timestamp alone is not a stable page boundary: two messages can share a
 * millisecond, and `created_at < before` would then skip the second one. The
 * cursor therefore carries both the sort timestamp and the row id, matching
 * the `(created_at, id)` ordering used by the query.
 */
export interface MessageCursor {
  createdAt: number;
  id: string;
}

const CURSOR_PATTERN = /^(\d{1,16}):([A-Za-z0-9-]{1,64})$/;

export function encodeMessageCursor(cursor: MessageCursor): string {
  return `${cursor.createdAt}:${cursor.id}`;
}

export function decodeMessageCursor(raw: string | null | undefined): MessageCursor | null {
  if (!raw) return null;
  const match = CURSOR_PATTERN.exec(raw);
  if (!match) return null;
  const createdAt = Number(match[1]);
  if (!Number.isFinite(createdAt) || createdAt < 0) return null;
  return { createdAt, id: match[2] };
}
