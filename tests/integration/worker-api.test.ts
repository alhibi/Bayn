import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const WRANGLER = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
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

function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

async function waitForHealth(
  base: string,
  child: ChildProcess,
  logs: () => string,
): Promise<Response> {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Worker exited early\n${logs()}`);
    try {
      const response = await fetch(`${base}/api/health`, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) return response;
    } catch {
      /* workerd is still starting */
    }
    await new Promise((done) => setTimeout(done, 400));
  }
  throw new Error(`Worker did not become ready\n${logs()}`);
}

class Client {
  cookie = '';

  constructor(
    private readonly base: string,
    private readonly origin = base,
  ) {}

  async request(
    path: string,
    options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; data: any; response: Response }> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const method = options.method ?? 'GET';
    if (method !== 'GET' && !headers.Origin && !headers.origin) headers.Origin = this.origin;
    if (this.cookie) headers.Cookie = this.cookie;

    const response = await fetch(this.base + path, {
      method,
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
    return { status: response.status, data, response };
  }
}

test(
  'Worker API enforces pairing, expiry, CSP and origin policy',
  { timeout: 120_000 },
  async (t) => {
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const dataDir = mkdtempSync(join(tmpdir(), 'bayn-worker-'));
    let output = '';

    const child = spawn(
      process.execPath,
      [
        WRANGLER,
        'dev',
        '--local',
        '--port',
        String(port),
        '--persist-to',
        dataDir,
      ],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          CI: '1',
          WRANGLER_SEND_METRICS: 'false',
          NO_COLOR: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      },
    );
    child.stdout?.on('data', (chunk) => {
      output = (output + String(chunk)).slice(-16_000);
    });
    child.stderr?.on('data', (chunk) => {
      output = (output + String(chunk)).slice(-16_000);
    });

    t.after(async () => {
      if (child.exitCode === null) {
        try {
          if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM');
          else child.kill('SIGTERM');
        } catch {
          /* already gone */
        }
        await Promise.race([
          new Promise((done) => child.once('exit', done)),
          new Promise((done) => setTimeout(done, 4000)),
        ]);
      }
      if (child.exitCode === null) {
        try {
          if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch {
          /* already gone */
        }
      }
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    });

    const health = await waitForHealth(base, child, () => stripAnsi(output));
    assert.equal(health.status, 200);
    const csp = health.headers.get('content-security-policy') ?? '';
    assert.match(csp, /font-src 'self' data:/);
    assert.match(csp, /default-src 'self'/);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

    const anonymous = new Client(base);
    const anonymousMe = await anonymous.request('/api/me');
    assert.equal(anonymousMe.status, 401);

    const stamp = Date.now();
    const owner = new Client(base);
    const partner = new Client(base);

    const registeredOwner = await owner.request('/api/auth/register', {
      method: 'POST',
      body: {
        email: `worker.owner.${stamp}@example.test`,
        password: PASSWORD,
        displayName: 'Owner',
      },
    });
    assert.equal(registeredOwner.status, 200, JSON.stringify(registeredOwner.data));

    const home = await owner.request('/api/home', {
      method: 'POST',
      body: { name: 'Worker Home' },
    });
    assert.equal(home.status, 200, JSON.stringify(home.data));

    const activity = await owner.request('/api/activity', {
      method: 'POST',
      body: { key: 'studying', minutes: 30, label: 'Reading' },
    });
    assert.equal(activity.status, 200, JSON.stringify(activity.data));
    assert.equal(activity.data.activity.expiresAt - activity.data.activity.startedAt, 30 * 60_000);

    const crossOrigin = await owner.request('/api/mood', {
      method: 'POST',
      body: { mood: 'calm' },
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(crossOrigin.status, 403, JSON.stringify(crossOrigin.data));

    const invitation = await owner.request('/api/home/invitations', {
      method: 'POST',
      body: {},
    });
    assert.equal(invitation.status, 200, JSON.stringify(invitation.data));
    assert.match(String(invitation.data.token), /^[A-Za-z0-9_-]{43}$/);

    const registeredPartner = await partner.request('/api/auth/register', {
      method: 'POST',
      body: {
        email: `worker.partner.${stamp}@example.test`,
        password: PASSWORD,
        displayName: 'Partner',
      },
    });
    assert.equal(registeredPartner.status, 200, JSON.stringify(registeredPartner.data));

    const accepted = await partner.request(
      `/api/invitations/${invitation.data.token}/accept`,
      { method: 'POST', body: {} },
    );
    assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
    assert.equal(accepted.data.partner.id, registeredOwner.data.me.id);

    const partnerMe = await partner.request('/api/me');
    assert.equal(partnerMe.status, 200);
    assert.equal(partnerMe.data.partner.activity.key, 'studying');

    const full = await owner.request('/api/home/invitations', {
      method: 'POST',
      body: {},
    });
    assert.equal(full.status, 409, JSON.stringify(full.data));
    assert.equal(full.data.code, 'home_full');

    const moved = await partner.request('/api/state', {
      method: 'POST',
      body: { nav: 'l.center', pose: 'idle' },
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.data));
    assert.equal(moved.data.state.room, 'living');
    assert.equal(moved.data.state.revision, 2);
  },
);
