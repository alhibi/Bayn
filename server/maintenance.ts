import fs from 'node:fs';
import path from 'node:path';
import { all, run } from './db';
import { voiceDir } from './storage';

const EVENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const INVITATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

export interface MaintenanceResult {
  sessions: number;
  events: number;
  invitations: number;
  members: number;
  media: number;
}

/**
 * A crash between writing a voice file and committing its database row leaves
 * a file nobody references. Only remove files old enough that they cannot be
 * part of an upload currently in progress.
 */
function pruneOrphanMedia(at: number): number {
  if (!fs.existsSync(voiceDir)) return 0;
  const known = new Set(
    all<{ file_name: string }>('SELECT file_name FROM voice_messages').map((row) => row.file_name),
  );
  let removed = 0;
  for (const name of fs.readdirSync(voiceDir)) {
    if (known.has(name)) continue;
    const filePath = path.join(voiceDir, name);
    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile() && at - stat.mtimeMs > ORPHAN_GRACE_MS) {
        fs.unlinkSync(filePath);
        removed += 1;
      }
    } catch {
      /* file disappeared while sweeping */
    }
  }
  return removed;
}

/**
 * Keep the single SQLite file and media directory bounded. This deliberately
 * does not delete messages, memories, wishes, gifts, or rituals: those are
 * shared history.
 */
export function runMaintenance(at = Date.now()): MaintenanceResult {
  const sessions = run('DELETE FROM sessions WHERE expires_at <= ?', at).changes;
  const events = run('DELETE FROM room_events WHERE created_at < ?', at - EVENT_RETENTION_MS).changes;
  const invitations = run(
    'DELETE FROM invitations WHERE accepted_at IS NULL AND expires_at < ?',
    at - INVITATION_RETENTION_MS,
  ).changes;

  // Older builds removed only home_members on leave. Clean any member-scoped
  // rows that no longer have a matching seat.
  let members = 0;
  for (const table of [
    'member_state',
    'member_presence',
    'member_activity',
    'member_moods',
    'read_states',
  ]) {
    members += run(
      `DELETE FROM ${table}
       WHERE NOT EXISTS (
         SELECT 1 FROM home_members m
         WHERE m.home_id = ${table}.home_id AND m.user_id = ${table}.user_id
       )`,
    ).changes;
  }

  const media = pruneOrphanMedia(at);
  return { sessions, events, invitations, members, media };
}
