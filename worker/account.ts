import type { D1Database } from '@cloudflare/workers-types';
import { all, one } from './db';

export interface AccountDeletion {
  files: string[];
}

export async function filesForHome(db: D1Database, homeId: string): Promise<string[]> {
  return (
    await all<{ file_name: string }>(
      db,
      'SELECT file_name FROM voice_messages WHERE home_id = ?',
      homeId,
    )
  ).map((row) => row.file_name);
}

/** Delete a home's rows and return its voice files. */
export async function removeHomeRows(db: D1Database, homeId: string): Promise<string[]> {
  const files = await filesForHome(db, homeId);
  await db.prepare('DELETE FROM homes WHERE id = ?').bind(homeId).run();
  return files;
}

/**
 * Account deletion is a single D1 batch. Ownership of a shared home moves to
 * the remaining member; a home with no remaining member is deleted by cascade.
 * R2 keys are returned so the caller removes objects only after the batch
 * succeeds.
 */
export async function deleteAccountCompletely(
  db: D1Database,
  userId: string,
): Promise<AccountDeletion> {
  const files = new Set<string>();
  const statements: D1PreparedStatement[] = [];

  for (const home of await all<{ id: string }>(
    db,
    'SELECT id FROM homes WHERE created_by = ?',
    userId,
  )) {
    const other = await one<{ user_id: string }>(
      db,
      `SELECT user_id FROM home_members
       WHERE home_id = ? AND user_id != ?
       ORDER BY joined_at ASC LIMIT 1`,
      home.id,
      userId,
    );
    if (other) {
      statements.push(
        db.prepare('UPDATE homes SET created_by = ? WHERE id = ?').bind(other.user_id, home.id),
      );
    } else {
      for (const file of await filesForHome(db, home.id)) files.add(file);
      statements.push(db.prepare('DELETE FROM homes WHERE id = ?').bind(home.id));
    }
  }

  statements.push(db.prepare('DELETE FROM invitations WHERE created_by = ?').bind(userId));
  statements.push(
    db.prepare('UPDATE invitations SET accepted_by = NULL WHERE accepted_by = ?').bind(userId),
  );

  for (const membership of await all<{ home_id: string }>(
    db,
    'SELECT home_id FROM home_members WHERE user_id = ?',
    userId,
  )) {
    const others = await one<{ c: number }>(
      db,
      'SELECT COUNT(*) AS c FROM home_members WHERE home_id = ? AND user_id != ?',
      membership.home_id,
      userId,
    );
    if ((others?.c ?? 0) === 0) {
      for (const file of await filesForHome(db, membership.home_id)) files.add(file);
      statements.push(db.prepare('DELETE FROM homes WHERE id = ?').bind(membership.home_id));
    }
  }

  // The user's recordings cascade with the account. Release their committed
  // bytes from each home's quota ledger before the cascade runs.
  statements.push(
    db
      .prepare(
        `UPDATE voice_usage SET used_bytes = MAX(0, used_bytes - COALESCE((
           SELECT SUM(v.size_bytes) FROM voice_messages v
           WHERE v.user_id = ? AND v.home_id = voice_usage.home_id
         ), 0))
         WHERE home_id IN (SELECT DISTINCT home_id FROM voice_messages WHERE user_id = ?)`,
      )
      .bind(userId, userId),
  );

  statements.push(db.prepare('DELETE FROM users WHERE id = ?').bind(userId));
  await db.batch(statements);
  return { files: [...files] };
}
