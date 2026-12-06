import type {
  GiftKind,
  MemoryView,
  MessageView,
  RitualKind,
  WishCategory,
  WishStatus,
} from '../shared/types';
import { NAV_BY_ID, RITUAL_PROMPTS } from '../shared/world';
import { hitLimit } from './auth';
import { voiceHomeMaxBytes, voiceMaxBytes, voiceMaxMs } from './config';
import { all, newId, now, one, run } from './db';
import {
  ApiError,
  optionalStr,
  readRawBody,
  requireMembership,
  requireUser,
  str,
  type Ctx,
} from './http';
import { publish } from './realtime';
import { extensionFor, saveVoiceFile, voiceKey, voiceResponse } from './storage';
import {
  getMessage,
  serializeGift,
  serializeMemory,
  serializeRitual,
  serializeWish,
} from './views';
import { router } from './routes';

interface MessageRow {
  id: string;
  sender_id: string;
  kind: 'text' | 'voice' | 'system';
  body: string | null;
  client_id: string | null;
  created_at: number;
  deleted_at: number | null;
}

function body(ctx: Ctx): Record<string, unknown> {
  return (ctx.body ?? {}) as Record<string, unknown>;
}

const REACTIONS = ['❤️', '🌿', '☕', '✨', '😌', '🫂', '🌙', '😂'];

/* ------------------------------------------------------------------ */
/* Text messages                                                       */
/* ------------------------------------------------------------------ */

router.add('GET', '/api/messages', async (ctx) => {
  const membership = requireMembership(ctx);
  const limitRaw = Number(ctx.query.get('limit') ?? 40);
  const limit = Math.max(1, Math.min(60, Number.isFinite(limitRaw) ? limitRaw : 40));
  const before = Number(ctx.query.get('before') ?? 0);
  const rows = await all<MessageRow>(
    ctx.db,
    `SELECT * FROM messages
     WHERE home_id = ? ${before > 0 ? 'AND created_at < ?' : ''}
     ORDER BY created_at DESC LIMIT ?`,
    membership.homeId,
    ...(before > 0 ? [before] : []),
    limit,
  );
  return {
    messages: await Promise.all(rows.reverse().map((row) => getMessage(ctx.db, row.id))),
    hasMore: rows.length === limit,
  };
});

router.add('POST', '/api/messages', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  if (!(await hitLimit(ctx.db, `message:${user.id}`, 60, 60_000))) {
    throw new ApiError(429, 'Too many messages. Take a breath and try again.', 'rate_limited');
  }
  const input = body(ctx);
  const clientId = str(input.clientId, 'Client id', { max: 80 });
  const text = str(input.body, 'Message', { min: 1, max: 4000 });
  const existing = await one<MessageRow>(
    ctx.db,
    'SELECT * FROM messages WHERE home_id = ? AND client_id = ?',
    membership.homeId,
    clientId,
  );
  if (existing) return { message: await getMessage(ctx.db, existing.id), duplicate: true };
  const id = newId();
  const createdAt = now();
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO messages (id, home_id, sender_id, kind, body, client_id, created_at)
         VALUES (?, ?, ?, 'text', ?, ?, ?)`,
      )
      .bind(id, membership.homeId, user.id, text, clientId, createdAt),
    ctx.db
      .prepare(
        `INSERT INTO read_states (home_id, user_id, last_read_at) VALUES (?, ?, ?)
         ON CONFLICT(home_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
      )
      .bind(membership.homeId, user.id, createdAt),
  ]);
  const message = (await getMessage(ctx.db, id)) as MessageView;
  publish(ctx, { t: 'message', message });
  return { message };
});

router.add('POST', '/api/messages/:id/reactions', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const emoji = str(body(ctx).emoji, 'Reaction', { max: 8 });
  if (!REACTIONS.includes(emoji)) {
    throw new ApiError(400, 'That reaction is not available.', 'invalid_reaction');
  }
  const message = await one<MessageRow>(
    ctx.db,
    'SELECT * FROM messages WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!message) throw new ApiError(404, 'Message not found.', 'not_found');
  const existing = await one(
    ctx.db,
    'SELECT 1 AS x FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
    message.id,
    user.id,
    emoji,
  );
  if (existing) {
    await run(
      ctx.db,
      'DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
      message.id,
      user.id,
      emoji,
    );
  } else {
    await run(
      ctx.db,
      'INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)',
      message.id,
      user.id,
      emoji,
      now(),
    );
  }
  const fresh = (await getMessage(ctx.db, message.id)) as MessageView;
  publish(ctx, { t: 'message:update', message: fresh });
  return { message: fresh };
});

router.add('DELETE', '/api/messages/:id', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const message = await one<MessageRow>(
    ctx.db,
    'SELECT * FROM messages WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!message) throw new ApiError(404, 'Message not found.', 'not_found');
  if (message.sender_id !== user.id) {
    throw new ApiError(403, 'You can only delete your own messages.', 'forbidden');
  }
  const voice = await one<{ file_name: string }>(
    ctx.db,
    'SELECT file_name FROM voice_messages WHERE message_id = ?',
    message.id,
  );
  if (voice) {
    await ctx.env.FILES.delete(voice.file_name).catch(() => undefined);
    await run(ctx.db, 'DELETE FROM voice_messages WHERE message_id = ?', message.id);
  }
  await run(
    ctx.db,
    'UPDATE messages SET deleted_at = ?, body = NULL WHERE id = ?',
    now(),
    message.id,
  );
  publish(ctx, { t: 'message:delete', id: message.id });
  return { ok: true };
});

router.add('POST', '/api/messages/read', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const at = Number(body(ctx).at);
  if (!Number.isFinite(at)) throw new ApiError(400, 'Invalid timestamp.', 'invalid_input');
  await run(
    ctx.db,
    `INSERT INTO read_states (home_id, user_id, last_read_at) VALUES (?, ?, ?)
     ON CONFLICT(home_id, user_id) DO UPDATE SET
       last_read_at = MAX(read_states.last_read_at, excluded.last_read_at)`,
    membership.homeId,
    user.id,
    at,
  );
  publish(ctx, { t: 'read', userId: user.id, at }, undefined, user.id);
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Voice messages                                                      */
/* ------------------------------------------------------------------ */

router.add(
  'POST',
  '/api/voice',
  async (ctx) => {
    const membership = requireMembership(ctx);
    const user = requireUser(ctx);
    if (!(await hitLimit(ctx.db, `voice:${user.id}`, 10, 60_000))) {
      throw new ApiError(429, 'Too many recordings. Try again in a minute.', 'rate_limited');
    }
    const mime = (ctx.request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const ext = extensionFor(mime);
    if (!ext) throw new ApiError(415, 'That audio format is not supported.', 'unsupported_audio');
    const durationMs = Number(ctx.request.headers.get('x-duration-ms'));
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      throw new ApiError(400, 'Recording duration is missing.', 'invalid_duration');
    }
    if (durationMs > voiceMaxMs(ctx.env)) {
      throw new ApiError(413, 'That voice message is too long.', 'too_long');
    }
    let peaks: number[] = [];
    try {
      const parsed = JSON.parse(ctx.request.headers.get('x-peaks') ?? '[]');
      if (Array.isArray(parsed)) {
        peaks = parsed
          .slice(0, 96)
          .map((value) => Math.max(0, Math.min(1, Number(value) || 0)));
      }
    } catch {
      peaks = [];
    }
    const clientId = (ctx.request.headers.get('x-client-id') ?? '').slice(0, 80);
    if (!clientId) throw new ApiError(400, 'Missing message id.', 'invalid_input');
    const existing = await one<MessageRow>(
      ctx.db,
      'SELECT * FROM messages WHERE home_id = ? AND client_id = ?',
      membership.homeId,
      clientId,
    );
    if (existing) return { message: await getMessage(ctx.db, existing.id), duplicate: true };

    const used =
      (
        await one<{ bytes: number }>(
          ctx.db,
          'SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM voice_messages WHERE home_id = ?',
          membership.homeId,
        )
      )?.bytes ?? 0;
    const declared = Number(ctx.request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > 0 && used + declared > voiceHomeMaxBytes(ctx.env)) {
      throw new ApiError(507, 'This home has reached its voice storage limit.', 'voice_quota');
    }

    const data = await readRawBody(ctx.request, voiceMaxBytes(ctx.env));
    if (data.byteLength < 512) {
      throw new ApiError(400, 'The recording was empty.', 'empty_audio');
    }
    if (used + data.byteLength > voiceHomeMaxBytes(ctx.env)) {
      throw new ApiError(507, 'This home has reached its voice storage limit.', 'voice_quota');
    }

    const messageId = newId();
    const voiceId = newId();
    const key = voiceKey(membership.homeId, voiceId, ext);
    const createdAt = now();
    await saveVoiceFile(ctx.env.FILES, key, data, mime, {
      homeId: membership.homeId,
      voiceId,
      messageId,
    });
    try {
      await ctx.db.batch([
        ctx.db
          .prepare(
            `INSERT INTO messages (id, home_id, sender_id, kind, body, client_id, created_at)
             VALUES (?, ?, ?, 'voice', NULL, ?, ?)`,
          )
          .bind(messageId, membership.homeId, user.id, clientId, createdAt),
        ctx.db
          .prepare(
            `INSERT INTO voice_messages (id, message_id, home_id, user_id, file_name, mime, duration_ms, size_bytes, peaks_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            voiceId,
            messageId,
            membership.homeId,
            user.id,
            key,
            mime,
            Math.round(durationMs),
            data.byteLength,
            JSON.stringify(peaks),
            createdAt,
          ),
        ctx.db
          .prepare(
            `INSERT INTO read_states (home_id, user_id, last_read_at) VALUES (?, ?, ?)
             ON CONFLICT(home_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
          )
          .bind(membership.homeId, user.id, createdAt),
      ]);
    } catch (error) {
      await ctx.env.FILES.delete(key).catch(() => undefined);
      throw error;
    }
    const message = (await getMessage(ctx.db, messageId)) as MessageView;
    publish(ctx, { t: 'message', message });
    return { message };
  },
  { raw: true },
);

router.add('GET', '/api/voice/:id/audio', async (ctx) => {
  const membership = requireMembership(ctx);
  const row = await one<{ file_name: string; mime: string }>(
    ctx.db,
    `SELECT v.file_name, v.mime FROM voice_messages v
     WHERE v.id = ? AND v.home_id = ?`,
    ctx.params.id,
    membership.homeId,
  );
  if (!row) throw new ApiError(404, 'Recording not found.', 'not_found');
  const response = await voiceResponse(ctx.env, ctx.request, row.file_name, row.mime);
  if (!response) throw new ApiError(410, 'That recording is no longer available.', 'gone');
  return response;
});

/* ------------------------------------------------------------------ */
/* Gifts and notes                                                     */
/* ------------------------------------------------------------------ */

const GIFT_KINDS: GiftKind[] = ['note', 'flower', 'giftbox', 'book', 'coffee', 'object'];

router.add('GET', '/api/gifts', async (ctx) => {
  const membership = requireMembership(ctx);
  const rows = await all<{
    id: string;
    from_user: string;
    to_user: string;
    kind: string;
    note: string | null;
    room: string;
    nav: string;
    created_at: number;
    opened_at: number | null;
  }>(
    ctx.db,
    'SELECT * FROM gifts WHERE home_id = ? ORDER BY created_at DESC LIMIT 60',
    membership.homeId,
  );
  return { gifts: rows.map(serializeGift) };
});

router.add('POST', '/api/gifts', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  if (!membership.partnerId) {
    throw new ApiError(409, 'Your home needs two people before you can leave a gift.', 'no_partner');
  }
  const input = body(ctx);
  const kind = str(input.kind, 'Gift', { max: 20 }) as GiftKind;
  if (!GIFT_KINDS.includes(kind)) throw new ApiError(400, 'That gift is not available.', 'invalid_gift');
  const note = optionalStr(input.note, 400);
  if ((kind === 'note' || kind === 'giftbox') && !note) {
    throw new ApiError(400, 'Write a few words with your gift.', 'note_required');
  }
  const room = str(input.room, 'Room', { max: 16 });
  const nav = str(input.nav, 'Place', { max: 40 });
  const node = NAV_BY_ID[nav];
  if (!node || node.room !== room) throw new ApiError(400, 'That place does not exist.', 'invalid_nav');
  const id = newId();
  const createdAt = now();
  await run(
    ctx.db,
    `INSERT INTO gifts (id, home_id, from_user, to_user, kind, note, room, nav, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    membership.homeId,
    user.id,
    membership.partnerId,
    kind,
    note,
    room,
    nav,
    createdAt,
  );
  const gift = serializeGift({
    id,
    from_user: user.id,
    to_user: membership.partnerId,
    kind,
    note,
    room,
    nav,
    created_at: createdAt,
    opened_at: null,
  });
  publish(ctx, { t: 'gift', gift });
  return { gift };
});

router.add('POST', '/api/gifts/:id/open', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const gift = await one<{ id: string; to_user: string; opened_at: number | null }>(
    ctx.db,
    'SELECT id, to_user, opened_at FROM gifts WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!gift) throw new ApiError(404, 'That gift is not here.', 'not_found');
  if (gift.to_user !== user.id) throw new ApiError(403, 'This gift is for someone else.', 'forbidden');
  if (!gift.opened_at) {
    const openedAt = now();
    await run(
      ctx.db,
      'UPDATE gifts SET opened_at = ?, opened_by = ? WHERE id = ?',
      openedAt,
      user.id,
      gift.id,
    );
    publish(ctx, { t: 'gift:open', id: gift.id, openedAt });
  }
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Memories                                                            */
/* ------------------------------------------------------------------ */

router.add('GET', '/api/memories', async (ctx) => {
  const membership = requireMembership(ctx);
  const rows = await all<{
    id: string;
    title: string;
    body: string | null;
    room: string | null;
    created_by: string;
    message_id: string | null;
    created_at: number;
  }>(
    ctx.db,
    'SELECT * FROM memories WHERE home_id = ? ORDER BY created_at DESC LIMIT 200',
    membership.homeId,
  );
  return { memories: rows.map(serializeMemory) };
});

router.add('POST', '/api/memories', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  const title = str(input.title, 'Title', { min: 1, max: 90 });
  const text = optionalStr(input.body, 1200);
  const room = optionalStr(input.room, 16);
  const messageId = optionalStr(input.messageId, 60);
  if (room && !['living', 'kitchen', 'bedroom', 'balcony'].includes(room)) {
    throw new ApiError(400, 'Unknown room.', 'invalid_room');
  }
  if (messageId) {
    const exists = await one(
      ctx.db,
      'SELECT id FROM messages WHERE id = ? AND home_id = ?',
      messageId,
      membership.homeId,
    );
    if (!exists) throw new ApiError(400, 'That message is not part of this home.', 'invalid_message');
  }
  const id = newId();
  const createdAt = now();
  await run(
    ctx.db,
    `INSERT INTO memories (id, home_id, title, body, room, created_by, message_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    membership.homeId,
    title,
    text,
    room,
    user.id,
    messageId,
    createdAt,
  );
  const memory = serializeMemory({
    id,
    title,
    body: text,
    room,
    created_by: user.id,
    message_id: messageId,
    created_at: createdAt,
  }) as MemoryView;
  publish(ctx, { t: 'memory', memory });
  return { memory };
});

router.add('DELETE', '/api/memories/:id', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const memory = await one<{ id: string; created_by: string }>(
    ctx.db,
    'SELECT id, created_by FROM memories WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!memory) throw new ApiError(404, 'Memory not found.', 'not_found');
  if (memory.created_by !== user.id) {
    throw new ApiError(403, 'Only the person who saved it can remove it.', 'forbidden');
  }
  await run(ctx.db, 'DELETE FROM memories WHERE id = ?', memory.id);
  const removed = serializeMemory({
    id: memory.id,
    title: '',
    body: null,
    room: null,
    created_by: user.id,
    message_id: null,
    created_at: now(),
  });
  publish(ctx, { t: 'memory', memory: removed, deleted: true });
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Wishlist                                                            */
/* ------------------------------------------------------------------ */

const WISH_CATEGORIES: WishCategory[] = ['place', 'food', 'film', 'activity', 'book', 'travel', 'dream'];
const WISH_STATUSES: WishStatus[] = ['open', 'done', 'archived'];

router.add('GET', '/api/wishlist', async (ctx) => {
  const membership = requireMembership(ctx);
  const rows = await all<{
    id: string;
    title: string;
    category: string;
    notes: string | null;
    status: string;
    created_by: string;
    created_at: number;
    completed_at: number | null;
  }>(
    ctx.db,
    'SELECT * FROM wishlist_items WHERE home_id = ? ORDER BY created_at DESC',
    membership.homeId,
  );
  return { wishes: rows.map(serializeWish) };
});

router.add('POST', '/api/wishlist', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  const title = str(input.title, 'Wish', { min: 1, max: 110 });
  const category = str(input.category ?? 'dream', 'Category', { max: 20 }) as WishCategory;
  if (!WISH_CATEGORIES.includes(category)) {
    throw new ApiError(400, 'Unknown category.', 'invalid_category');
  }
  const notes = optionalStr(input.notes, 500);
  const id = newId();
  const stamp = now();
  await run(
    ctx.db,
    `INSERT INTO wishlist_items (id, home_id, title, category, notes, status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
    id,
    membership.homeId,
    title,
    category,
    notes,
    user.id,
    stamp,
    stamp,
  );
  const wish = serializeWish({
    id,
    title,
    category,
    notes,
    status: 'open',
    created_by: user.id,
    created_at: stamp,
    completed_at: null,
  });
  publish(ctx, { t: 'wish', item: wish });
  return { wish };
});

router.add('PATCH', '/api/wishlist/:id', async (ctx) => {
  const membership = requireMembership(ctx);
  const input = body(ctx);
  const existing = await one<{
    id: string;
    title: string;
    category: string;
    notes: string | null;
    status: string;
    created_by: string;
    created_at: number;
    completed_at: number | null;
  }>(
    ctx.db,
    'SELECT * FROM wishlist_items WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!existing) throw new ApiError(404, 'Wish not found.', 'not_found');
  const title =
    input.title === undefined ? existing.title : str(input.title, 'Wish', { min: 1, max: 110 });
  const category =
    input.category === undefined ? existing.category : str(input.category, 'Category', { max: 20 });
  if (!WISH_CATEGORIES.includes(category as WishCategory)) {
    throw new ApiError(400, 'Unknown category.', 'invalid_category');
  }
  const notes = input.notes === undefined ? existing.notes : optionalStr(input.notes, 500);
  const status = (input.status === undefined ? existing.status : input.status) as WishStatus;
  if (!WISH_STATUSES.includes(status)) throw new ApiError(400, 'Unknown status.', 'invalid_status');
  const completedAt = status === 'done' ? (existing.completed_at ?? now()) : null;
  await run(
    ctx.db,
    `UPDATE wishlist_items SET title = ?, category = ?, notes = ?, status = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`,
    title,
    category,
    notes,
    status,
    completedAt,
    now(),
    existing.id,
  );
  const wish = serializeWish({
    id: existing.id,
    title,
    category,
    notes,
    status,
    created_by: existing.created_by,
    created_at: existing.created_at,
    completed_at: completedAt,
  });
  publish(ctx, { t: 'wish', item: wish });
  return { wish };
});

router.add('DELETE', '/api/wishlist/:id', async (ctx) => {
  const membership = requireMembership(ctx);
  const existing = await one<{
    id: string;
    title: string;
    category: string;
    notes: string | null;
    status: string;
    created_by: string;
    created_at: number;
    completed_at: number | null;
  }>(
    ctx.db,
    'SELECT * FROM wishlist_items WHERE id = ? AND home_id = ?',
    ctx.params.id,
    membership.homeId,
  );
  if (!existing) throw new ApiError(404, 'Wish not found.', 'not_found');
  await run(ctx.db, 'DELETE FROM wishlist_items WHERE id = ?', existing.id);
  publish(ctx, { t: 'wish', item: serializeWish(existing), deleted: true });
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Rituals                                                             */
/* ------------------------------------------------------------------ */

function dayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function weekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function promptFor(kind: RitualKind, period: string): string {
  const prompts = RITUAL_PROMPTS[kind];
  return prompts[hash(`${kind}:${period}`) % prompts.length];
}

async function ensureRituals(ctx: Ctx, homeId: string): Promise<void> {
  const kinds: { kind: RitualKind; period: string }[] = [
    { kind: 'question', period: dayKey() },
    { kind: 'morning', period: dayKey() },
    { kind: 'evening', period: dayKey() },
    { kind: 'gratitude', period: dayKey() },
    { kind: 'weekly', period: weekKey() },
  ];
  await ctx.db.batch(
    kinds.map((entry) =>
      ctx.db
        .prepare(
          `INSERT INTO rituals (id, home_id, kind, period_key, prompt, entries_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, '[]', ?, ?)
           ON CONFLICT(home_id, kind, period_key) DO NOTHING`,
        )
        .bind(
          newId(),
          homeId,
          entry.kind,
          entry.period,
          promptFor(entry.kind, entry.period),
          now(),
          now(),
        ),
    ),
  );
}

router.add('GET', '/api/rituals', async (ctx) => {
  const membership = requireMembership(ctx);
  await ensureRituals(ctx, membership.homeId);
  const rows = await all<{
    id: string;
    kind: string;
    period_key: string;
    prompt: string;
    entries_json: string;
    created_at: number;
  }>(
    ctx.db,
    `SELECT * FROM rituals WHERE home_id = ? AND period_key IN (?, ?) ORDER BY created_at ASC`,
    membership.homeId,
    dayKey(),
    weekKey(),
  );
  return { rituals: rows.map(serializeRitual), day: dayKey() };
});

router.add('POST', '/api/rituals', async (ctx) => {
  const membership = requireMembership(ctx);
  const user = requireUser(ctx);
  const input = body(ctx);
  const kind = str(input.kind, 'Ritual', { max: 20 }) as RitualKind;
  if (!RITUAL_PROMPTS[kind]) throw new ApiError(400, 'Unknown ritual.', 'invalid_ritual');
  const text = optionalStr(input.text, 600);
  const period = kind === 'weekly' ? weekKey() : dayKey();
  await ensureRituals(ctx, membership.homeId);
  const row = await one<{
    id: string;
    kind: string;
    period_key: string;
    prompt: string;
    entries_json: string;
    created_at: number;
  }>(
    ctx.db,
    'SELECT * FROM rituals WHERE home_id = ? AND kind = ? AND period_key = ?',
    membership.homeId,
    kind,
    period,
  );
  if (!row) throw new ApiError(500, 'Could not open that ritual.', 'server_error');
  const entries = (
    JSON.parse(row.entries_json) as { userId: string; text: string; at: number }[]
  ).filter((entry) => entry.userId !== user.id);
  if (text) entries.push({ userId: user.id, text, at: now() });
  await run(
    ctx.db,
    'UPDATE rituals SET entries_json = ?, updated_at = ? WHERE id = ?',
    JSON.stringify(entries),
    now(),
    row.id,
  );
  const ritual = serializeRitual({ ...row, entries_json: JSON.stringify(entries) });
  publish(ctx, { t: 'ritual', ritual });
  return { ritual };
});

export { REACTIONS };
