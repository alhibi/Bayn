import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SessionUser } from './auth';
import { readToken, sessionUser } from './auth';
import { one } from './db';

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
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  user: SessionUser | null;
  membership: Membership | null;
  ip: string;
}

type Handler = (ctx: Ctx) => Promise<unknown> | unknown;

interface Route {
  method: string;
  segments: string[];
  handler: Handler;
  raw?: boolean;
}

export const JSON_LIMIT = 256 * 1024;

export function readRawBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        reject(new ApiError(413, 'That file is too large.', 'payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const type = String(req.headers['content-type'] ?? '');
  if (!type.includes('application/json')) {
    throw new ApiError(415, 'Expected application/json.', 'unsupported_media_type');
  }
  const buffer = await readRawBody(req, JSON_LIMIT);
  if (!buffer.length) return {};
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new ApiError(400, 'Malformed JSON body.', 'bad_json');
  }
}

export function str(value: unknown, field: string, opts: { min?: number; max?: number } = {}): string {
  if (typeof value !== 'string') throw new ApiError(400, `${field} is required.`, 'invalid_input', field);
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
        if (pattern.startsWith(':')) params[pattern.slice(1)] = decodeURIComponent(value);
        else if (pattern !== value) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      pathMatched = true;
      if (route.method === method) return { route, params };
    }
    return pathMatched ? 'method_mismatch' : null;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const started = Date.now();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    } catch {
      sendJson(res, 400, { error: 'Bad request.' });
      return;
    }

    const method = (req.method ?? 'GET').toUpperCase();
    const segments = segmentsOf(url.pathname);
    const found = match(method, segments);

    if (!found) {
      sendJson(res, 404, { error: 'Not found.', code: 'not_found' });
      return;
    }
    if (found === 'method_mismatch') {
      sendJson(res, 405, { error: 'Method not allowed.', code: 'method_not_allowed' });
      return;
    }

    // CSRF defence: mutations must come from the same origin that serves the app.
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (origin && host) {
        try {
          if (new URL(origin).host !== host) {
            sendJson(res, 403, { error: 'Cross-origin request rejected.', code: 'bad_origin' });
            return;
          }
        } catch {
          sendJson(res, 403, { error: 'Bad origin.', code: 'bad_origin' });
          return;
        }
      }
    }

    const token = readToken(req);
    const user = token ? sessionUser(token) : null;

    let membership: Membership | null = null;
    if (user) {
      const row = one<{
        home_id: string;
        role: 'owner' | 'partner';
        home_name: string;
        config_json: string;
        created_by: string;
      }>(
        `SELECT m.home_id, m.role, h.name AS home_name, h.config_json, h.created_by
         FROM home_members m JOIN homes h ON h.id = m.home_id
         WHERE m.user_id = ?`,
        user.id,
      );
      if (row) {
        const partner = one<{ user_id: string }>(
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
      req,
      res,
      url,
      params: found.params,
      query: url.searchParams,
      body: {},
      user,
      membership,
      ip: (req.socket.remoteAddress ?? 'local').replace(/^::ffff:/, ''),
    };

    try {
      if (!found.route.raw && (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE')) {
        ctx.body = await readJson(req);
      }
      const result = await found.route.handler(ctx);
      if (res.writableEnded) return;
      if (result === undefined) {
        res.statusCode = 204;
        res.end();
        return;
      }
      sendJson(res, 200, result as Record<string, unknown>);
    } catch (error) {
      if (res.writableEnded) return;
      if (error instanceof ApiError) {
        sendJson(res, error.status, { error: error.message, code: error.code, details: error.details });
      } else {
        console.error(`[api] ${method} ${url.pathname} failed`, error);
        sendJson(res, 500, { error: 'Something went wrong on the server.', code: 'server_error' });
      }
    } finally {
      if (config_LOWERCASE_LOG) {
        console.log(`[api] ${method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`);
      }
    }
  }

  return { add, handle };
}

const config_LOWERCASE_LOG = process.env.API_LOG === '1';

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(payload);
}

export function originOf(req: IncomingMessage): string {
  const proto = String(req.headers['x-forwarded-proto'] ?? 'http');
  return `${proto}://${req.headers.host ?? 'localhost'}`;
}
