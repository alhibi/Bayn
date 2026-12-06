# Release verification — 1.1.0

**Date:** 6 December 2026
**Revision:** working tree on `freebuff/2d76caacecee602db5985ad5`, based on `ef83d89`
**Environment:** cloud Linux VM, Node 24.22.1, npm 11.19.1, no physical device, no GPU profiler.

## Commands actually run by the release owner

| Command | Result |
| --- | --- |
| `npm run typecheck` | exit 0 (`tsc --noEmit` + Worker config) |
| `npx vitest run tests/unit` | **67 passed**, 10 files, 2.43 s |
| `npx tsx --test tests/integration/account-lifecycle.test.ts` | **2 passed**, 5.5 s — this suite spawns `server/index.ts`, the historical Node backend, not the deployed Worker |
| `npm run build:sites` | exit 0 — client build, Worker typecheck, `sites-dist/worker.js` **85.0 KiB** |

Bundle observations from the build log: `index.css` 116.46 kB (gzip 30.02 kB), `three` chunk 477.16 kB
(gzip 120.12 kB), home chunk 135.24 kB (gzip 39.75 kB), main chunk 297.65 kB (gzip 94.44 kB). These
are bundle sizes, **not** frame-time measurements.

## Test coverage added in this release

- Navigation: reachable/invalid/blocked/unreachable, already-there semantics, both directions of every
  doorway (12 tests).
- Movement: arrival, no teleport, truthful current room, retarget continuity, stale movement ids,
  mid-edge failure, explicit snap, threshold visibility (10 tests).
- Presence snapshot reconciliation (5), overlay history planner (5), byte-range parser (8), compound
  cursor (3), IndexedDB outbox (1), recording clock (7), locale parity (11), appearance (5).

## Worker smoke run by the release owner

The built Worker was started with `wrangler dev --local --port 8801 --persist-to .wrangler-smoke2`
against fresh local D1/R2 and exercised with real HTTP requests:

| Check | Result |
| --- | --- |
| `GET /api/health` | `200` |
| `GET /` | `200`, CSP header present, HSTS header present |
| `GET /api/me` without a session | `401 unauthenticated` |
| Register first account | `200`, user id returned |
| Create home | `200` |
| Set 30-minute activity | `200`; `expiresAt - startedAt` exactly 30 minutes |
| `POST /api/mood` with `Origin: https://evil.example` | `403` |
| Create invitation | `200`, 43-character token |
| Register second account and accept invitation | `200`, partner id matches first account |
| Second account `GET /api/me` | `200`; sees the first account's `studying` activity |
| Create another invitation with both seats full | `409` |
| Move to `l.center` | `200`, room `living`, revision `2` |
| Stop the server, check the port | no listener left |

No Worker errors were logged after a clean start. The first attempt failed because an earlier
`workerd` held the port after its npm wrapper was killed and its persistence directory was removed;
that was a test-harness cleanup mistake, and the clean rerun above is the recorded evidence.

## Backend checks reported by the backend stream (not re-run by the release owner)

The backend stream additionally reported: German round-trip; activity visible then hidden after
expiry; concurrent ritual answers retained; cursor paging; voice upload/playback with no-store and
suffix/open/416 ranges; streamed 413 without Content-Length; 25 concurrent logins yielding 20×401 and
5×429; two concurrent uploads under a small cap yielding one 200 and one 507; account deletion
leaving the partner's home intact and quota returning to 0.

Those deeper concurrency checks are evidence from the same session, not a continuously reproducible
CI check. `VER-04` records this gap.

## Not run

- Playwright two-context E2E (`tests/e2e/pairing.spec.ts`).
- Any browser/visual review after the HUD change; no screenshots were captured for 1.1.0.
- Real microphone capture, Android Chrome/PWA, iOS Safari, 60/90/120 Hz, thermal or long-session
  memory.
- Production or Preview deployment; no remote data was written in this release.
- Lighthouse/axe/performance audits.

## Honest conclusion

The code typechecks, all unit tests pass, the historical integration suite passes and the production
Sites bundle builds. The P0 navigation/privacy contracts and the persistence hardening are implemented
with tests at the pure/domain layer. The art pipeline, object-state depth, physical-device behavior and
the new HUD composition remain unverified or not started, exactly as recorded in
`REQUIREMENTS_MATRIX.md`.
