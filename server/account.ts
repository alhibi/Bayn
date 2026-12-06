import { all, one, run, tx } from './db';

interface VoiceFileRow {
  file_name: string;
}

function voiceFilesForHome(homeId: string): string[] {
  return all<VoiceFileRow>('SELECT file_name FROM voice_messages WHERE home_id = ?', homeId).map(
    (row) => row.file_name,
  );
}

function voiceFilesForUser(userId: string): string[] {
  return all<VoiceFileRow>('SELECT file_name FROM voice_messages WHERE user_id = ?', userId).map(
    (row) => row.file_name,
  );
}

/**
 * Delete an account and every reference that has no ON DELETE action.
 *
 * `homes.created_by` and `invitations.created_by/accepted_by` are plain
 * foreign keys, so deleting a user first would fail. A home survives if the
 * other person is still there; ownership moves to them. If nobody is left the
 * home is deleted. Voice files are returned so the caller can unlink them only
 * after the transaction commits.
 */
export function deleteAccountCompletely(userId: string): string[] {
  const files = new Set<string>();

  tx(() => {
    for (const file of voiceFilesForUser(userId)) files.add(file);

    for (const home of all<{ id: string }>('SELECT id FROM homes WHERE created_by = ?', userId)) {
      const other = one<{ user_id: string }>(
        `SELECT user_id FROM home_members
         WHERE home_id = ? AND user_id != ?
         ORDER BY joined_at ASC LIMIT 1`,
        home.id,
        userId,
      );
      if (other) {
        run('UPDATE homes SET created_by = ? WHERE id = ?', other.user_id, home.id);
      } else {
        for (const file of voiceFilesForHome(home.id)) files.add(file);
        run('DELETE FROM homes WHERE id = ?', home.id);
      }
    }

    run('DELETE FROM invitations WHERE created_by = ?', userId);
    run('UPDATE invitations SET accepted_by = NULL WHERE accepted_by = ?', userId);

    for (const membership of all<{ home_id: string }>(
      'SELECT home_id FROM home_members WHERE user_id = ?',
      userId,
    )) {
      const others = one<{ c: number }>(
        'SELECT COUNT(*) AS c FROM home_members WHERE home_id = ? AND user_id != ?',
        membership.home_id,
        userId,
      );
      if ((others?.c ?? 0) === 0) {
        for (const file of voiceFilesForHome(membership.home_id)) files.add(file);
        run('DELETE FROM homes WHERE id = ?', membership.home_id);
      }
    }

    run('DELETE FROM users WHERE id = ?', userId);
  });

  return [...files];
}

/** Delete a home's rows and return its voice files. Call inside a transaction. */
export function deleteHomeRows(homeId: string): string[] {
  const files = voiceFilesForHome(homeId);
  run('DELETE FROM homes WHERE id = ?', homeId);
  return files;
}
