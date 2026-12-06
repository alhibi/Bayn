import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const PASSWORD = 'password123';

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, '127.0.0.1', () => done()));
  const address = probe.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;
  await new Promise<void>((done, fail) =>
    probe.close((error) => (error ? fail(error) : done())),
  );
  return port;
}

async function waitForHealth(base: string, child: ChildProcess, logs: () => string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`server exited early\n${logs()}`);
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  throw new Error(`server did not become ready\n${logs()}`);
}

class Client {
  cookie = '';

  constructor(private readonly base: string) {}

  async request(
    path: string,
    options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;

    const response = await fetch(this.base + path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(';')[0];
      if (pair.startsWith('bayn_session=')) this.cookie = pair;
    }

    const text = await response.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: response.status, data };
  }
}

test('account lifecycle keeps the partner safe and removes orphaned media', { timeout: 60_000 }, async (t) => {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const dataDir = mkdtempSync(join(tmpdir(), 'bayn-lifecycle-'));
  const voiceDir = join(dataDir, 'voice');
  mkdirSync(voiceDir, { recursive: true });
  const orphan = join(voiceDir, 'orphan.webm');
  writeFileSync(orphan, Buffer.alloc(600, 1));
  const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  utimesSync(orphan, old, old);
  let output = '';

  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      DATA_DIR: dataDir,
      APP_ORIGIN: 'https://home.example.test',
      COOKIE_SECURE: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    output += String(chunk);
  });

  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([
      once(child, 'exit').catch(() => undefined),
      new Promise((done) => setTimeout(done, 4000)),
    ]);
    rmSync(dataDir, { recursive: true, force: true });
  });

  await waitForHealth(base, child, () => output);
  assert.equal(existsSync(orphan), false, 'startup maintenance should remove old orphan media');

  const stamp = Date.now();
  const owner = new Client(base);
  const partner = new Client(base);

  let response = await owner.request('/api/auth/register', {
    method: 'POST',
    body: { email: `owner.${stamp}@example.test`, password: PASSWORD, displayName: 'Owner' },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));

  response = await owner.request('/api/home', { method: 'POST', body: { name: 'Test Home' } });
  assert.equal(response.status, 200, JSON.stringify(response.data));

  response = await owner.request('/api/home/invitations', { method: 'POST', body: {} });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.match(response.data.url, /^https:\/\/home\.example\.test\/join\//);
  const token = String(response.data.token);
  assert.ok(token);

  response = await owner.request('/api/home/invitations');
  assert.equal(response.status, 200);
  assert.equal(response.data.invitations.length, 1);
  assert.match(response.data.invitations[0].id, /^[a-f0-9]{64}$/);

  response = await partner.request('/api/auth/register', {
    method: 'POST',
    body: { email: `partner.${stamp}@example.test`, password: PASSWORD, displayName: 'Partner' },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));

  response = await partner.request(`/api/invitations/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body: {},
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.ok(response.data.home);

  const voiceResponse = await fetch(`${base}/api/voice`, {
    method: 'POST',
    headers: {
      Cookie: owner.cookie,
      'Content-Type': 'audio/webm',
      'X-Duration-Ms': '1200',
      'X-Peaks': JSON.stringify([0.2, 0.8]),
      'X-Client-Id': randomUUID(),
    },
    body: Buffer.alloc(2048, 1),
  });
  assert.equal(voiceResponse.status, 200, await voiceResponse.text());

  assert.equal(readdirSync(voiceDir).length, 1);

  response = await owner.request('/api/account', {
    method: 'DELETE',
    body: { confirm: 'NOPE', password: PASSWORD },
  });
  assert.equal(response.status, 400);

  response = await owner.request('/api/account', {
    method: 'DELETE',
    body: { confirm: 'DELETE', password: PASSWORD },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));

  response = await owner.request('/api/me');
  assert.equal(response.status, 401);

  response = await partner.request('/api/me');
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.ok(response.data.home);
  assert.equal(response.data.partner, null);
  assert.equal(response.data.me.character, null);

  response = await partner.request('/api/messages');
  assert.equal(response.status, 200);
  assert.deepEqual(response.data.messages, []);
  assert.equal(readdirSync(voiceDir).length, 0);

  response = await partner.request('/api/account', {
    method: 'DELETE',
    body: { confirm: 'DELETE', password: PASSWORD },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));

  response = await partner.request('/api/me');
  assert.equal(response.status, 401);
  assert.equal(readdirSync(voiceDir).length, 0);
  assert.equal(existsSync(join(dataDir, 'bayn.db')), true);
});

test('leaving a home clears member-scoped rows and frees the seat', { timeout: 60_000 }, async (t) => {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const dataDir = mkdtempSync(join(tmpdir(), 'bayn-leave-'));
  let output = '';

  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      DATA_DIR: dataDir,
      APP_ORIGIN: base,
      COOKIE_SECURE: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    output += String(chunk);
  });

  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([
      once(child, 'exit').catch(() => undefined),
      new Promise((done) => setTimeout(done, 4000)),
    ]);
    rmSync(dataDir, { recursive: true, force: true });
  });

  await waitForHealth(base, child, () => output);

  const stamp = Date.now();
  const owner = new Client(base);
  const partner = new Client(base);

  let response = await owner.request('/api/auth/register', {
    method: 'POST',
    body: { email: `leave-owner.${stamp}@example.test`, password: PASSWORD, displayName: 'Owner' },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  response = await owner.request('/api/home', { method: 'POST', body: { name: 'Leave Home' } });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  response = await owner.request('/api/home/invitations', { method: 'POST', body: {} });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const token = String(response.data.token);

  response = await partner.request('/api/auth/register', {
    method: 'POST',
    body: { email: `leave-partner.${stamp}@example.test`, password: PASSWORD, displayName: 'Partner' },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  response = await partner.request(`/api/invitations/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body: {},
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const partnerId = String(response.data.user.id);

  response = await partner.request('/api/state', {
    method: 'POST',
    body: { nav: 'l.center', pose: 'idle' },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  response = await partner.request('/api/mood', {
    method: 'POST',
    body: { mood: 'calm', note: null, visibility: 'shared' },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  response = await partner.request('/api/activity', {
    method: 'POST',
    body: { key: 'custom', label: 'Testing', minutes: 15, visibility: 'shared' },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  response = await partner.request('/api/messages/read', {
    method: 'POST',
    body: { at: Date.now() },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));

  response = await partner.request('/api/home/leave', { method: 'POST', body: { confirm: 'LEAVE' } });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.home, null);

  response = await partner.request('/api/me');
  assert.equal(response.status, 200);
  assert.equal(response.data.home, null);

  response = await owner.request('/api/me');
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.ok(response.data.home);
  assert.equal(response.data.partner, null);

  response = await partner.request('/api/messages');
  assert.equal(response.status, 403);

  const db = new DatabaseSync(join(dataDir, 'bayn.db'), { readOnly: true });
  try {
    for (const table of [
      'member_state',
      'member_presence',
      'member_activity',
      'member_moods',
      'read_states',
    ]) {
      const row = db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE user_id = ?`).get(partnerId) as {
        c: number;
      };
      assert.equal(row.c, 0, `${table} should be cleared for the person who left`);
    }
    const seat = db
      .prepare('SELECT COUNT(*) AS c FROM home_members WHERE user_id = ?')
      .get(partnerId) as { c: number };
    assert.equal(seat.c, 0, 'the seat should be free again');
  } finally {
    db.close();
  }
});
