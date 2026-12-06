import type { D1Database } from '@cloudflare/workers-types';

export const SCHEMA_VERSION = '002_worker_hardening';
const RITUAL_MIGRATION = '002_ritual_entries';

/**
 * The durable schema is intentionally explicit and idempotent. Sites deploys
 * do not run a migration step, so the Worker creates its own tables on the
 * first request. Every statement uses IF NOT EXISTS so concurrent isolates
 * cannot corrupt the bootstrap.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS _migrations (
  name TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ar','de')),
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Existing databases carry a CHECK that predates German. SQLite cannot alter
-- that constraint without rebuilding a table referenced by almost everything,
-- so a German selection is stored here and joined over the legacy column.
CREATE TABLE IF NOT EXISTS user_locales (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  locale TEXT NOT NULL CHECK (locale IN ('en','ar','de'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS homes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS home_members (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','partner')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_home_members_single_home ON home_members(user_id);
CREATE INDEX IF NOT EXISTS idx_home_members_home ON home_members(home_id);

CREATE TABLE IF NOT EXISTS invitations (
  token_hash TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  accepted_by TEXT REFERENCES users(id),
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_invitations_home ON invitations(home_id);
CREATE INDEX IF NOT EXISTS idx_invitations_creator ON invitations(created_by);
CREATE INDEX IF NOT EXISTS idx_invitations_accepted_by ON invitations(accepted_by);

CREATE TABLE IF NOT EXISTS characters (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  appearance_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS outfits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  appearance_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outfits_user ON outfits(user_id);

CREATE TABLE IF NOT EXISTS member_state (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room TEXT NOT NULL,
  nav TEXT NOT NULL,
  pose TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE IF NOT EXISTS member_presence (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at INTEGER,
  last_active_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE IF NOT EXISTS member_activity (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_key TEXT NOT NULL,
  label TEXT,
  minutes INTEGER,
  visibility TEXT NOT NULL CHECK (visibility IN ('shared','private')),
  started_at INTEGER NOT NULL,
  expires_at INTEGER,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE IF NOT EXISTS member_moods (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mood TEXT NOT NULL,
  note TEXT,
  visibility TEXT NOT NULL CHECK (visibility IN ('shared','private')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('text','voice','system')),
  body TEXT,
  client_id TEXT,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE (home_id, client_id)
);
CREATE INDEX IF NOT EXISTS idx_messages_home_time ON messages(home_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS voice_messages (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  peaks_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_voice_user ON voice_messages(user_id);

CREATE TABLE IF NOT EXISTS read_states (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE IF NOT EXISTS gifts (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  from_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  note TEXT,
  room TEXT NOT NULL,
  nav TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  opened_at INTEGER,
  opened_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_gifts_home ON gifts(home_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gifts_from ON gifts(from_user);
CREATE INDEX IF NOT EXISTS idx_gifts_to ON gifts(to_user);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  room TEXT,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memories_home ON memories(home_id, created_at DESC);

CREATE TABLE IF NOT EXISTS wishlist_items (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','done','archived')),
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wishlist_home ON wishlist_items(home_id, created_at DESC);

CREATE TABLE IF NOT EXISTS rituals (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  period_key TEXT NOT NULL,
  prompt TEXT NOT NULL,
  entries_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (home_id, kind, period_key)
);

-- One row per participant per ritual. The composite primary key is the
-- concurrency boundary: two simultaneous submissions can never overwrite
-- each other through a read-modify-write JSON column.
CREATE TABLE IF NOT EXISTS ritual_entries (
  ritual_id TEXT NOT NULL REFERENCES rituals(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (ritual_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_ritual_entries_ritual ON ritual_entries(ritual_id);

-- Atomic accounting for private voice storage. Committed media lives in
-- used_bytes, while reserved_bytes is capacity held by an upload in flight.
CREATE TABLE IF NOT EXISTS voice_usage (
  home_id TEXT PRIMARY KEY REFERENCES homes(id) ON DELETE CASCADE,
  used_bytes INTEGER NOT NULL DEFAULT 0,
  reserved_bytes INTEGER NOT NULL DEFAULT 0,
  reserved_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS room_objects (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  room TEXT NOT NULL,
  kind TEXT NOT NULL,
  x REAL NOT NULL,
  z REAL NOT NULL,
  rotation REAL NOT NULL DEFAULT 0,
  variant TEXT NOT NULL DEFAULT 'default',
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_objects_home ON room_objects(home_id, room);

CREATE TABLE IF NOT EXISTS room_events (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  actor_id TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_events_home ON room_events(home_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_room_events_created ON room_events(created_at);

CREATE TABLE IF NOT EXISTS auth_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS maintenance (
  id TEXT PRIMARY KEY,
  last_at INTEGER NOT NULL
);
`;

// Keep the trigger outside SCHEMA: its body contains a semicolon, so it must
// be executed as one complete statement rather than through the simple
// statement splitter used for the table bootstrap.
const HOME_MEMBERS_TRIGGER = `
CREATE TRIGGER IF NOT EXISTS home_members_max_two
BEFORE INSERT ON home_members
WHEN (SELECT COUNT(*) FROM home_members WHERE home_id = NEW.home_id) >= 2
BEGIN
  SELECT RAISE(ABORT, 'home_members_max_two');
END;`;

let schemaReady: Promise<void> | null = null;

export function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = migrate(db).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

async function migrate(db: D1Database): Promise<void> {
  // D1's exec() is not reliable for a multi-statement bootstrap in local
  // Miniflare. Each statement is independent DDL, and the D1 batch is atomic,
  // so this is both deterministic and safe when several isolates boot at once.
  const statements = SCHEMA.split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
  try {
    await db.batch(statements.map((statement) => db.prepare(statement)));
  } catch {
    for (const statement of statements) {
      await db.prepare(statement).run();
    }
  }

  // CREATE TABLE IF NOT EXISTS cannot add a column to a database that booted
  // before the column existed, so apply additive columns explicitly.
  await ensureColumn(db, 'member_activity', 'expires_at', 'INTEGER');
  await ensureColumn(db, 'voice_usage', 'reserved_at', 'INTEGER NOT NULL DEFAULT 0');
  // Activities created before the column existed still carry their duration.
  // Derive their expiry once so an upgrade cannot resurrect an ancient state.
  await db
    .prepare(
      `UPDATE member_activity SET expires_at = started_at + minutes * 60000
       WHERE expires_at IS NULL AND minutes IS NOT NULL AND minutes > 0`,
    )
    .run();

  await db.prepare(HOME_MEMBERS_TRIGGER).run();

  // Seed the quota ledger from recordings that predate it. INSERT OR IGNORE
  // keeps this idempotent and safe under concurrent isolate boots.
  await db
    .prepare(
      `INSERT OR IGNORE INTO voice_usage (home_id, used_bytes, reserved_bytes, reserved_at)
       SELECT home_id, COALESCE(SUM(size_bytes), 0), 0, 0
       FROM voice_messages GROUP BY home_id`,
    )
    .run();

  await migrateRitualEntries(db);

  await db
    .prepare('INSERT OR IGNORE INTO _migrations (name, applied_at) VALUES (?, ?)')
    .bind(SCHEMA_VERSION, Date.now())
    .run();
  await db
    .prepare('INSERT OR IGNORE INTO maintenance (id, last_at) VALUES (?, ?)')
    .bind('hourly', 0)
    .run();
}

async function ensureColumn(
  db: D1Database,
  table: string,
  column: string,
  definition: string,
): Promise<void> {
  const columns = await all<{ name: string }>(db, `PRAGMA table_info(${table})`);
  if (columns.some((entry) => entry.name === column)) return;
  try {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
  } catch (error) {
    // A second isolate may have added the column between PRAGMA and ALTER.
    if (!/duplicate column/i.test(String(error))) throw error;
  }
}

/**
 * One-time backfill of legacy `rituals.entries_json` into normalized rows.
 * Existing entries win on conflict, so a retry can never lose a newer answer.
 */
async function migrateRitualEntries(db: D1Database): Promise<void> {
  const done = await one<{ name: string }>(
    db,
    'SELECT name FROM _migrations WHERE name = ?',
    RITUAL_MIGRATION,
  );
  if (done) return;
  const rows = await all<{ id: string; entries_json: string }>(
    db,
    "SELECT id, entries_json FROM rituals WHERE entries_json IS NOT NULL AND entries_json != '[]'",
  );
  const statements: D1PreparedStatement[] = [];
  for (const row of rows) {
    const entries = parseJson<unknown>(row.entries_json, []);
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const value = entry as { userId?: unknown; text?: unknown; at?: unknown };
      if (typeof value.userId !== 'string' || typeof value.text !== 'string') continue;
      if (!value.text.trim()) continue;
      const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : Date.now();
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO ritual_entries (ritual_id, user_id, text, at)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(row.id, value.userId, value.text.slice(0, 600), at),
      );
    }
  }
  if (statements.length) await db.batch(statements);
  await db
    .prepare('INSERT OR IGNORE INTO _migrations (name, applied_at) VALUES (?, ?)')
    .bind(RITUAL_MIGRATION, Date.now())
    .run();
}

export type Param = string | number | null | ArrayBuffer;

function bindParam(value: unknown): Param {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (value instanceof ArrayBuffer) return value;
  return String(value);
}

export async function one<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T | null> {
  const row = await db
    .prepare(sql)
    .bind(...params.map(bindParam))
    .first<T>();
  return row ?? null;
}

export async function all<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T[]> {
  const result = await db
    .prepare(sql)
    .bind(...params.map(bindParam))
    .all<T>();
  return result.results ?? [];
}

export async function run(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<{ changes: number }> {
  const result = await db
    .prepare(sql)
    .bind(...params.map(bindParam))
    .run();
  return { changes: Number(result.meta?.changes ?? 0) };
}

export function now(): number {
  return Date.now();
}

export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export function isUniqueError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

export function newId(): string {
  return crypto.randomUUID();
}
