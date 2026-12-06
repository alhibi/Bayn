import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';

export const voiceDir = path.join(config.dataDir, 'voice');
fs.mkdirSync(voiceDir, { recursive: true });

const EXT_BY_MIME: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

export function extensionFor(mime: string): string | null {
  const base = mime.split(';')[0].trim().toLowerCase();
  return EXT_BY_MIME[base] ?? null;
}

export function saveVoiceFile(id: string, ext: string, data: Buffer): string {
  const fileName = `${id}.${ext}`;
  fs.writeFileSync(path.join(voiceDir, fileName), data, { mode: 0o600 });
  return fileName;
}

export function voiceFilePath(fileName: string): string {
  return path.join(voiceDir, path.basename(fileName));
}

export function deleteVoiceFile(fileName: string): void {
  try {
    fs.unlinkSync(voiceFilePath(fileName));
  } catch {
    /* already gone */
  }
}
