# Changelog

All notable changes to BAYN. Format follows Keep a Changelog; versions follow Semantic Versioning.

## [1.1.0] — 2026-12-06

A correctness, privacy and spatial-contract release. Not the art-pipeline release; see
`docs/engineering/DECISIONS/0004-release-scope.md`.

### Added

- Complete German locale (`de`) alongside English and Arabic, with key and placeholder parity tests,
  German date/relative-time formatting and a language option in settings.
- Explicit movement lifecycle (`ActorMotion`) with current node, target, status, movement id, route
  version and arrival time.
- Blocked-node support and a discriminated `PathResult` for navigation.
- Bidirectional door portals with hinge/swing metadata, hotspots in both rooms and an opening leaf.
- On-demand room map, compact partner chip and compact self strip; bottom navigation reduced to four
  destinations.
- Durable IndexedDB outbox for text messages, scoped per home and user, with idempotent client ids.
- Per-collection hydration state and `retryHydration()`.
- Single modal stack for nested sheets and a tested overlay-history planner.
- Pure byte-range parser and compound `(created_at, id)` message cursor.
- Activity `expires_at`, `ritual_entries`, `voice_usage` reservation ledger, additive schema v2 and
  idempotent migration.
- Demand-based render scheduler with delta-time smoothing.

### Changed

- Home-style changes mutate materials and lamp lights in place instead of rebuilding the scene.
- Room labels change when a body actually arrives, for both people, not when a destination is
  requested.
- Reconnect is single-flight and generation-guarded; a stale response cannot overwrite newer state.
- Voice blob URLs are revoked as soon as the server acknowledges the object.
- Request bodies are consumed as streams with a byte ceiling; Content-Length is only a hint.
- Mutations with a browser-attested cross-site `Sec-Fetch-Site` are rejected even without `Origin`.
- Voice responses use `private, no-store`; a CSP and conditional HSTS are delivered.

### Fixed

- Unreachable navigation no longer teleports a character.
- A character no longer claims a room before arrival.
- Retargeting mid-walk no longer produces a discontinuous route or accepts stale completions.
- Closing chat/backgrounding the page stops and discards an active recording.
- The 60-second recording limit no longer depends on the waveform analyser.
- Microphone tracks are released when recorder construction fails.
- Full presence snapshots mark missing members offline.
- Activity expires; concurrent rituals cannot overwrite each other; rate limits are atomic.
- Voice quota cannot be double-spent by concurrent uploads.
- Suffix ranges return the last N bytes; unsatisfiable ranges return 416.
- Message pages no longer grow database round trips linearly.
- Offline text is durable and the UI no longer claims persistence it did not achieve.
- An older failed move cannot roll back a newer intent.
- Browser Back closes exactly one overlay; nested sheets share one lock and one Escape handler.

### Not included

Blender source assets, VRM 1.0 characters, the 3D atelier, Three.js migration, Recast navigation,
WebGPU, persistent furniture object state, push notifications, account recovery, E2EE and physical
device verification. These are recorded in `docs/engineering/KNOWN_ISSUES.md`.

## [1.0.0]

Initial public repository: Cloudflare Worker + D1 + R2 + managed Realtime, two-seat home, procedural
apartment, Canvas2D characters, text and async voice, gifts, memories, wishlist, rituals, English and
Arabic, PWA shell.
