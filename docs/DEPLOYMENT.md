# Deployment

BAYN deploys as one Cloudflare Worker plus static assets through Freebuff Sites. D1, R2 and the
managed Realtime hub are environment bindings; there is no Node process, container, persistent
filesystem or database server to operate.

## Current deployment

- **Production** — <https://bayn.freebuff.page>, published, with its own `DB`, `FILES` and `REALTIME`
  bindings.
- **Preview** — <https://site-14579cdc72194ab7bee1dd73ee980970.freebuff.page>, published for
  verification against a separate database, bucket and realtime room.

## Build

```bash
npm ci
npm run build:sites
```

This produces:

```text
sites-dist/
  worker.js          bundled Worker (ES module)
  assets/            Vite client build, including index.html
  manifest.json      entrypoint, compatibility date, assets, realtime: true
```

Do not upload source maps, `.env`, `.dev.vars`, `.wrangler/` state, `node_modules` or the local
realtime helper. Only `sites-dist/` is the deploy artifact.

## Sites setup

1. Create the site and provision a D1 binding named `DB` and an R2 binding named `FILES` for each
   environment.
2. Deploy `sites-dist/manifest.json` to **Preview** first. Sites injects `ASSETS`, `DB`, `FILES` and
   `REALTIME`; no Cloudflare credentials are needed.
3. Check `/api/health`, sign-in, pairing, a message, voice upload/Range, and two realtime sessions.
4. Provision the same bindings for **Production**, deploy, inspect publication, then run the same
   critical checks on the production origin.

Preview and Production have isolated D1 databases, R2 buckets and Realtime rooms. Data does not flow
between them.

## Environment variables

Set non-secret configuration in Sites, or leave the defaults. Secrets belong in Sites → Secrets.

| Name | Default | Notes |
| --- | --- | --- |
| `APP_ORIGIN` | request origin | Set to the exact canonical HTTPS origin for stable invitation/ticket URLs |
| `INVITE_TTL_HOURS` | `168` | Invitation lifetime |
| `VOICE_MAX_BYTES` | 12 MiB | Per-file upload ceiling |
| `VOICE_MAX_MS` | 180000 | Per-file duration ceiling |
| `VOICE_HOME_MAX_BYTES` | 512 MiB | Per-home total voice quota |
| `PASSWORD_ITERATIONS` | `100000` | Never above 100,000 on Workers |
| `BAYN_ALLOWED_HOSTS` | — | Development Vite only; exact hostnames, never a wildcard |

`DB`, `FILES`, `REALTIME` and `ASSETS` are platform bindings, not user-visible variables.

## Local Worker

```bash
npm run build
npm run dev:worker       # Wrangler on http://localhost:8787
```

The local Worker uses Miniflare D1/R2 under `.wrangler/`. Local data is disposable and unrelated to
Preview/Production. `npm run dev` starts Vite on :3000 and proxies `/api` to :8787 for HMR.

Managed Realtime is injected only on Sites. For local realtime testing, use the generated helper and
instructions in `freebuff-realtime/README.md`; the normal local app remains usable without it.

## Health, migrations and maintenance

`GET /api/health` performs a D1 probe and returns `{ ok, time }`. The Worker creates its idempotent
schema on the first API request, including the two-seat trigger. Deploying a new Worker is the
migration step; there is no separate CLI to run unless a future schema change adds one.

Maintenance runs at most hourly on API traffic: expired sessions, 90-day events, stale invitations,
orphan member rows, old auth attempts and unreferenced R2 objects.

## Backup and restore

- D1: use the Sites/D1 export or SQL backup facility on a schedule appropriate to your plan.
- R2: versioning or lifecycle rules are provider-side; do not delete objects independently of the
  `voice_messages` rows.
- A restore must keep the D1 database and its R2 bucket paired. Voice metadata without objects is
  recoverable as missing audio; objects without metadata are cleaned as orphans.

## Operational checklist

- [ ] Preview health 200, `/api/me` 401 when signed out.
- [ ] Production health 200 and page/assets 200.
- [ ] Sign-in cookie is `Secure`, `HttpOnly`, `SameSite=Lax`.
- [ ] Two accounts pair, third is rejected (`409`/`403`).
- [ ] Message, voice upload, Range `206`, export.
- [ ] Two realtime sessions: presence, broadcast, reconnect, non-member `403`.
- [ ] D1 and R2 bindings present in both environments.
- [ ] No secrets in `sites-dist/` or the repository.
- [ ] `/api/health` monitored.
