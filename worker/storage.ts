import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { parseByteRange } from './byte-range';
import { all } from './db';
import type { Env } from './env';

export { parseByteRange };
export type { ByteRange } from './byte-range';

const EXT_BY_MIME: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

export function extensionFor(mime: string): string | null {
  return EXT_BY_MIME[mime.split(';')[0].trim().toLowerCase()] ?? null;
}

export function voiceKey(homeId: string, voiceId: string, ext: string): string {
  return `voice/${homeId}/${voiceId}.${ext}`;
}

export async function saveVoiceFile(
  files: R2Bucket,
  key: string,
  data: Uint8Array,
  mime: string,
  metadata: Record<string, string>,
): Promise<void> {
  await files.put(key, data, {
    httpMetadata: { contentType: mime, cacheControl: 'private, max-age=3600' },
    customMetadata: metadata,
  });
}

export async function deleteVoiceFile(files: R2Bucket, key: string): Promise<void> {
  try {
    await files.delete(key);
  } catch {
    /* already gone */
  }
}

export async function voiceFilesForHome(db: D1Database, homeId: string): Promise<string[]> {
  return (
    await all<{ file_name: string }>(
      db,
      'SELECT file_name FROM voice_messages WHERE home_id = ?',
      homeId,
    )
  ).map((row) => row.file_name);
}

export async function voiceFilesForUser(db: D1Database, userId: string): Promise<string[]> {
  return (
    await all<{ file_name: string }>(
      db,
      'SELECT file_name FROM voice_messages WHERE user_id = ?',
      userId,
    )
  ).map((row) => row.file_name);
}

export async function voiceResponse(
  env: Env,
  request: Request,
  key: string,
  mime: string,
): Promise<Response | null> {
  const head = await env.FILES.head(key);
  if (!head) return null;
  const headers = new Headers({
    'Content-Type': mime,
    // Private voice content must not survive in a shared or long-lived cache.
    'Cache-Control': 'private, no-store',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  });
  const range = parseByteRange(request.headers.get('range'), head.size);
  if (range === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${head.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (range) {
    const length = range.end - range.start + 1;
    const object = await env.FILES.get(key, { range: { offset: range.start, length } });
    if (!object) return null;
    headers.set('Content-Range', `bytes ${range.start}-${range.end}/${head.size}`);
    headers.set('Content-Length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  const object = await env.FILES.get(key);
  if (!object) return null;
  headers.set('Content-Length', String(head.size));
  return new Response(object.body, { status: 200, headers });
}

/** Remove R2 objects left behind by a crash between upload and DB commit. */
export async function pruneOrphanMedia(env: Env, at: number): Promise<number> {
  const known = new Set(
    (await all<{ file_name: string }>(env.DB, 'SELECT file_name FROM voice_messages')).map(
      (row) => row.file_name,
    ),
  );
  let cursor: string | undefined;
  let removed = 0;
  do {
    const page = await env.FILES.list({ prefix: 'voice/', cursor, limit: 500 });
    for (const object of page.objects) {
      if (known.has(object.key)) continue;
      const uploaded = object.uploaded instanceof Date ? object.uploaded.getTime() : Number(object.uploaded);
      if (Number.isFinite(uploaded) && at - uploaded > 24 * 60 * 60 * 1000) {
        await env.FILES.delete(object.key);
        removed += 1;
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return removed;
}
