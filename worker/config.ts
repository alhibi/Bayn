import type { Env } from './env';

export function numEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function appOrigin(env: Env, url: URL): string {
  return (env.APP_ORIGIN || url.origin).replace(/\/$/, '');
}

export function inviteTtlMs(env: Env): number {
  return numEnv(env.INVITE_TTL_HOURS, 168) * 3600_000;
}

export function voiceMaxBytes(env: Env): number {
  return numEnv(env.VOICE_MAX_BYTES, 12 * 1024 * 1024);
}

export function voiceMaxMs(env: Env): number {
  return numEnv(env.VOICE_MAX_MS, 180_000);
}

export function voiceHomeMaxBytes(env: Env): number {
  return numEnv(env.VOICE_HOME_MAX_BYTES, 512 * 1024 * 1024);
}

export function passwordIterations(env: Env): number {
  // Cloudflare Workers rejects PBKDF2 iteration counts above 100,000.
  return Math.min(100_000, Math.max(10_000, numEnv(env.PASSWORD_ITERATIONS, 100_000)));
}

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const IDLE_AFTER_MS = 120_000;
