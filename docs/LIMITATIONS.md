# Limitations and verification notes

This file records what is deliberately out of scope and what has not been verified, so nothing is
mistaken for a finished production guarantee.

## Product boundaries

- **Exactly two people, no public surface.** No feeds, followers, discovery, calls, video or live
  microphone. Async voice notes are the only audio.
- **No stranger messaging.** Every API route requires a session and a home; a non-member gets
  `403 no_home`.
- **No email delivery.** Invitation links are created in-app and sent by the two people. There is no
  password-reset email; recovery is an operator task.
- **No push notifications.** The PWA can be installed, but background push is not implemented.
- **No end-to-end encryption.** The Worker/D1/R2 operator can read stored content. The promise is
  privacy from other users, not from the host.

## Engineering boundaries

- **Cloudflare Workers limits.** The Worker is stateless per request; all shared state is D1 or R2.
  PBKDF2 is capped at 100,000 iterations by the runtime.
- **Managed Realtime limits.** Rooms are ephemeral; broadcasts have no replay guarantees. The
  platform limits a room to 32 connections and an environment to 128 connections across 32 rooms.
  Durable changes must be committed through REST and republished.
- **D1 has no RLS.** Authorization is enforced in the Worker and by constraints/the two-seat trigger.
  `docs/postgres-rls.sql` is a reference, not active runtime code.
- **Single region / provider.** D1 and R2 behavior, latency and backup tooling are Cloudflare-specific.
- **Legacy Node code is not a deployment target.** `server/` is retained for historical reference
  only and is excluded from the new scripts.

## Scene and device caveats

- **WebGL is required for the apartment.** Without it, the app shows a readable fallback; the rest
  still works. The scene is not server-rendered.
- **60 fps is a target, not a measured guarantee on every phone.** Device pixel ratio is capped and
  actor redraws are throttled, but this build has not been profiled on physical low-end hardware.
- **The character is a billboard inside a 3D room.** It is depth-tested and shadowed, not a
  volumetric model. There is no Blender source or VRM 1.0 asset: the art pipeline is blocked in this
  environment, not merely unfinished.
- **Decor placement is floor-only.** No rotation control, wall mounting or collision editing.
- **Furniture actions are not all real state.** Coffee, tea, cooking, watering, the window and music
  still produce a pose and a toast; they do not yet create a persistent cup, plant or window state.
  The plan records this as the next gate.
- **A door leaf is visual.** Traversal is not blocked while the leaf is mid-swing.
- **Arabic and German are first-pass.** Both dictionaries are complete and parity-tested; fashion
  terms remain English and a native copy edit is still recommended.
- **The 1.1.0 HUD has not been visually reviewed.** It was changed after the last screenshots; the
  partner chip, compact self strip, four-tab navigation and room-map sheet are implemented, not seen.
- **No performance measurement.** Demand-based rendering, delta-time smoothing and incremental
  materials are implemented, but frame time, draw calls, texture memory and long-session heap were
  not measured on a device.
- **Cloud browser testing uses software WebGL.** It produced performance warnings and is not a
  substitute for a physical device.
- **The living light is a designed model.** Dawn and sunset follow the visitor's clock, but the sky
  is interpolated rather than simulated: there is no weather, no geolocation lookup, and no shadow
  from anything except the stylised sun.
- **The ambience pass was reviewed at phone width only.** Midday, 21:40 and the arrival veil were
  seen in the cloud browser at ~408 CSS px; the desktop composition and the light at 1440 px have
  not been re-reviewed since.

## Verification actually run

- `npm run typecheck` — clean.
- `npx vitest run tests/unit` — 67 tests, 10 files.
- `npx tsx --test tests/integration/account-lifecycle.test.ts` — 2 pass, but this runs the retired
  `server/` process, not the deployed Worker.
- `npm run build:sites` — succeeds; `sites-dist/worker.js` 85.0 KiB.
- Local Worker under `wrangler dev` with fresh D1/R2: health, page with CSP/HSTS, unauth 401,
  register/home/activity, exact 30-minute expiry, cross-origin 403, invitation, two-seat pairing,
  partner activity visibility, full-home 409 and a state move.
- Backend stream (same session, not re-run by the release owner): concurrent rituals, cursor paging,
  range forms, streamed 413 without Content-Length, atomic limits, quota races and account deletion.

The exact command log and bundle sizes are in
[docs/engineering/RELEASE_VERIFICATION.md](engineering/RELEASE_VERIFICATION.md).

**Not covered:** real microphone capture and playback, two physical devices, iOS Safari, flaky-network
reconnection, hardware Back, long-duration Three.js memory growth, the 1.1.0 HUD at any viewport,
every privacy-control combination and every furniture interaction. These need manual device testing;
do not claim them as verified.

## Data and recovery

- D1 and R2 are separate services. A restore must pair the database with the bucket that contains its
  voice objects.
- Deleting the last member removes the home and its media. Leaving with a partner present clears the
  leaver's member-scoped rows and frees the seat.
- Voice objects are private; keep provider credentials and backups protected.
