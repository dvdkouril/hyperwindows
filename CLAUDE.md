# chromatin-n-out / HyperWindows

Prototype for visualizing and exploring spatial chromatin models via the "HyperWindows"
technique: linear selection widgets spawn zoomed 3D sub-views (child HyperWindows) laid
out on screen by a Matter.js physics simulation. See README.md for the project pitch.

See `CONTEXT.md` for project terminology/glossary, and `docs/adr/` for recorded
architecture decisions (e.g. why rendering is being decoupled from Threlte).

## Known issues

### Position/size feedback loop is architecturally broken

**Where:** `src/lib/components/HyperWindows/Scene.svelte` (`computeBoundingSphere`,
`layoutChanged`), `src/lib/components/HyperWindows/LayoutOptimizer.svelte`
(`initializeLayout`, `initializePhysicsBodies`, `update`), `src/lib/util.ts`
(`projectModel`, `computeBoundingCircle`, `unprojectToWorldSpace`, `recenter`).

**The loop:** each frame, a HyperWindow's `model.modelWorldPosition` is projected to 2D
(`projectModelToScreenSpace`), a bounding circle is fit to those projected points via
Ritter's algorithm (`computeBoundingCircle`), that circle seeds/drives a Matter.js physics
body, the physics engine resolves overlaps and produces a new resolved 2D position
(`LayoutOptimizer.svelte`'s `update()`), and that resolved position is unprojected back
into 3D and **overwrites** `model.modelWorldPosition` (`Scene.svelte: layoutChanged`) —
which feeds back into the projection next frame.

**The bug:** the value written back into `modelWorldPosition` is not "where the model's
pivot should be" — it's "wherever Ritter's bounding-circle heuristic happened to center
itself" on the current projected point set. These are two different notions of "center":

- The model's actual origin comes from `recenter()` (`util.ts`), which centers on the
  local-space **axis-aligned bounding-box midpoint**.
- The physics body's position comes from `computeBoundingCircle()`, whose center is
  picked from extremal *projected* points and has no fixed relationship to the model's
  origin or rotation pivot.

This is already flagged in the code itself:
```
// Scene.svelte, layoutChanged()
//~ TODO: this is actually again wrong: the center of the bounding sphere is not
//~ the center (origin) of the model...but for now it's fine
```

**Symptoms this causes:**
1. **Rotation-induced drift/jitter.** Orbiting a HyperWindow (`processOrbiting`) changes
   which projected points are extremal, so Ritter's chosen center wanders relative to the
   model even with zero real translation — and that wander gets written straight into
   `modelWorldPosition`, so pure rotation can look like sideways drift.
2. **Physics/rendering disagreement.** The physics solver resolves overlap between circles
   centered at Ritter points, but the model is rendered at `modelWorldPosition`, which lags
   /differs from that circle center — so visible separation between two HyperWindows may
   not match what physics just resolved.
3. **Radius/position update-cadence mismatch.** Physics body *position* is refreshed every
   frame (`update()`'s `requestAnimationFrame` loop), but *radius* is only refreshed on
   discrete triggers (init, new-HW spawn, orbit, zoom via `needToScaleBodyForHyperWindow`)
   — so size and position can be based on different, out-of-sync model states.

**Likely fix direction (not yet implemented):** decouple "position source of truth" from
"radius estimate" — always project/unproject through the model's actual origin
(`modelWorldPosition` itself, not the Ritter circle's center) for positioning, and use
`computeBoundingCircle`'s result *only* for the radius fed to the physics body. That
removes the self-referential center substitution that currently has no fixed point to
converge to.
