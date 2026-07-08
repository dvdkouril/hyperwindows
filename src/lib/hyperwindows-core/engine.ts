import type { Vector2, Vector3 } from "three";
import type Matter from "matter-js";
import { DEFAULT_CAMERA_PARAMS, type CameraParams } from "./camera";
import { LayoutEngine } from "./layout-engine";
import { InteractionController, type HoverState, type SpatialSelectionState } from "./interaction";
import { computeBoundingCircle, projectModelToScreenSpace, screenToUV, unprojectToWorldSpace } from "./projection";
import type { HyperWindow, HyperWindowsLayout } from "./types";

/**
 * The single framework-agnostic object the app-shell talks to: composes layout
 * (Matter.js physics via LayoutEngine), interaction (orbit/zoom/spatial-selection/hover
 * via InteractionController), and shared camera parameters. Owns no renderer/DOM state
 * - the app-shell wires this engine's output (structure transforms, colors, layout) into
 * a RendererAdapter itself; core and the adapter never reference each other directly.
 * See docs/adr/0001-decouple-hyperwindows-from-renderer.md.
 */
export class HyperWindowsEngine {
    private readonly layoutEngine = new LayoutEngine();
    private readonly interactionController = new InteractionController();
    private cameraParams: CameraParams = { ...DEFAULT_CAMERA_PARAMS, aspect: 1 };

    //~ ---- lifecycle -----------------------------------------------------------

    start(): void {
        this.layoutEngine.start();
    }

    resize(width: number, height: number): void {
        this.cameraParams = { ...DEFAULT_CAMERA_PARAMS, aspect: width / height };
        this.layoutEngine.resize(width, height);
    }

    getCameraParams(): CameraParams {
        return this.cameraParams;
    }

    reset(): void {
        this.layoutEngine.reset();
    }

    /** Escape hatch for Matter.js debug rendering only. */
    getEngineForDebug(): Matter.Engine {
        return this.layoutEngine.getEngineForDebug();
    }

    //~ ---- layout ----------------------------------------------------------------

    /** Projects hw's points into screen space and fits a Ritter bounding circle - used
     * only as a radius estimate for physics body sizing. */
    computeBoundingSphere(hw: HyperWindow, canvasWidth: number, canvasHeight: number): [Vector2, number] {
        const pointsIn2D = projectModelToScreenSpace(hw, this.cameraParams, canvasWidth, canvasHeight);
        return computeBoundingCircle(pointsIn2D);
    }

    initializeLayout(hyperWindows: HyperWindow[], canvasWidth: number, canvasHeight: number): HyperWindowsLayout {
        const structures = hyperWindows.map((hw) => {
            const [, radius] = this.computeBoundingSphere(hw, canvasWidth, canvasHeight);
            return { id: hw.id, radius };
        });
        this.layoutEngine.initialize(structures);
        return this.layoutEngine.getLayout();
    }

    addHyperWindow(newHW: HyperWindow, sourceHW: HyperWindow, canvasWidth: number, canvasHeight: number): HyperWindowsLayout {
        const [, radius] = this.computeBoundingSphere(newHW, canvasWidth, canvasHeight);
        this.layoutEngine.addStructure(newHW.id, radius, sourceHW.id);
        return this.layoutEngine.getLayout();
    }

    getLayout(): HyperWindowsLayout {
        return this.layoutEngine.getLayout();
    }

    getHyperWindowAt(x: number, y: number, hyperWindows: HyperWindow[]): HyperWindow | undefined {
        const id = this.layoutEngine.getStructureAtScreenPosition(x, y);
        return id === undefined ? undefined : hyperWindows[id];
    }

    /** Resolves a layout screen-space position (pixels) into the world-space position a
     * structure's transform should use - the concrete fix for the "two notions of
     * center" bug described in CLAUDE.md's Known Issues: this is the *only* place a
     * HyperWindow's canonical position is ever computed. */
    resolveWorldPosition(screenPosition: Vector2, canvasWidth: number, canvasHeight: number): Vector3 {
        return unprojectToWorldSpace(screenToUV(screenPosition, canvasWidth, canvasHeight), this.cameraParams);
    }

    //~ ---- interaction -------------------------------------------------------------

    /** Orbits hw by the given screen-pixel deltas and rescales its physics body to
     * match its new bounding-circle radius (`currentRadius` is the layout's current
     * radius for hw, e.g. `hwLayout.radii[hw.id]`). */
    orbit(hw: HyperWindow, deltaX: number, deltaY: number, canvasWidth: number, canvasHeight: number, currentRadius: number): void {
        const radius = this.interactionController.orbit(hw, deltaX, deltaY, this.cameraParams, canvasWidth, canvasHeight);
        this.layoutEngine.rescaleStructure(hw.id, radius / currentRadius);
    }

    /** Zooms hw by the given wheel delta and rescales its physics body to match. */
    zoom(hw: HyperWindow, wheelDelta: number, canvasWidth: number, canvasHeight: number, currentRadius: number): void {
        const radius = this.interactionController.zoom(hw, wheelDelta, this.cameraParams, canvasWidth, canvasHeight);
        this.layoutEngine.rescaleStructure(hw.id, radius / currentRadius);
    }

    startSpatialSelection(hw: HyperWindow, originBinId: number, screenPos: { x: number; y: number }): void {
        this.interactionController.startSpatialSelection(hw, originBinId, screenPos);
    }

    growSpatialSelection(hw: HyperWindow, x: number, y: number): void {
        this.interactionController.growSpatialSelection(hw, x, y);
    }

    endSpatialSelection(): void {
        this.interactionController.endSpatialSelection();
    }

    getSpatialSelectionState(): SpatialSelectionState {
        return this.interactionController.getSpatialSelectionState();
    }

    setHoveredBin(structureId: number, binId: number): void {
        this.interactionController.setHoveredBin(structureId, binId);
    }

    clearHoveredBin(): void {
        this.interactionController.clearHoveredBin();
    }

    getHoverState(): HoverState {
        return this.interactionController.getHoverState();
    }
}
