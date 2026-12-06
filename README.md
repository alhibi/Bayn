# BAYN — Our Little World

**A private apartment for exactly two people who live in different places.** The flat is the
interface: you move through four connected rooms, sit with your person's character, leave notes and
small gifts, and let voice messages wait for them. It is not a social network, not a feed and not a
dashboard.

[![CI](https://github.com/alhibi/Bayn/actions/workflows/ci.yml/badge.svg)](https://github.com/alhibi/Bayn/actions/workflows/ci.yml)
&nbsp;·&nbsp; [Live production](https://bayn.freebuff.page) &nbsp;·&nbsp;
[Architecture](docs/ARCHITECTURE.md) &nbsp;·&nbsp; [Deployment](docs/DEPLOYMENT.md) &nbsp;·&nbsp;
[Security](docs/SECURITY.md) &nbsp;·&nbsp; [Limitations](docs/LIMITATIONS.md) &nbsp;·&nbsp;
[Changelog](CHANGELOG.md) &nbsp;·&nbsp; [Engineering record](docs/engineering/REPOSITORY_AUDIT.md)

![The Quiet Flat at 7:42, living room, both characters present](artifacts/final-home-1440.jpg)

## The experience

- **Living light.** Daylight is derived from the visitor's own clock — sunrise and sunset for the day
  of the year, interpolated across seven phases from dawn to deep night. The sun moves, shadows
  lengthen, sky cards change, lamps take over, and dust drifts through the beam.
- **Traces of the other person.** Warmth on a seat, an open book, a pair of slippers — built from the
  partner's real state, never invented, and gone entirely while they are hidden.
- **A threshold, once.** Arriving opens a short veil with the home name and when your person was last
  here. It plays once per browser session, and it is skipped under reduced motion.
- **A quiet room.** No counters, streaks or badges. The apartment is the product; everything else is
  one tap away.

| Night, 21:40 | Arriving | Your character |
| --- | --- | --- |
| ![Night](artifacts/ambient-home-night.png) | ![Arrival](artifacts/arrival-mobile.png) | ![Character editor](artifacts/final-atelier.jpg) |

## What is inside

- **One home, exactly two accounts.** The second seat is opened by a single-use, expiring invitation.
  The API, a unique membership index and a D1 trigger all reject a third member.
- **An isometric apartment** with living room, kitchen, bedroom and balcony, one coherent floor plan,
  a camera that moves between rooms, typed A* navigation, truthful arrival, bidirectional doors,
  incremental palette changes and a demand-based renderer that sleeps on a still scene.
- **Presence derived from realtime membership**, not invented by the client. Mood, activity, room and
  privacy rules are applied server-side; activities expire from server time and full presence
  snapshots mark a missing partner offline.
- **Async conversation**: text with optimistic delivery, retry and deduplication; voice messages with
  waveform, seeking, pause and 1×/1.5×/2× playback.
- **Shared life**: gifts, memories, wishlist, rituals, home style, decor and outfits.
- **Mobile-first UI** with English, Arabic RTL and German, reduced-motion support, safe-area support,
  a scene-first HUD, a single modal stack and a PWA shell.

## Quick start

Requirements: Node.js 22.5+ and npm. The project runs the real Worker locally through Wrangler.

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
npm run check          # typecheck + unit tests + Sites bundle
npm run build:sites     # Vite build + Worker bundle + sites-dist/manifest.json
```

Deploy `sites-dist/manifest.json` to Freebuff Sites. The manifest requests `realtime: true`; Sites
injects the `DB` (D1), `FILES` (R2), `REALTIME` and `ASSETS` bindings. Preview and Production have
separate databases, buckets and realtime rooms. No Cloudflare account keys belong in the repo.

## Live deployment

- **Production** — <https://bayn.freebuff.page> (its own D1, R2 and Realtime room)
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
src/scene/         Three.js apartment, furniture, textures, character rig, solar ambience, traces
src/ui/            Auth, home HUD, chat, memories, character editor, settings, panels
src/experience.css Atmosphere, arrival veil and RTL polish layered over the base styles
scripts/           Sites bundle builder
sites-dist/        Generated deployment artifact (not source)
tests/unit/        Pure domain tests (Vitest)
tests/integration/ Historical Node integration suite (not the deployed backend)
docs/engineering/  Audit, requirements, plan, decisions, known issues and release evidence
.github/           CI — typecheck, unit/integration tests and Sites build on every push
server/            Retired Node implementation, kept only as historical reference; never deployed
```

## Verification actually run

- `npm run typecheck` — clean.
- `npx vitest run tests/unit` — 67 tests across 10 files: navigation, movement, presence snapshots,
  byte ranges, compound cursors, outbox, recorder clock, overlay history, locale parity, appearance.
- `npx tsx --test tests/integration/account-lifecycle.test.ts` — 2 pass. This suite runs the
  historical `server/` process, not the deployed Worker.
- `npm run build:sites` — succeeds; `sites-dist/worker.js` is 85.0 KiB, CSS is 30.0 KiB gzipped and
  the Three.js chunk is 120.1 KiB gzipped.
- Local Worker (`wrangler dev`, fresh D1/R2): health `200`, page `200` with CSP/HSTS, unauth `401`,
  register/home/activity `200`, exact 30-minute expiry, cross-origin `403`, invitation and two-seat
  pairing `200`, partner sees activity, a full home returns `409`, and a state move returns room and
  revision. The listener was stopped afterwards.
- The backend stream separately exercised concurrent rituals, cursor paging, range forms, streamed
  `413` without Content-Length, atomic limits, quota races and account deletion; those deeper
  concurrency checks were not re-run by the release owner.

**Not covered:** physical microphones, Android/iOS devices, two-device networks, the 1.1.0 HUD at any
viewport, long-session memory/thermals, and frame-time measurements. No performance number is
claimed. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md) and the exact command log in
[docs/engineering/RELEASE_VERIFICATION.md](docs/engineering/RELEASE_VERIFICATION.md).

## Further reading

- [Architecture](docs/ARCHITECTURE.md)
- [Security and privacy](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Assets and originality](docs/ASSETS.md)
- [Limitations](docs/LIMITATIONS.md)
- [Changelog](CHANGELOG.md)
- [Repository audit](docs/engineering/REPOSITORY_AUDIT.md)
- [Requirements matrix](docs/engineering/REQUIREMENTS_MATRIX.md)
- [Implementation plan](docs/engineering/IMPLEMENTATION_PLAN.md)
- [Known issues](docs/engineering/KNOWN_ISSUES.md)
- [Release verification](docs/engineering/RELEASE_VERIFICATION.md)
