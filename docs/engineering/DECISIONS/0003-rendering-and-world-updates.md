# ADR 0003 — Demand-based rendering and incremental world updates

**Date:** 2026-12-06
**Status:** Accepted

## Context

The scene rebuilt itself on every home-style change: actors were disposed, the layout cleared, and
materials recreated, which could interrupt a walk and reset transient state. The renderer also ran a
continuous animation loop on a completely static apartment, and smoothing used fixed per-frame
coefficients, so 120 Hz ran twice as fast as 60 Hz.

## Decision

1. **Incremental configuration.** `updateMaterials` mutates the existing material set in place from
   cached palette textures. A lamp change recolors the point lights. No geometry is disposed and no
   actor is recreated. A full scene rebuild is reserved for future topology changes.
2. **Demand-based scheduler.** A single `invalidate(activeMs)` entry point starts the loop only when
   something can change. The tick renders while a camera transition, pan, door swing, actor walk,
   pose transition, ambience interpolation or short interaction window is active; otherwise it
   renders the final settled frame and stops. A hidden document settles immediately.
3. **Delta time.** Pan, ambience and arrival dimming use `1 - exp(-k·dt)` with clamped dt, so display
   refresh rate does not change the speed of motion.
4. **Transition truth.** `displayedRoom`, `targetRoom` and `transitionState` are separate; picking is
   disabled while the camera is between rooms, and both adjoining rooms remain visible.

## Consequences

- Battery/GPU work drops on a static scene without changing domain state.
- Because blinking and dust are active-window effects, a sleeping scene is visually still. This is
  intentional; the apartment wakes on touch, arrival, movement or ambience change.
- Frame-time and memory claims still require measurement on a physical device.
