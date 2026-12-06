import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { all } from './db';
import type { Env } from './env';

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
  const range = request.headers.get('range');
  const headers = new Headers({
    'Content-Type': mime,
    'Cache-Control': 'private, max-age=3600',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  });
  const match = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
  if (match) {
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), head.size - 1) : head.size - 1;
    if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < head.size) {
      const object = await env.FILES.get(key, { range: { offset: start, length: end - start + 1 } });
      if (!object) return null;
      headers.set('Content-Range', `bytes ${start}-${end}/${head.size}`);
      headers.set('Content-Length', String(end - start + 1));
      return new Response(object.body, { status: 206, headers });
    }
    headers.set('Content-Range', `bytes */${head.size}`);
    return new Response(null, { status: 416, headers });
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
