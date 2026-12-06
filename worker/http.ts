import type { D1Database } from '@cloudflare/workers-types';
import { appOrigin } from './config';
import { one } from './db';
import type { Env } from './env';
import { readToken, sessionUser, type SessionUser } from './auth';

export const JSON_LIMIT = 256 * 1024;

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'error', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface Membership {
  homeId: string;
  role: 'owner' | 'partner';
  partnerId: string | null;
  homeName: string;
  configJson: string;
  ownerId: string;
}

export interface Ctx {
  request: Request;
  env: Env;
  db: D1Database;
  url: URL;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  user: SessionUser | null;
  membership: Membership | null;
  ip: string;
  waitUntil: (promise: Promise<unknown>) => void;
  cookies: string[];
  headers: Headers;
}

type Handler = (ctx: Ctx) => Promise<unknown> | unknown;

interface Route {
  method: string;
  segments: string[];
  handler: Handler;
  raw?: boolean;
}

function segmentsOf(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

export function createRouter() {
  const routes: Route[] = [];

  function add(method: string, pattern: string, handler: Handler, opts: { raw?: boolean } = {}) {
    routes.push({ method, segments: segmentsOf(pattern), handler, raw: opts.raw });
  }

  function match(method: string, segments: string[]) {
    let pathMatched = false;
    for (const route of routes) {
      if (route.segments.length !== segments.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < segments.length; i++) {
        const pattern = route.segments[i];
        const value = segments[i];
        if (pattern.startsWith(':')) {
          try {
            params[pattern.slice(1)] = decodeURIComponent(value);
          } catch {
            return { badEncoding: true } as const;
          }
        } else if (pattern !== value) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      pathMatched = true;
      if (route.method === method) return { route, params } as const;
    }
    return pathMatched ? ('method_mismatch' as const) : null;
  }

  async function handle(request: Request, env: Env, executionCtx?: ExecutionContext): Promise<Response> {
    const started = Date.now();
    const db = env.DB;
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return json(null, 400, { error: 'Bad request.' });
    }

    const method = request.method.toUpperCase();
    const segments = segmentsOf(url.pathname);
    const found = match(method, segments);
    if (!found) return json(null, 404, { error: 'Not found.', code: 'not_found' });
    if (found === 'method_mismatch') {
      return json(null, 405, { error: 'Method not allowed.', code: 'method_not_allowed' });
    }
    if ('badEncoding' in found) {
      return json(null, 400, { error: 'Bad request.' });
    }

    // CSRF policy for cookie-authenticated mutations.
    //
    // `Sec-Fetch-Site` is the browser's own attestation of the relationship
    // between initiator and target; a browser cannot be tricked into saying
    // `same-origin` for a cross-site request. Any other value is rejected, and
    // an Origin header that disagrees is always rejected. A request with
    // neither header is the deliberate non-browser client path (CLI,
    // integration harness); the session cookie is SameSite=Lax, so a legacy
    // cross-site browser form cannot carry it on an unsafe method.
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = request.headers.get('origin');
      const fetchSite = request.headers.get('sec-fetch-site');
      if (fetchSite && fetchSite !== 'same-origin') {
        return json(null, 403, { error: 'Cross-origin request rejected.', code: 'bad_origin' });
      }
      if (origin) {
        try {
          if (new URL(origin).origin !== url.origin) {
            return json(null, 403, { error: 'Cross-origin request rejected.', code: 'bad_origin' });
          }
        } catch {
          return json(null, 403, { error: 'Bad origin.', code: 'bad_origin' });
        }
      }
    }

    const waitUntil = (promise: Promise<unknown>): void => {
      try {
        executionCtx?.waitUntil(promise);
      } catch {
        /* execution context may be unavailable in tests */
      }
    };

    const token = readToken(request);
    const user = token ? await sessionUser(db, token, waitUntil) : null;

    let membership: Membership | null = null;
    if (user) {
      const row = await one<{
        home_id: string;
        role: 'owner' | 'partner';
        home_name: string;
        config_json: string;
        created_by: string;
      }>(
        db,
        `SELECT m.home_id, m.role, h.name AS home_name, h.config_json, h.created_by
         FROM home_members m JOIN homes h ON h.id = m.home_id
         WHERE m.user_id = ?`,
        user.id,
      );
      if (row) {
        const partner = await one<{ user_id: string }>(
          db,
          'SELECT user_id FROM home_members WHERE home_id = ? AND user_id != ?',
          row.home_id,
          user.id,
        );
        membership = {
          homeId: row.home_id,
          role: row.role,
          partnerId: partner?.user_id ?? null,
          homeName: row.home_name,
          configJson: row.config_json,
          ownerId: row.created_by,
        };
      }
    }

    const ctx: Ctx = {
      request,
      env,
      db,
      url,
      params: found.params,
      query: url.searchParams,
      body: {},
      user,
      membership,
      ip: request.headers.get('CF-Connecting-IP')?.replace(/^::ffff:/, '') ?? 'local',
      waitUntil,
      cookies: [],
      headers: new Headers(),
    };

    try {
      if (
        !found.route.raw &&
        (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE')
      ) {
        ctx.body = await readJson(request);
      }
      const result = await found.route.handler(ctx);
      if (result instanceof Response) return withSecurityHeaders(result);
      if (result === undefined) return json(ctx, 204, null);
      return json(ctx, 200, result);
    } catch (error) {
      if (error instanceof ApiError) {
        return json(ctx, error.status, {
          error: error.message,
          code: error.code,
          details: error.details,
        });
      }
      console.error(`[api] ${method} ${url.pathname} failed`, error);
      return json(ctx, 500, {
        error: 'Something went wrong on the server.',
        code: 'server_error',
      });
    } finally {
      if (env.APP_ORIGIN === 'log') {
        console.log(`[api] ${method} ${url.pathname} ${Date.now() - started}ms`);
      }
    }
  }

  return { add, handle };
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // React writes inline style attributes for measured layout; no inline
  // scripts or event handlers are allowed.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self' https: wss: ws:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders(headers: Headers, secure = false): Headers {
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', CSP);
  if (secure) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return headers;
}

export function withSecurityHeaders(response: Response, secure = false): Response {
  const headers = new Headers(response.headers);
  securityHeaders(headers, secure);
  return new Response(response.body, { status: response.status, headers });
}

export function json(ctx: Ctx | null, status: number, body: unknown): Response {
  const headers = new Headers();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  securityHeaders(headers, ctx?.url.protocol === 'https:');
  if (ctx) {
    for (const [key, value] of ctx.headers.entries()) headers.set(key, value);
    if (ctx.cookies.length) {
      for (const cookie of ctx.cookies) headers.append('Set-Cookie', cookie);
    }
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

/**
 * Consume a request body with a hard byte ceiling. Content-Length is only an
 * early hint: a missing or dishonest header still cannot make the Worker
 * buffer an unbounded payload. The reader is cancelled as soon as the ceiling
 * is crossed, so memory use stays bounded by the limit plus one chunk.
 */
async function readLimitedBytes(
  request: Request,
  limit: number,
  message: string,
): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    throw new ApiError(413, message, 'payload_too_large');
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw new ApiError(413, message, 'payload_too_large');
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released by cancel */
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    throw new ApiError(415, 'Expected application/json.', 'unsupported_media_type');
  }
  const bytes = await readLimitedBytes(
    request,
    JSON_LIMIT,
    'That request is too large.',
  );
  if (bytes.byteLength === 0) return {};
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new ApiError(400, 'Malformed JSON body.', 'bad_json');
  }
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'Malformed JSON body.', 'bad_json');
  }
}

export async function readRawBody(request: Request, limit: number): Promise<Uint8Array> {
  return readLimitedBytes(request, limit, 'That file is too large.');
}

export function str(
  value: unknown,
  field: string,
  opts: { min?: number; max?: number } = {},
): string {
  if (typeof value !== 'string') {
    throw new ApiError(400, `${field} is required.`, 'invalid_input', field);
  }
  const trimmed = value.trim();
  if (opts.min !== undefined && trimmed.length < opts.min) {
    throw new ApiError(400, `${field} is too short.`, 'invalid_input', field);
  }
  if (opts.max !== undefined && trimmed.length > opts.max) {
    throw new ApiError(400, `${field} is too long.`, 'invalid_input', field);
  }
  return trimmed;
}

export function optionalStr(value: unknown, max = 500): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new ApiError(400, 'Expected text.', 'invalid_input');
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ApiError(400, 'That text is too long.', 'invalid_input');
  return trimmed.length ? trimmed : null;
}

export function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function requireUser(ctx: Ctx): SessionUser {
  if (!ctx.user) throw new ApiError(401, 'Sign in required.', 'unauthenticated');
  return ctx.user;
}

export function requireMembership(ctx: Ctx): Membership {
  requireUser(ctx);
  if (!ctx.membership) {
    throw new ApiError(403, 'You are not part of a home yet.', 'no_home');
  }
  return ctx.membership;
}

export function originOf(ctx: Ctx): string {
  return appOrigin(ctx.env, ctx.url);
}
