export class ApiRequestError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'error', details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get offline(): boolean {
    return this.code === 'offline';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: opts.signal,
      headers: {
        ...(method === 'GET' || method === 'DELETE' ? {} : { 'Content-Type': 'application/json' }),
        ...opts.headers,
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiRequestError(0, 'You appear to be offline.', 'offline');
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const body = (payload ?? {}) as { error?: string; code?: string; details?: unknown };
    throw new ApiRequestError(
      response.status,
      body.error ?? 'That did not work. Please try again.',
      body.code ?? 'error',
      body.details,
    );
  }
  return payload as T;
}

export async function uploadVoice(blob: Blob, durationMs: number, peaks: number[], clientId: string) {
  let response: Response;
  try {
    response = await fetch('/api/voice', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': blob.type || 'audio/webm',
        'X-Duration-Ms': String(Math.round(durationMs)),
        'X-Peaks': JSON.stringify(peaks.slice(0, 96)),
        'X-Client-Id': clientId,
      },
      body: blob,
    });
  } catch {
    throw new ApiRequestError(0, 'The voice message could not be uploaded.', 'offline');
  }
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      payload?.error ?? 'The voice message could not be uploaded.',
      payload?.code ?? 'upload_failed',
    );
  }
  return payload as import('../../shared/types').MessageView;
}
