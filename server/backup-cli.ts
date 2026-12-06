import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import { closeDb, db } from './db';
import { voiceDir } from './storage';

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.resolve(process.env.BACKUP_DIR ?? path.join(config.dataDir, 'backups'));
fs.mkdirSync(backupDir, { recursive: true });

const database = path.join(backupDir, `bayn-${stamp}.db`);
// VACUUM INTO produces a consistent snapshot while the server is live.
db.exec(`VACUUM INTO '${database.replace(/'/g, "''")}'`);

let voice: string | null = null;
if (fs.existsSync(voiceDir)) {
  voice = path.join(backupDir, `voice-${stamp}`);
  fs.cpSync(voiceDir, voice, { recursive: true });
}

closeDb();
console.log(
  JSON.stringify(
    { database, voice, createdAt: new Date().toISOString() },
    null,
    2,
  ),
);
