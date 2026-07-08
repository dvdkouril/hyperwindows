# HyperWindows

Prototype for visualizing and exploring spatial chromatin (and eventually protein) models
via the HyperWindows technique: linear selection widgets spawn zoomed 3D sub-views (child
HyperWindows) laid out on screen by a physics simulation.

## Language

**HyperWindow**:
A node in the HyperWindows tree: an id, its renderable geometry (`model`), its local 3D
view state (`threeDView` — rotation/zoom/spatial selections), its selection widget state
(`widget`), and its child HyperWindows.
_Avoid_: window, view

**Structure**:
The renderer-facing representation of a single HyperWindow's geometry — the unit a
RendererAdapter adds, removes, and repositions in its scene. Carries only what a renderer
needs to draw (geometry + position/rotation), not layout or selection-widget state.
_Avoid_: model (already used for `HWGeometry`), window

**RendererAdapter**:
The contract a rendering backend implements to be usable by HyperWindows-core: add/remove
a Structure, cheaply set an existing Structure's position+rotation (no full scene
rebuild), report picks/raycasts back via callback, hand over a canvas element. Each
backend (vanilla-Three.js, uchimata, ...) supplies one implementation.
_Avoid_: renderer, backend

**HyperWindows-core**:
The framework- and DOM-agnostic library containing the HyperWindows technique itself:
layout, physics, selection state, and projection math. Talks to any renderer only through
a RendererAdapter. May use three.js/gl-matrix as pure math (vectors, matrices) but never
as a live renderer.
_Avoid_: engine, hyperwindows lib

**HyperWindowsLayout**:
The single source of truth for where HyperWindows (and their widgets) should be
positioned — centers and radii, produced by the physics simulation.

**Spatial selection**:
A selection of bins within a HyperWindow made by growing a sphere outward from an origin
bin, as opposed to a *linear selection* (contiguous bin range along the model's 1D
domain).
_Avoid_: selection (ambiguous with linear selection — always qualify as spatial or linear)
