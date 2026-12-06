# ADR 0004 — Release 1.1.0 scope: correctness before art

**Date:** 2026-12-06
**Status:** Accepted

## Context

The master prompt asks for a full reconstruction: authored Blender interiors, original VRM 1.0
characters, a new atelier, a Three.js migration, optional Recast navigation and a WebGPU path. It also
requires that P0 correctness and privacy ship first, and that no gate be called passed without
evidence.

This environment has no Blender authoring session, no character-art production pipeline, no physical
phone and no GPU profiling harness. Fabricating “3D assets” from primitives and calling them authored
would violate the product's own honesty rule.

## Decision

Ship the correctness, persistence, spatial-contract, rendering-lifecycle, localization and HUD work
that can be implemented and tested here. Explicitly record the art/character pipeline as **BLOCKED**
and leave the current Canvas2D character as the honest renderer.

Also deferred, with reasons:

- **Three.js r169 → r187:** needs a visual/performance budget and a stepwise migration gate; a
  lockfile-only bump is not acceptable.
- **Recast navigation:** the fixed graph is now typed and tested; WASM bundle/initialization cost has
  no measured justification yet.
- **WebGPU:** stays a future progressive-enhancement decision; no second renderer without a device
  matrix.
- **Object state machines:** next gate; several furniture actions remain pose + toast until then.
- **Emergency deployment:** this release changes the schema and client; it is committed and locally
  built, not deployed from this session.

## Consequences

- The release is an engineering-hardening release, not the “next-generation art” release. It must not
  be described as the latter.
- The next session can resume from `IMPLEMENTATION_PLAN.md` without reconstructing context.
