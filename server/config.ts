import path from 'node:path';

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const config = {
  port: num(process.env.PORT, 3000),
  dataDir: path.resolve(process.env.DATA_DIR ?? './data'),
  appOrigin: (process.env.APP_ORIGIN ?? '').replace(/\/$/, ''),
  cookieSecure: process.env.COOKIE_SECURE === '1',
  inviteTtlHours: num(process.env.INVITE_TTL_HOURS, 168),
  voiceMaxBytes: num(process.env.VOICE_MAX_BYTES, 12 * 1024 * 1024),
  voiceMaxMs: num(process.env.VOICE_MAX_MS, 180_000),
  voiceHomeMaxBytes: num(process.env.VOICE_HOME_MAX_BYTES, 512 * 1024 * 1024),
  heartbeatMs: num(process.env.PRESENCE_HEARTBEAT_MS, 20_000),
  idleAfterMs: num(process.env.PRESENCE_IDLE_AFTER_MS, 120_000),
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  isProd: process.env.NODE_ENV === 'production',
  isE2E: process.env.E2E === '1',
};

export function publicOrigin(reqOrigin: string | undefined): string {
  return config.appOrigin || reqOrigin || 'http://localhost:3000';
}
