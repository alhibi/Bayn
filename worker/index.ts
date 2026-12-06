import './api';
import './api-shared';
import { securityHeaders, withSecurityHeaders } from './http';
import type { Env } from './env';
import { ensureSchema } from './db';
import { maybeMaintain, runMaintenance } from './maintenance';
import { router } from './routes';

function assetHeaders(response: Response, pathname: string, secure: boolean): Response {
  const headers = new Headers(response.headers);
  securityHeaders(headers, secure);
  if (!headers.has('Cache-Control')) {
    headers.set(
      'Cache-Control',
      pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
  }
  return new Response(response.body, { status: response.status, headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        await ensureSchema(env.DB);
      } catch (error) {
        console.error('[boot] schema failed', error);
        return new Response(
          JSON.stringify({
            error: 'Database initialization failed.',
            code: 'schema_failed',
          }),
          { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } },
        );
      }
      try {
        await maybeMaintain(env.DB, env, (promise) => ctx.waitUntil(promise));
      } catch (error) {
        console.warn('[maintenance] skipped', error);
      }
      return router.handle(request, env, ctx);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const headers = new Headers({ 'Content-Type': 'text/plain; charset=utf-8' });
      securityHeaders(headers, url.protocol === 'https:');
      return new Response('Method not allowed', { status: 405, headers });
    }

    if (!env.ASSETS) {
      return withSecurityHeaders(
        new Response('BAYN assets are not configured.', { status: 503 }),
        url.protocol === 'https:',
      );
    }

    const response = await env.ASSETS.fetch(request);
    if (response.status === 404 && !url.pathname.includes('.')) {
      const fallback = await env.ASSETS.fetch(
        new Request(new URL('/index.html', url).toString(), request),
      );
      return assetHeaders(fallback, '/index.html', url.protocol === 'https:');
    }
    return assetHeaders(response, url.pathname, url.protocol === 'https:');
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    await ensureSchema(env.DB);
    ctx.waitUntil(runMaintenance(env));
  },
};
