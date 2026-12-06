# Repository audit — 6 December 2026

**Baseline inspected:** `ef83d893b0f28fbc9aa0df838a254b80db8b559b` (`main`)
**Audit sources:** source at that revision, `README.md`, `docs/*`, `artifacts/*`, the deep technical
audit supplied with this task, and the running checks recorded in
[`RELEASE_VERIFICATION.md`](RELEASE_VERIFICATION.md).
**Scope of this release:** correctness, privacy, persistence and the spatial/rendering core. Art
pipeline, VRM characters and physical-device QA are explicitly out of this release and are recorded
as such.

## What was preserved

The product boundary (exactly two people, private home, async voice only), the Cloudflare
architecture (Worker + D1 + R2 + managed Realtime), the D1 two-seat trigger, hashed single-use
invitations, Worker-side authorization, the warm art direction, the original Canvas2D character
system and the written honesty in `docs/LIMITATIONS.md`. No backend migration was made.

## Confirmed defects and their disposition

Confidence: **C** = confirmed from source, **R** = confirmed by a runtime check in this session,
**N** = needs runtime/device verification.

| ID | Defect (baseline) | Evidence | Disposition |
| --- | --- | --- | --- |
| NAV-01 | `findPath()` returned `[from]` for failure, so an unreachable target could teleport a body | C | **Fixed.** Discriminated `PathResult`; `from === to` is a distinct success; blocked nodes supported. Unit-tested. |
| NAV-02 | Actor committed the destination room before arrival | C | **Fixed.** `ActorMotion` keeps `currentNav`, `targetNav`, `status`, `movementId`, `routeVersion`; current location advances only on completed segments. Unit-tested. |
| NAV-03 | Retargeting mid-edge could create a discontinuous route | C | **Fixed.** The new route starts from the live interpolated position onto the next valid node; stale movement IDs are ignored. Unit-tested. |
| NAV-04 | Camera/picking disagreed during a room transition | C | **Fixed.** Separate `displayedRoom`, `targetRoom`, `transitionState`; picking and taps are locked until framing settles; visibility covers both rooms while moving. |
| DOOR-01 | Every door existed only from the living-room side | C | **Fixed.** Every `Doorway` now carries both portal nodes, hinge/swing metadata and hotspots in both rooms; scene tests assert reachability in both directions. |
| VOICE-01 | Closing chat did not stop an active microphone | C | **Fixed.** Chat close, visibility hidden, `pagehide`, unmount and sign-out discard the take; the recorder is generation-guarded. Not device-tested (N). |
| VOICE-02 | Duration limit depended on the waveform analyser | C | **Fixed.** `RecordingClock` owns duration and the 60 s auto-stop; analyser is decoration. Unit-tested. |
| VOICE-03 | Failed `MediaRecorder` construction could leak the stream | C | **Fixed.** Every acquisition/init failure stops all tracks, closes the context, cancels timers and surfaces an error. |
| PRES-01 | A full presence snapshot did not mark absent members offline | C | **Fixed.** Snapshot is authoritative; `presence:sync` emits missing members as offline with last-seen. Unit-tested. |
| ACT-01 | “Studying — 30 minutes” never expired | C | **Fixed.** Server computes and stores `expires_at`; views suppress expired activity; maintenance deletes it; client clock also trims. |
| RIT-01 | Concurrent ritual answers could overwrite each other | C | **Fixed.** Normalized `ritual_entries` with a composite primary key and atomic UPSERT. |
| RATE-01 | Rate-limit counter was read-then-written | C | **Fixed.** One atomic conditional increment statement. |
| BODY-01 | JSON/voice bodies were buffered before size rejection | C | **Fixed.** Streamed byte counting with early cancel; Content-Length is only a hint. |
| QUOTA-01 | Voice quota check could race with a concurrent upload | C | **Fixed.** D1 reservation ledger with conditional reserve/commit/release. |
| RANGE-01 | `bytes=-N` was parsed as `0..N` | C | **Fixed.** Normal, open-ended and suffix ranges; malformed/unsatisfiable → `416` with `Content-Range: bytes */size`. Unit-tested. |
| MSG-01 | Message listing did N+1 queries and a timestamp-only cursor | C | **Fixed.** Batched reactions/voice hydration and opaque `(created_at,id)` cursor. Unit-tested cursor codec. |
| HYD-01 | Partial hydration was reported as fully synchronized | C | **Fixed.** Per-collection `idle/loading/fresh/failed` state, retry that keeps good data, global timestamp only when all fresh. |
| RECON-01 | Reconnect started duplicate hydrations | C | **Fixed.** Single-flight reconciliation with generation guards. |
| OPT-01 | An old failed move could roll back a newer intent | C | **Fixed.** Command sequence numbers; stale acks/rollbacks ignored. |
| OUTBOX-01 | “Saved offline” was not durable and the key was missing | C | **Fixed.** IndexedDB outbox per home/user with idempotent client ids, flush on reconnect, honest `chat:queued` only after persistence. |
| MEDIA-01 | Optimistic voice blob URLs survived upload | C | **Fixed.** Revoked on acknowledgement; authenticated route used thereafter; revoked on delete/sign-out. |
| HIST-01 | Browser Back drifted from panel state | C | **Fixed.** One overlay-history planner (push/replace/back), unit-tested. |
| MODAL-01 | Nested sheets fought over Escape and body lock | C | **Fixed.** One modal stack: topmost Escape/Tab trap, reference-counted scroll lock, inert background, focus restore. |
| CONFIG-01 | Any home-style change rebuilt the whole 3D scene | C | **Fixed.** Materials mutate in place; lamp changes recolor lights; actors, camera and interactions survive. |
| RENDER-01 | The renderer ran continuously on a static scene | C | **Fixed.** Demand-based scheduler sleeps when nothing animates; dt-based smoothing. |
| LIGHT-01 | Trace `strength` did not affect opacity | N | **Open** — trace visibility is truthful per room/member, but the age curve is not reworked. |
| OBJ-01 | Several furniture actions only produced a toast | C | **Open** — coffee/tea/cook/water/window/music are still pose + message, not persistent object state machines. Recorded in `KNOWN_ISSUES.md`. |
| I18N-01 | German was not a locale | C | **Fixed.** Complete `de` dictionary with key/placeholder parity test; settings option, dates and relative times localized. Native review still recommended. |
| ART-01 | Furniture/characters are procedural, not authored 3D | C | **Open by scope** — no Blender source or VRM characters were produced in this environment. |
| UX-01 | Permanent header, partner card, room strip, self bar and five tabs smothered the scene | R (source and captures) | **Improved** — partner chip, compact self strip, four tabs, on-demand room map. Not visually re-reviewed after the change (N). |

## Method and limits

The audit distinguishes what was confirmed by reading code, what was proven by an automated check,
and what still needs a browser or a physical device. No physical phone, real microphone, real
two-device network or production deployment was exercised in this release. The `server/` directory is
still historical only; its integration suite runs, but it is not the deployed backend.
