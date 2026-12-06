# BAYN — Our Little World

BAYN is a private, persistent home for exactly two people who live in different places. It is not a
social network and it is not a dashboard: the apartment is the interface. You move through four
connected rooms, sit with your person's character, leave notes and small gifts, keep a mood, and
write or record voice messages that wait for them.

The runtime is **React + Three.js on the client, a Cloudflare Worker on the server, D1 for durable
state, R2 for voice audio, and the platform-managed Realtime hub**. There is no Node server, local
filesystem, or SQLite file in the deployed path.

## What is inside

- **One home, exactly two accounts.** The second seat is opened by a single-use, expiring invitation.
  The API, a unique membership index, and a D1 trigger all reject a third member.
- **An isometric apartment** with living room, kitchen, bedroom and balcony, one coherent floor plan,
  a camera that moves between rooms, walkable navigation, and procedural character art.
- **Presence derived from realtime membership**, not invented by the client. Mood, activity, room and
  privacy rules are applied server-side.
- **Async conversation**: text with optimistic delivery, retry and deduplication; voice messages with
  waveform, seeking, pause and 1×/1.5×/2× playback.
- **Shared life**: gifts, memories, wishlist, rituals, home style, decor and outfits.
- **Mobile-first UI** with English/Arabic RTL, reduced-motion support, safe-area support and a PWA shell.

## Quick start

Requirements: Node.js 22.5+ and npm. The project uses the Worker runtime through Wrangler locally.

```bash
npm ci
npm run build          # client assets in dist/
npm run dev:worker     # Worker API + built assets on http://localhost:8787
```

For client HMR, use two terminals:

```bash
npm run dev:worker     # API on :8787
npm run dev            # Vite on :3000, proxies /api to :8787
```

Open <http://localhost:3000> (or :8787 for the built version). Create an account, name your home,
make a character, then use **Invite your person** to create the one private link. Invitations are not
emailed by BAYN — copy the link and send it yourself.

Local D1 and R2 data live under `.wrangler/`; they are disposable. There is nothing to initialize:
the Worker creates its schema idempotently on the first API request.

## Build and deploy

```bash
npm run build:sites     # Vite build + Worker bundle + sites-dist/manifest.json
```

Deploy `sites-dist/manifest.json` to Freebuff Sites. The manifest requests `realtime: true`; Sites
injects the `DB` (D1), `FILES` (R2), `REALTIME` and `ASSETS` bindings. Preview and Production have
separate databases, buckets and realtime rooms. No Cloudflare account keys belong in the repo.

## Live deployment

- **Production** — <https://bayn.freebuff.page> (published; its own D1, R2 and Realtime room)
- **Preview** — <https://site-14579cdc72194ab7bee1dd73ee980970.freebuff.page>

Data created in Preview is isolated from Production. Production is a fresh database: register the
first two accounts there through the normal onboarding flow.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the deployment and rollback checklist.

## Configuration

Copy `.env.example` to `.env` only for local development. Deployed values belong in Sites → Secrets.

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_ORIGIN` | request origin | Canonical origin for invitation links and realtime tickets |
| `INVITE_TTL_HOURS` | `168` | Invitation lifetime |
| `VOICE_MAX_BYTES` / `VOICE_MAX_MS` | 12 MiB / 180 s | Per-file voice limits |
| `VOICE_HOME_MAX_BYTES` | 512 MiB | Total voice storage ceiling per home |
| `PASSWORD_ITERATIONS` | `100000` | PBKDF2-SHA-256 iterations; Cloudflare supports at most 100,000 |
| `BAYN_ALLOWED_HOSTS` | — | Development-only extra Vite hostnames |

The UI limits recordings to 60 seconds; the Worker ceiling is deliberately higher.

## How the pieces fit

```
worker/            Web Fetch router, auth, D1 schema, R2 storage, realtime tickets, maintenance
shared/            Domain types, palettes, world geometry and navigation — used by both sides
src/lib/           API client, store, realtime client, i18n, audio capture, formatting
src/scene/         Three.js apartment, furniture, textures, character rig and actors
src/ui/            Auth, home HUD, chat, memories, character editor, settings, panels
scripts/           Sites bundle builder
sites-dist/        Generated deployment artifact (not source)
tests/unit/        Pure domain tests (Vitest)
server/            Retired Node implementation, kept only as historical reference; never deployed
```

## Verification actually run

- `npm run typecheck` — clean.
- `npm run test:unit` — 13 tests.
- `npm run build:sites` — succeeds; Worker bundle is about 76 KiB before assets.
- Local Worker: health, registration, home, invitation, concurrent acceptance, message, R2 voice
  upload/read, Range `206`, and export.
- Deployed Preview: the same API lifecycle over HTTPS, plus realtime with two sessions — presence,
  message broadcast, typing, reconnect with a fresh ticket, and `403` for a non-member.
- Deployed Production: page and assets `200`, health `200`, registration, home, realtime ticket and
  a `ready` WebSocket frame; the throwaway test account was deleted afterwards.
- Browser on Preview: sign-in, home creation, character creation and the Three.js scene load, with
  successful `/api/me`, collection and ticket requests. The only console noise was a Cloudflare
  WebGL performance warning.

Not covered automatically: physical microphones, iOS Safari, flaky-network reconnects, and every
privacy-control combination. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Further reading

- [Architecture](docs/ARCHITECTURE.md)
- [Security and privacy](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Assets and originality](docs/ASSETS.md)
- [Limitations](docs/LIMITATIONS.md)
