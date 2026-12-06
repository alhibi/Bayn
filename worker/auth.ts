import type { D1Database } from '@cloudflare/workers-types';
import { SESSION_TTL_MS, passwordIterations } from './config';
import type { Env } from './env';
import { now, one, run } from './db';

export const SESSION_COOKIE = 'bayn_session';
const MIN_SESSION_TOUCH_MS = 5 * 60 * 1000;

const encoder = new TextEncoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function hashPassword(password: string, env: Env): Promise<string> {
  const iterations = passwordIterations(env);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2$${iterations}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10_000) return false;
  try {
    const salt = base64UrlToBytes(parts[2]);
    const expected = base64UrlToBytes(parts[3]);
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
        key,
        expected.length * 8,
      ),
    );
    if (bits.length !== expected.length) return false;
    let difference = 0;
    for (let i = 0; i < bits.length; i++) difference |= bits[i] ^ expected[i];
    return difference === 0;
  } catch {
    return false;
  }
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function newToken(): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  locale: string;
  settingsJson: string;
  createdAt: number;
}

interface SessionRow {
  id: string;
  email: string;
  display_name: string;
  locale: string;
  settings_json: string;
  created_at: number;
  last_seen_at: number;
}

export async function createSession(
  db: D1Database,
  userId: string,
  userAgent: string | null,
): Promise<string> {
  const token = newToken();
  const stamp = now();
  await run(
    db,
    `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`,
    await sha256(token),
    userId,
    stamp,
    stamp,
    stamp + SESSION_TTL_MS,
    userAgent?.slice(0, 300) ?? null,
  );
  return token;
}

export async function sessionUser(
  db: D1Database,
  token: string,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<SessionUser | null> {
  const hash = await sha256(token);
  const row = await one<SessionRow>(
    db,
    `SELECT u.id, u.email, u.display_name, u.locale, u.settings_json, u.created_at, s.last_seen_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    hash,
    now(),
  );
  if (!row) return null;
  if (now() - row.last_seen_at > MIN_SESSION_TOUCH_MS) {
    const update = run(db, 'UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', now(), hash);
    if (waitUntil) waitUntil(update.catch(() => undefined));
    else await update;
  }
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    locale: row.locale,
    settingsJson: row.settings_json,
    createdAt: row.created_at,
  };
}

export async function destroySession(db: D1Database, token: string): Promise<void> {
  await run(db, 'DELETE FROM sessions WHERE token_hash = ?', await sha256(token));
}

export async function destroyAllSessions(db: D1Database, userId: string): Promise<void> {
  await run(db, 'DELETE FROM sessions WHERE user_id = ?', userId);
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function readToken(request: Request): string | null {
  return parseCookies(request.headers.get('cookie'))[SESSION_COOKIE] ?? null;
}

export function sessionCookie(token: string, secure: boolean): string {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function isSecureRequest(request: Request): boolean {
  return new URL(request.url).protocol === 'https:';
}

/**
 * A D1-backed fixed-window throttle. Unlike an isolate-local Map this survives
 * cold starts and is shared by every edge location.
 */
export async function hitLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const stamp = now();
  const row = await one<{ count: number; reset_at: number }>(
    db,
    'SELECT count, reset_at FROM auth_attempts WHERE key = ?',
    key,
  );
  if (!row || row.reset_at <= stamp) {
    await run(
      db,
      `INSERT INTO auth_attempts (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
      key,
      stamp + windowMs,
    );
    return true;
  }
  const count = row.count + 1;
  await run(db, 'UPDATE auth_attempts SET count = ? WHERE key = ?', count, key);
  return count <= limit;
}

export async function clearLimit(db: D1Database, key: string): Promise<void> {
  await run(db, 'DELETE FROM auth_attempts WHERE key = ?', key);
}
