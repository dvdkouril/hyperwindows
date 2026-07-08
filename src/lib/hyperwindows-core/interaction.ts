import { Vector2 } from "three";
import type { CameraParams } from "./camera";
import { computeBoundingCircle, projectModelToScreenSpace } from "./projection";
import { isWithinSphere, mergeSequentialNumbers } from "./selection-state";
import type { HyperWindow, SpatialSelection } from "./types";

const ORBITING_SPEED = 0.8;
const ZOOMING_SPEED = 0.001;
const SPATIAL_SELECTION_RADIUS_SCALE = 0.05;

export type HoverState = { structureId: number; binId: number } | undefined;

export type SpatialSelectionState =
    | {
          hwId: number;
          originBinId: number;
          radius: number;
          startMousePos: { x: number; y: number };
          selectionId: number;
          selection: SpatialSelection;
      }
    | undefined;

const computeRadius = (hw: HyperWindow, cameraParams: CameraParams, canvasWidth: number, canvasHeight: number): number => {
    const pointsIn2D = projectModelToScreenSpace(hw, cameraParams, canvasWidth, canvasHeight);
    const [, radius] = computeBoundingCircle(pointsIn2D);
    return radius;
};

/**
 * Owns pointer-driven interaction state (hover, in-progress spatial selection) and the
 * pure orbit/zoom/spatial-selection math - framework- and DOM-agnostic (see
 * docs/adr/0001-decouple-hyperwindows-from-renderer.md). The app-shell owns raw DOM
 * listening and the `dragging` gesture flag, and calls these methods with plain
 * numbers/ids plus the already-resolved HyperWindow object.
 */
export class InteractionController {
    private hoverState: HoverState = undefined;
    private spatialSelectionState: SpatialSelectionState = undefined;

    getHoverState(): HoverState {
        return this.hoverState;
    }

    setHoveredBin(structureId: number, binId: number): void {
        this.hoverState = { structureId, binId };
    }

    clearHoveredBin(): void {
        this.hoverState = undefined;
    }

    getSpatialSelectionState(): SpatialSelectionState {
        return this.spatialSelectionState;
    }

    startSpatialSelection(hw: HyperWindow, originBinId: number, screenPos: { x: number; y: number }): void {
        const selectionId = hw.threeDView.spatialSelections.length;
        this.spatialSelectionState = {
            hwId: hw.id,
            originBinId,
            radius: 0.1,
            startMousePos: screenPos,
            selectionId,
            selection: { bins: [], connectedBins: [] },
        };
        hw.threeDView.spatialSelections = [...hw.threeDView.spatialSelections, { bins: [], connectedBins: [] }];
    }

    /** Grows the in-progress spatial selection based on screen-pixel drag distance from
     * its start, against `hw` - the HyperWindow currently under the cursor (matches
     * prior behavior: the selection is always computed against whichever HyperWindow is
     * under the cursor *right now*, not necessarily the one it started on). */
    growSpatialSelection(hw: HyperWindow, x: number, y: number): void {
        const current = this.spatialSelectionState;
        if (!current) return;

        const startMousePos = new Vector2(current.startMousePos.x, current.startMousePos.y);
        const currentMousePos = new Vector2(x, y);
        const newRadius = SPATIAL_SELECTION_RADIUS_SCALE * currentMousePos.sub(startMousePos).length();

        const bins = hw.model.spheres;
        const originPosition = bins[current.originBinId];
        const binsSelectedNow: number[] = [];
        for (let i = 0; i < bins.length; i++) {
            if (isWithinSphere(originPosition, newRadius, bins[i])) {
                binsSelectedNow.push(i);
            }
        }

        const selection: SpatialSelection = { bins: binsSelectedNow, connectedBins: mergeSequentialNumbers(binsSelectedNow) };

        this.spatialSelectionState = { ...current, radius: newRadius, selection };
        hw.threeDView.spatialSelections[current.selectionId] = selection;
    }

    endSpatialSelection(): void {
        this.spatialSelectionState = undefined;
    }

    /** Rotates hw by the given screen-pixel deltas and returns the new bounding-circle
     * radius so the caller can keep the physics body in sync. */
    orbit(hw: HyperWindow, deltaX: number, deltaY: number, cameraParams: CameraParams, canvasWidth: number, canvasHeight: number): number {
        hw.threeDView.rotationX += ORBITING_SPEED * deltaX;
        hw.threeDView.rotationY += ORBITING_SPEED * deltaY;
        return computeRadius(hw, cameraParams, canvasWidth, canvasHeight);
    }

    /** Zooms hw by the given wheel delta and returns the new bounding-circle radius. */
    zoom(hw: HyperWindow, wheelDelta: number, cameraParams: CameraParams, canvasWidth: number, canvasHeight: number): number {
        hw.threeDView.zoom += ZOOMING_SPEED * wheelDelta;
        return computeRadius(hw, cameraParams, canvasWidth, canvasHeight);
    }
}
