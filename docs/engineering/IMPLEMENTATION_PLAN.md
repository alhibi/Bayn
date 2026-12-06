# Implementation plan

The order follows the master prompt: correctness and privacy before visual expansion, and no gate is
called complete without evidence.

## Shipped in 1.1.0

1. **Navigation truth.** Typed `PathResult`, blocked-node support, separate current/target/status in
   `ActorMotion`, live-position retargeting, stale movement IDs, no teleport on failure.
2. **Camera coherence.** `displayedRoom` vs `targetRoom`, a transition lock for picking, and both
   adjoining rooms visible while the camera moves.
3. **Bidirectional doors.** Every doorway carries portals on both sides, hinge/swing metadata and
   hotspots in both rooms; the leaf opens on use and settles shut.
4. **Incremental world.** Palettes and textures mutate in place, lamp changes recolor lights, and
   actors/camera/selection survive a style change.
5. **Demand-based rendering.** A scheduler renders only while something changes; delta-time
   smoothing replaces per-frame coefficients; hidden tabs settle immediately.
6. **Recorder privacy.** Monotonic clock owns the 60 s limit; every failure path releases the
   microphone; close/background/pagehide/unmount discard an active take.
7. **Persistence hardening.** Activity expiry, atomic ritual UPSERT, atomic rate limit, streamed body
   caps, quota reservations, correct byte ranges, batched message hydration and compound cursor.
8. **Client reconciliation.** Authoritative presence snapshots, per-collection sync state,
   single-flight reconnect, command-ordered optimistic moves, durable outbox, early blob revocation.
9. **Overlay correctness.** One history planner and one modal stack.
10. **Locale.** Complete German alongside Arabic and English, with parity tests and German dates.
11. **HUD reduction.** Partner chip, compact self strip, four tabs, on-demand room map; room labels
    wait for physical arrival.

## Next, in order

### 1. Object state machines (Gate 3 remainder)

- `kettle: idle → heating → ready → poured → reset`, `cup: empty → filled → placed`.
- Plant hydration/growth with a non-punitive slow curve.
- Window/curtain open state; lamp on/off persisted; coffee/tea produce a visible cup before a toast.
- Every affordance either changes durable/ephemeral object state or is relabelled as a pose.
- Acceptance: two clients see the same object state after commit; a stale toast cannot claim a cup
  that was never created.

### 2. Browser verification of this release

- Run the local Worker + Vite with two seeded accounts.
- Capture 390×844, 430×932 and 1440×900: arrival, both characters, each room, door transition,
  conversation, recording, room map, German RTL/LTR.
- Exercise hardware Back, nested sheets, camera-transition taps and the outbox across reload.
- Record actual results; do not inherit the previous screenshots.

### 3. Art pipeline (Gate 4)

- Blender source project, scale/naming/export conventions, hero living room, then the other rooms.
- Original VRM 1.0 pair, humanoid rig, expression morphs, spring bones, animation clips, atelier.
- glTF Transform + Meshopt/KTX2 budget; measure load, draw calls, triangles and texture memory.
- Three.js migration in steps (r169 → r179 → current) with a visual regression gate.
- Do not add Recast WASM until the fixed graph is proven insufficient; do not add WebGPU until a
  measured device matrix justifies a second renderer.

### 4. Product depth (Gate 5)

- Spatial memory wall/timeline; placed notes as durable objects distinct from gifts.
- Contextual object actions instead of generic sheets for every action.
- Full accessibility pass: 44 px targets, text zoom, contrast over real materials, axe scan.
- Native Arabic and German copy review.

### 5. Release gate (Gate 6)

- Two real accounts, two physical devices, two networks, microphone permission and denial,
  background/resume, 60/90/120 Hz and long-session memory.
- Two-context Playwright E2E and a paired D1+R2 restore drill.
- Only then can the product be described as production-ready.
