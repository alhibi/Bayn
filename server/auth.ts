import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { promisify } from 'node:util';
import { config } from './config';
import { one, run } from './db';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export const SESSION_COOKIE = 'bayn_session';

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${key.toString(
    'base64url',
  )}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, , , , saltB64, keyB64] = parts;
  try {
    const salt = Buffer.from(saltB64, 'base64url');
    const expected = Buffer.from(keyB64, 'base64url');
    const actual = await scryptAsync(password, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  locale: string;
  settingsJson: string;
  createdAt: number;
}

export function createSession(userId: string, userAgent: string | undefined): string {
  const token = newToken();
  const createdAt = Date.now();
  run(
    `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`,
    sha256(token),
    userId,
    createdAt,
    createdAt,
    createdAt + config.sessionTtlMs,
    userAgent?.slice(0, 300) ?? null,
  );
  return token;
}

export function sessionUser(token: string): SessionUser | null {
  const hash = sha256(token);
  const row = one<{
    id: string;
    email: string;
    display_name: string;
    locale: string;
    settings_json: string;
    created_at: number;
    last_seen_at: number;
  }>(
    `SELECT u.id, u.email, u.display_name, u.locale, u.settings_json, u.created_at, s.last_seen_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    hash,
    Date.now(),
  );
  if (!row) return null;
  if (Date.now() - row.last_seen_at > 60_000) {
    run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', Date.now(), hash);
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

export function destroySession(token: string): void {
  run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}

export function destroyAllSessions(userId: string): void {
  run('DELETE FROM sessions WHERE user_id = ?', userId);
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(value);
      } catch {
        out[key] = value;
      }
    }
  }
  return out;
}

export function sessionCookie(token: string, secure: boolean): string {
  const maxAge = Math.floor(config.sessionTtlMs / 1000);
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function readToken(req: IncomingMessage): string | null {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE] ?? null;
}

export function isSecureRequest(req: IncomingMessage): boolean {
  if (config.cookieSecure) return true;
  const forwarded = req.headers['x-forwarded-proto'];
  return forwarded === 'https';
}

export function setSessionCookie(res: ServerResponse, token: string, req: IncomingMessage): void {
  res.setHeader('Set-Cookie', sessionCookie(token, isSecureRequest(req)));
}

const failedAttempts = new Map<string, { count: number; resetAt: number }>();

/** Very small in-memory throttle for credential endpoints. */
export function throttle(key: string, limit: number, windowMs: number): boolean {
  const stamp = Date.now();
  // The map is keyed by IP and email, so prune it before it can grow without
  // bound on a long-running process.
  if (failedAttempts.size > 2000) {
    for (const [entry, value] of failedAttempts) {
      if (value.resetAt < stamp) failedAttempts.delete(entry);
    }
  }
  const current = failedAttempts.get(key);
  if (!current || current.resetAt < stamp) {
    failedAttempts.set(key, { count: 1, resetAt: stamp + windowMs });
    return true;
  }
  current.count += 1;
  return current.count <= limit;
}
