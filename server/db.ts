import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config';

fs.mkdirSync(config.dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(config.dataDir, 'bayn.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA synchronous = NORMAL');
db.exec('PRAGMA wal_autocheckpoint = 1000');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 4000');

export function now(): number {
  return Date.now();
}

interface Migration {
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    name: '001_initial',
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ar')),
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE homes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE home_members (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','partner')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);
CREATE UNIQUE INDEX idx_home_members_single_home ON home_members(user_id);
CREATE INDEX idx_home_members_home ON home_members(home_id);

CREATE TRIGGER home_members_max_two
BEFORE INSERT ON home_members
WHEN (SELECT COUNT(*) FROM home_members WHERE home_id = NEW.home_id) >= 2
BEGIN
  SELECT RAISE(ABORT, 'home_full');
END;

CREATE TABLE invitations (
  token_hash TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  accepted_by TEXT REFERENCES users(id),
  revoked_at INTEGER
);
CREATE INDEX idx_invitations_home ON invitations(home_id);

CREATE TABLE characters (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  appearance_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE outfits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  appearance_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_outfits_user ON outfits(user_id);

CREATE TABLE member_state (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room TEXT NOT NULL,
  nav TEXT NOT NULL,
  pose TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE member_presence (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at INTEGER,
  last_active_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE member_activity (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_key TEXT NOT NULL,
  label TEXT,
  minutes INTEGER,
  visibility TEXT NOT NULL CHECK (visibility IN ('shared','private')),
  started_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE member_moods (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mood TEXT NOT NULL,
  note TEXT,
  visibility TEXT NOT NULL CHECK (visibility IN ('shared','private')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE messages (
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
CREATE INDEX idx_messages_home_time ON messages(home_id, created_at DESC);

CREATE TABLE message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE voice_messages (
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

CREATE TABLE read_states (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);

CREATE TABLE gifts (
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
CREATE INDEX idx_gifts_home ON gifts(home_id, created_at DESC);

CREATE TABLE memories (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  room TEXT,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_memories_home ON memories(home_id, created_at DESC);

CREATE TABLE wishlist_items (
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
CREATE INDEX idx_wishlist_home ON wishlist_items(home_id, created_at DESC);

CREATE TABLE rituals (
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

CREATE TABLE room_objects (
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
CREATE INDEX idx_room_objects_home ON room_objects(home_id, room);

CREATE TABLE room_events (
  id TEXT PRIMARY KEY,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  actor_id TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_room_events_home ON room_events(home_id, created_at DESC);
`,
  },
  {
    name: '002_maintenance_indexes',
    sql: `
CREATE INDEX IF NOT EXISTS idx_room_events_created ON room_events(created_at);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_voice_user ON voice_messages(user_id);
CREATE INDEX IF NOT EXISTS idx_invitations_creator ON invitations(created_by);
CREATE INDEX IF NOT EXISTS idx_invitations_accepted_by ON invitations(accepted_by);
CREATE INDEX IF NOT EXISTS idx_homes_creator ON homes(created_by);
CREATE INDEX IF NOT EXISTS idx_gifts_from ON gifts(from_user);
CREATE INDEX IF NOT EXISTS idx_gifts_to ON gifts(to_user);
`, 
  },
];

function migrate(): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)',
  );
  const applied = new Set(
    (db.prepare('SELECT name FROM _migrations').all() as { name: string }[]).map((r) => r.name),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.name)) continue;
    db.exec('BEGIN');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(
        migration.name,
        Date.now(),
      );
      db.exec('COMMIT');
      console.log(`[db] applied migration ${migration.name}`);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

migrate();

export function all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[];
}

export function one<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | null {
  const row = db.prepare(sql).get(...(params as never[]));
  return (row as T | undefined) ?? null;
}

export function run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
  const result = db.prepare(sql).run(...(params as never[]));
  return {
    changes: Number(result.changes),
    lastInsertRowid: Number(result.lastInsertRowid),
  };
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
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

/** Flush WAL pages and close the database during a graceful shutdown. */
export function closeDb(): void {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    /* already closed or busy */
  }
  try {
    db.close();
  } catch {
    /* already closed */
  }
}
