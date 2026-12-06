export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS?: Fetcher;
  REALTIME?: DurableObjectNamespace;
  APP_ORIGIN?: string;
  INVITE_TTL_HOURS?: string;
  VOICE_MAX_BYTES?: string;
  VOICE_MAX_MS?: string;
  VOICE_HOME_MAX_BYTES?: string;
  PASSWORD_ITERATIONS?: string;
}
