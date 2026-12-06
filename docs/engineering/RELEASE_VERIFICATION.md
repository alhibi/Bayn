# Release verification — 1.1.0

**Date:** 6 December 2026
**Revision:** working tree based on `f8d6d5a`, branch `freebuff/2d76caacecee602db5985ad5`
**Environment:** cloud Linux VM, Node 24.22.1, npm 11.19.1, no physical device, no GPU profiler.

## Commands actually run by the release owner

| Command | Result |
| --- | --- |
| `npm run typecheck` | exit 0 (`tsc --noEmit` + Worker config) |
| `npx vitest run tests/unit` | **67 passed**, 10 files, 2.76 s |
| `npm run test:integration` | **2 passed**, 5.28 s — this suite spawns `server/index.ts`, the historical Node backend, not the deployed Worker |
| `npm run build:sites` | exit 0 — client build, Worker typecheck, `sites-dist/worker.js` **85.0 KiB** |
| `npm run test:worker` | **1 passed**, 2.68 s test / 6.81 s process — real `workerd` via Wrangler with temporary D1/R2 |

Bundle observations from the final build log: `index.css` 116.77 kB (gzip 30.09 kB), `three` chunk
477.16 kB (gzip 120.12 kB), home chunk 135.26 kB (gzip 39.76 kB), main chunk 297.65 kB (gzip 94.44 kB).
These are bundle sizes, **not** frame-time measurements.

## Test coverage added in this release

- Navigation: reachable/invalid/blocked/unreachable, already-there semantics, both directions of every
  doorway (12 tests).
- Movement: arrival, no teleport, truthful current room, retarget continuity, stale movement ids,
  mid-edge failure, explicit snap, threshold visibility (10 tests).
- Presence snapshot reconciliation (5), overlay history planner (5), byte-range parser (8), compound
  cursor (3), IndexedDB outbox (1), recording clock (7), locale parity (11), appearance (5).
- Worker API integration: health + CSP, anonymous `401`, registration, home creation, exact
  30-minute activity expiry, cross-origin `403`, invitation token shape, second-seat acceptance,
  partner activity visibility, `home_full` `409`, and state move to revision `2`.

## Worker integration test (new in CI)

`tests/integration/worker-api.test.ts` starts the actual Worker with:

```bash
node node_modules/wrangler/bin/wrangler.js dev --local --port <free-port> --persist-to <temp-dir>
```

It talks to the Worker over real HTTP using a cookie-aware client. The test creates its own temporary
D1/R2 persistence directory, forces `CI=1` and `WRANGLER_SEND_METRICS=false`, and asserts:

| Check | Result |
| --- | --- |
| `GET /api/health` | `200`; CSP contains `font-src 'self' data:` and `nosniff` is present |
| `GET /api/me` without a session | `401` |
| Register first account | `200` |
| Create home | `200` |
| Set 30-minute activity | `200`; `expiresAt - startedAt` exactly 30 minutes |
| `POST /api/mood` with `Origin: https://evil.example` | `403` |
| Create invitation | `200`, 43-character token |
| Register second account and accept invitation | `200`, partner id matches first account |
| Second account `GET /api/me` | `200`; sees the first account's `studying` activity |
| Create another invitation with both seats full | `409`, code `home_full` |
| Move to `l.center` | `200`, room `living`, revision `2` |

Cleanup runs in `t.after`: the test kills the Wrangler process group with `SIGTERM`, falls back to
`SIGKILL`, waits for exit, then removes the temporary persistence directory. In CI the step runs after
`npm run build:sites`, so `dist/` exists and the Worker serves the built assets.

## Live visual review

The review used the real Cloud browser, not static inspection. Mobile measurements used CDP
`Emulation.setDeviceMetricsOverride` at **390 × 844** because `page.setViewportSize` produced an
`innerWidth` of 408. Desktop was **1440 × 900**. Screenshots are stored in the local
`artifacts/review-1.1.0/` review folder; they are intentionally not committed (31 MB of PNGs).

| Screen / check | Evidence | Result |
| --- | --- | --- |
| Auth, mobile and desktop | `auth-mobile.png`, `auth-desktop.png` | No clipping or overflow |
| Registration / home creation / character creation | `create-mobile.png`, `after-register-mobile.png`, `after-home-mobile.png` | Flowed correctly |
| Home, mobile 390 and 408 | `home-mobile-390.png`, `home-mobile.png` | `innerWidth = scrollWidth = 390`; no horizontal overflow |
| Home, desktop | `home-desktop.png` | Intended room composition; no overlap |
| Rooms map, More sheet, mobile | `rooms-mobile.png`, `more-mobile.png` | Correct; More scrolls internally |
| Settings, mobile LTR before fix | `settings-mobile.png` | **Defect:** language label and control were in one misaligned row |
| Settings, mobile RTL before fix | `settings-ar-mobile-2.png` | **Defect:** same row left a large gap and did not align |
| Home, mobile RTL before fix | `home-ar-mobile.png` | **Defect:** More tab focus ring was clipped by the screen edge |
| Settings, mobile after fix | `settings-mobile-fixed.png` | Label at `top 342.8`, control at `top 376.1`, both `340 px` wide |
| Settings, mobile RTL after fix | `settings-ar-mobile-fixed.png` | `lang=ar`, `dir=rtl`; label at the right and control full width |
| Tab focus after fix | `tab-focus-fixed-390.png` | `outline-offset: -2px`; More tab spans `7–99.5 px` inside a `390 px` viewport |
| Settings, desktop after fix | `settings-desktop-fixed-en.png` | Side panel 376 px; label stacked above full-width control |
| Home, desktop after fix | `home-desktop-fixed-en.png` | No regression from the CSS changes |
| Production settings, mobile RTL | `prod-settings-ar-mobile.png` | Same stacked row on the live domain |
| Production focus, mobile RTL | `prod-focus-ar-mobile.png` | Focus ring fully visible inside the live viewport |

## Defects fixed and verified

1. **CSP blocked `data:` fonts.** `font-src 'self'` rejected six inlined font faces. `worker/http.ts`
   and `public/_headers` now use `font-src 'self' data:`. The deployed response header contains
   `data:`; after a fresh page load, the console had no font CSP errors and
   `document.fonts.status` was `loaded` for both Fraunces and IBM Plex Sans Arabic.
2. **Language row was not aligned.** `settings.tsx` now gives the row `settings-language`, and CSS
   stacks the label above a full-width segmented control. The 390 px measurement above is from the
   fixed layout; the same layout was confirmed in RTL and on the desktop side panel.
3. **Tab focus ring was clipped at the viewport edge.** `.tab:focus-visible` now uses
   `outline-offset: -2px` plus an inset ring. The fixed 390 px RTL screenshot shows the complete ring
   inside the viewport.

## Deployment after the fixes

| Environment | Operation | Result |
| --- | --- | --- |
| Preview | `visual-fixes-110` | succeeded at 16:13:34 UTC; `index-DAhqvB5D.js`, `index-CChsee9E.css` |
| Production | `visual-fixes-110-prod` | succeeded at 16:18:12 UTC; same asset hashes, health `200` |

The deployed CSP on both environments contains `font-src 'self' data:`. The live production page
loaded in Arabic (`dir=rtl`), and the temporary review account's home, character, settings and focus
states were exercised there.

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
- Real microphone capture, Android Chrome/PWA, iOS Safari, 60/90/120 Hz, thermal or long-session
  memory.
- Blender/VRM 1.0 asset authoring or VRM import.
- Lighthouse/axe/performance audits.

## Honest conclusion

`typecheck`, 67 unit tests, 2 historical integration tests, the production Sites build and the new
real-Worker integration test all pass. The three visual defects found in the first live review are
fixed, redeployed to Preview and Production, and rechecked in fresh screenshots at 390 px and 1440 px.
The art pipeline, physical-device behavior and frame-time/memory behavior remain unverified, exactly
as recorded in `REQUIREMENTS_MATRIX.md`.
