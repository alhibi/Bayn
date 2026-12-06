# Requirements matrix

Status values: `NOT_STARTED`, `IN_PROGRESS`, `IMPLEMENTED`, `VERIFIED`, `BLOCKED`.
**Implemented is not verified.** `VERIFIED` requires a test or a recorded runtime check in
[`RELEASE_VERIFICATION.md`](RELEASE_VERIFICATION.md). Physical-device and art-pipeline rows are
blocked by the environment, not silently passed.

## Gate 1 — correctness and privacy

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| G1-01 | No-route never teleports a character | VERIFIED | `tests/unit/world.test.ts`, `tests/unit/motion.test.ts` |
| G1-02 | Current location, target and movement status are separate | VERIFIED | `ActorMotion` state tests; UI uses arrival events |
| G1-03 | Retargeting stays on a valid route and rejects stale completions | VERIFIED | Motion tests (stale id, mid-edge failure, continuity) |
| G1-04 | Taps during camera transition are coherent | IMPLEMENTED | Picking/taps locked in `World`; not browser-tested |
| G1-05 | Closing chat cannot leave the microphone recording | IMPLEMENTED | Recorder lifecycle; needs physical device |
| G1-06 | Duration limit is independent of waveform support | VERIFIED | `RecordingClock` tests |
| G1-07 | Full presence snapshots mark absent members offline | VERIFIED | `tests/unit/presence.test.ts` |

## Gate 2 — persistence, concurrency and recovery

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| G2-01 | Activity expires from server time | IMPLEMENTED | Schema/view/maintenance changes; backend stream ran a local Worker check |
| G2-02 | Concurrent ritual answers cannot be lost | IMPLEMENTED | Atomic UPSERT; backend stream local concurrency check |
| G2-03 | Rate-limit counter is atomic | IMPLEMENTED | Single conditional increment; backend stream burst check |
| G2-04 | Request bodies are byte-capped while streaming | IMPLEMENTED | Reader-based caps; backend stream no-Content-Length check |
| G2-05 | Voice quota is reserved atomically | IMPLEMENTED | Reservation ledger; backend stream concurrent-upload check |
| G2-06 | Range: normal/open/suffix/invalid | VERIFIED | `tests/unit/storage-range.test.ts` |
| G2-07 | Message pages are batched and deterministically cursored | IMPLEMENTED | Batched hydrator + cursor codec; `tests/unit/cursor.test.ts` |
| G2-08 | Partial hydration is visible and retryable | IMPLEMENTED | Per-collection sync state; not UI-surfaced yet |
| G2-09 | Optimistic rollback cannot erase a newer move | IMPLEMENTED | Command sequence in store |
| G2-10 | Durable offline outbox | IMPLEMENTED | IndexedDB module + unit test; not device-tested |
| G2-11 | Browser Back and nested sheets | IMPLEMENTED | Pure planners tested; DOM modal stack not browser-tested |

## Gate 3 — spatial object model

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| G3-01 | Doors are bidirectional portals with hinge/swing metadata | VERIFIED | World test asserts both portal nodes; both-side hotspots implemented |
| G3-02 | Navigation distinguishes invalid/blocked/unreachable | VERIFIED | World tests |
| G3-03 | Camera transition state is explicit | IMPLEMENTED | `displayedRoom` / `targetRoom` / `transitionState`; not browser-tested |
| G3-04 | World settings update incrementally | IMPLEMENTED | In-place palettes/lights; regression test not yet automated |
| G3-05 | Demand-based rendering with delta time | IMPLEMENTED | Scheduler in `World`; frame-time measurement not recorded |
| G3-06 | Furniture actions have persistent object state | NOT_STARTED | See `KNOWN_ISSUES.md` OBJ-01 |

## Gate 4 — art and character pipeline

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| G4-01 | Blender source project + naming/export conventions | BLOCKED | No Blender authoring environment or art-production session in this run |
| G4-02 | Original VRM 1.0 character pair + animation clips | BLOCKED | Same; current Canvas2D rig retained as the honest renderer |
| G4-03 | glTF/GLB optimization pipeline | NOT_STARTED | Depends on G4-01 |
| G4-04 | Mature atelier with large 3D preview | NOT_STARTED | Depends on G4-02 |
| G4-05 | Three.js r169 → modern stable migration | NOT_STARTED | Deliberate: needs visual/performance budget and stepwise verification |

## Gate 5 — UX and localization

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| G5-01 | Scene-first main screen, fewer permanent layers | IMPLEMENTED | Partner chip, compact self strip, four tabs, on-demand room map; not visually re-reviewed |
| G5-02 | World carries presence/room truth | IMPLEMENTED | Arrival events drive room labels for both people; no device test |
| G5-03 | Complete `ar` / `en` / `de` locales | VERIFIED | Key/placeholder parity test, 482 keys per locale |
| G5-04 | Ambient bubble vs conversation history vs placed note | IN_PROGRESS | Bubble + history exist; pinning a message as a persistent surface is not separated from gifts |
| G5-05 | Spatial memory wall/timeline | NOT_STARTED | Memories remain a panel |
| G5-06 | Touch targets, zoom, contrast | IN_PROGRESS | Existing token system; not audited with axe or a device |
| G5-07 | No fake furniture outcomes | IN_PROGRESS | Move/pose interactions are honest; several toasts still imply unimplemented results |

## Gate 6 — verification and release

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| G6-01 | Typecheck | VERIFIED | `npx tsc --noEmit`, exit 0 |
| G6-02 | Unit tests | VERIFIED | 67 tests, 10 files |
| G6-03 | Worker integration under workerd | VERIFIED | Local `wrangler dev` smoke: health, CSP/HSTS, 401, register, home, activity expiry, cross-origin 403, invite, two-seat pairing, partner activity, full-home 409, state move; see `RELEASE_VERIFICATION.md` |
| G6-04 | Historical account-lifecycle integration | VERIFIED | 2 tests pass (`server/`, not the deployed Worker) |
| G6-05 | Two-context E2E | NOT_STARTED | Playwright spec exists, not run |
| G6-06 | Physical Android/iOS test | BLOCKED | No physical device in this environment |
| G6-07 | Visual review at 390/430/1440 | BLOCKED | HUD changed after the last captures; must not be claimed |
| G6-08 | Long-session memory/thermal | BLOCKED | Needs physical device |
