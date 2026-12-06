import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './api';
import './api-shared';
import { config } from './config';
import { closeDb } from './db';
import { hub } from './realtime';
import { router } from './routes';
import { runMaintenance } from './maintenance';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};

function serveStatic(res: http.ServerResponse, filePath: string, longCache: boolean): void {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] ?? 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader(
    'Cache-Control',
    longCache ? 'public, max-age=31536000, immutable' : 'no-cache',
  );
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.statusCode = 404;
    res.end();
  });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error('[server] request failed', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Server error.', code: 'server_error' }));
    } else {
      res.end();
    }
  });
});

let viteMiddleware: ((req: http.IncomingMessage, res: http.ServerResponse) => void) | null = null;

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    await router.handle(req, res);
    return;
  }
  if (viteMiddleware) {
    viteMiddleware(req, res);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('Method not allowed');
    return;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }
  const candidate = path.resolve(distDir, `.${decoded}`);
  // Use a separator boundary so a sibling such as dist-backup cannot be read.
  if (
    (candidate === distDir || candidate.startsWith(distDir + path.sep)) &&
    fs.existsSync(candidate) &&
    fs.statSync(candidate).isFile()
  ) {
    serveStatic(res, candidate, decoded.startsWith('/assets/'));
    return;
  }
  const indexFile = path.join(distDir, 'index.html');
  if (fs.existsSync(indexFile)) {
    serveStatic(res, indexFile, false);
    return;
  }
  res.statusCode = 503;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('BAYN is not built yet. Run `npm run build`, or start with `npm run dev`.');
}

hub.attach(server);

function maintain(): void {
  try {
    const pruned = runMaintenance();
    if (pruned.sessions || pruned.events || pruned.invitations || pruned.members || pruned.media) {
      console.log(
        `[maintenance] sessions=${pruned.sessions} events=${pruned.events} invitations=${pruned.invitations} members=${pruned.members} media=${pruned.media}`,
      );
    }
  } catch (error) {
    console.error('[maintenance] failed', error);
  }
}

maintain();
const maintenanceTimer = setInterval(maintain, 60 * 60 * 1000);
maintenanceTimer.unref();

if (!config.isProd) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root,
    appType: 'spa',
    server: {
      middlewareMode: true,
      hmr: { server },
    },
  });
  viteMiddleware = vite.middlewares;
  console.log('[dev] Vite middleware attached');
}

// Bound slow clients without cutting off a legitimate slow voice upload.
server.headersTimeout = 20_000;
server.requestTimeout = 180_000;
server.keepAliveTimeout = 65_000;
server.maxHeadersCount = 100;

server.on('error', (error) => {
  console.error('[BAYN] server error', error);
  process.exitCode = 1;
});

server.listen(config.port, '0.0.0.0', () => {
  console.log(`[BAYN] listening on http://0.0.0.0:${config.port} (${config.isProd ? 'production' : 'development'})`);
  console.log(`[BAYN] data directory: ${config.dataDir}`);
});

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[BAYN] ${signal} received, closing`);
  clearInterval(maintenanceTimer);
  hub.closeAll();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
