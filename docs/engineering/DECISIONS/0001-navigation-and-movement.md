# ADR 0001 — Typed navigation and an explicit movement lifecycle

**Date:** 2026-12-06
**Status:** Accepted

## Context

The hand-authored A* graph returned `[from]` for both “already there” and “no route”. The actor
treated `path.length <= 1` as completion and wrote the destination coordinates directly, which could
teleport a body through walls. Current location, target and movement were the same variable, so the
UI could claim the destination room before arrival.

## Decision

1. `findPath(from, to, { blocked })` returns a discriminated `PathResult`:
   `{ reachable: true, path, cost }` or `{ reachable: false, reason: 'invalid-node' | 'blocked' | 'unreachable' }`.
2. `ActorMotion` owns `currentNav`, `targetNav`, `status`, `movementId`, `routeVersion`,
   `blockedReason` and `arrivedAt`. Current location advances only when a segment completes.
3. A retarget starts from the live interpolated position, projects onto the next valid node, bumps
   `movementId`, and discards any event from an older id.
4. An unreachable target stops the body where it is. It never snaps to the target.
5. The scene calls back only on real arrivals. Room labels and partner rooms use those events, not
   the requested destination.

## Consequences

- The graph remains appropriate for a small fixed apartment; no WASM/navigation mesh is needed yet.
- The client refuses an invalid destination before mutating camera/state; the scene still defends
  itself if the graph and UI disagree.
- Door traversal is not yet gated on the door's opening state (see `KNOWN_ISSUES.md` OBJ-02).
