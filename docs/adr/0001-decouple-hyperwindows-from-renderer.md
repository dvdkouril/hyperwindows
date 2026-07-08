---
status: accepted
---

# Decouple the HyperWindows technique from any specific renderer via an adapter contract

## Context

The HyperWindows technique (linear selection widgets that spawn zoomed 3D sub-views laid
out by a Matter.js physics simulation) is currently implemented entirely inside a
SvelteKit app, with its layout/physics/selection logic directly coupled to Threlte
(`Scene.svelte`, `LayoutOptimizer.svelte`, `ModelPartWithInstancing.svelte`). We want to
render with a different library (starting with our own `uchimata`, and eventually protein
viewers such as Mol*, 3Dmol.js, or Jmol) without rewriting the technique itself each time.

## Decision

Extract **HyperWindows-core** — layout, physics, selection state, and projection math —
as a framework- and DOM-agnostic module that talks to any renderer only through a small,
explicit **RendererAdapter** contract, defined in TypeScript up front (contract-first,
not discovered by refactoring an implementation after the fact).

The contract assumes:

- **One shared canvas/scene**, not independent per-HyperWindow viewports. Every renderer
  we've looked at (the current app, uchimata, Mol*, 3Dmol.js) owns a single camera/canvas
  and hosts multiple structures inside it — none support being embedded as a sub-tree
  inside someone else's scene, so a "many independent viewports" design wouldn't fit any
  real backend anyway.
- **No live camera object crosses the boundary.** The shared camera is static in practice
  today (fixed position/fov; only individual HyperWindows rotate/zoom locally, never the
  camera as a whole). Core and adapter are each independently configured with the same
  fixed camera parameters and do their own projection math from that — nothing mutable is
  shared.
- **The adapter owns picking.** Raycasting/picking is reported back to core via callback,
  rather than core reimplementing hit-testing itself, since a backend may have an
  optimized internal representation (spatial index, GPU picking, etc.) core has no
  business duplicating.
- **The adapter must support cheap incremental transform updates** (position + rotation
  on an existing Structure) as a first-class operation, not a full scene teardown/rebuild
  — layout and orbit/zoom interaction update these continuously, every frame.
- **Core has zero Svelte/DOM dependency**, including for the selection widgets: core
  outputs widget geometry as plain data (center, radii, angles); actual SVG/canvas
  drawing is entirely the consumer's job. Using three.js/gl-matrix as pure math libraries
  (vectors, matrices) inside core is fine — using them as a live renderer is not.

## Considered options

- **Independent per-HyperWindow viewports**, each owning its own camera/canvas — rejected
  because it matches none of the actual target renderers (they're all single-scene,
  single-camera apps) and would have needed a much larger adapter surface per backend.
- **Sharing a live camera object** across the core/adapter boundary — rejected in favor of
  shared static parameters, since the camera doesn't actually move as a whole today; this
  avoids a class of shared-mutable-state coupling for no current benefit.
- **Core owns picking itself** using the geometry data it already holds — rejected in
  favor of adapter-owned picking, to let backends use their own optimized
  representations and to keep the required adapter surface small and uniform across very
  different rendering stacks (Mol* in particular is not three.js at all).
- **Split into a real package/workspace now** — rejected for now; deferred until the
  contract has been proven against a second real adapter (uchimata), so the split isn't
  designed around an unproven boundary. Tracked as a known follow-up, not abandoned.

## Consequences

- Sequencing: define the contract → remove Threlte and port to a vanilla-Three.js adapter
  (in-repo, no new external dependency, proves the boundary) → extract core behind a hard
  internal module boundary (still one package) → only then build the uchimata adapter,
  which is also when uchimata gains the missing incremental-transform-update and
  pick-reporting APIs it doesn't have today.
- Core's pure logic (projection, bounding-circle/layout math, coordinate transforms) gets
  unit tests as it's extracted; physics/interaction glue code does not.
- The documented position/feedback-loop bug (see `CLAUDE.md`, "Known issues") is not being
  patched separately — a canonical per-Structure position is now required by the
  contract itself, so we get the architecture right first and check afterward whether the
  bug still reproduces.
