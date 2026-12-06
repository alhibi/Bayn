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
  volumetric model.
- **Decor placement is floor-only.** No rotation control, wall mounting or collision editing.
- **Arabic copy is first-pass.** Interface chrome is translated; fashion terms remain English and a
  native copy edit is still recommended.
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
- `npm run test:unit` — 13 tests (navigation/A*, home config, appearance).
- `npm run build:sites` — succeeds; Worker bundle ~76 KiB plus assets.
- Local Worker: health, registration, home, invitation, concurrent accept (`200`/`409`), message,
  R2 upload/read, Range `206`, export.
- Preview over HTTPS: two accounts, pairing, message, voice/Range, export, tickets.
- Preview realtime: presence, message broadcast, typing, reconnect with a fresh ticket, non-member
  `403`.
- Production: page/assets and health `200`, registration, home, realtime ticket and a `ready`
  WebSocket frame; the test account was deleted afterwards.
- Preview browser: sign-in, home creation, character creation, Three.js scene, API collections and
  ticket. Only a Cloudflare WebGL performance warning appeared in the console.
- Ambience and traces pass: `typecheck`, 13 unit tests and the Sites build are clean; the cloud
  browser rendered midday, 21:40 and the arrival veil at phone width with no console errors.

**Not covered automatically:** real microphone capture and playback, two physical devices, iOS
Safari, flaky-network reconnection, long-duration Three.js memory growth, every privacy-control
combination and every furniture interaction. These need manual device testing; do not claim them as
verified.

## Data and recovery

- D1 and R2 are separate services. A restore must pair the database with the bucket that contains its
  voice objects.
- Deleting the last member removes the home and its media. Leaving with a partner present clears the
  leaver's member-scoped rows and frees the seat.
- Voice objects are private; keep provider credentials and backups protected.
