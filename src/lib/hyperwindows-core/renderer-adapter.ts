import type { HW3DView, HWGeometry } from "./types";
import type { CameraParams } from "./camera";

export type StructureId = number; //~ == HyperWindow.id
export type BinIndex = number; //~ index into HWGeometry.spheres/tubes
export type MeshKind = "spheres" | "tubes";

//~ A Structure is the renderer-facing unit of one HyperWindow's geometry: what an
//~ adapter adds/removes/repositions. It carries only what a renderer needs to draw,
//~ not layout or selection-widget state (see CONTEXT.md).
export type StructureGeometry = HWGeometry;
export type StructureTransform = HW3DView;

export type PointerModifiers = {
    shiftKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
};

//~ Reported by the adapter to core. Carries only observed facts, no interaction policy
//~ (e.g. what shift+click means is core's decision, not the adapter's).
export type BinPickEvent = {
    structureId: StructureId;
    meshKind: MeshKind;
    binIndex: BinIndex; //~ compare with `!== undefined`, never truthiness (bin 0 is valid)
    screenPosition: { x: number; y: number };
    modifiers: PointerModifiers;
};

/**
 * The contract a rendering backend implements to be usable by HyperWindows-core.
 * No live camera object and no picking/raycast logic crosses this boundary in the
 * core -> adapter direction; the adapter owns its scene, camera instance, and
 * raycasting internally, and reports back only through the listener/callback methods.
 */
export interface RendererAdapter {
    //~ lifecycle / scene
    getCanvasElement(): HTMLCanvasElement;
    configureCamera(params: CameraParams): void;
    resize(width: number, height: number): void; //~ canvas pixel size; aspect still comes via configureCamera
    addStructure(id: StructureId, geometry: StructureGeometry): void;
    removeStructure(id: StructureId): void;
    setStructureTransform(id: StructureId, transform: StructureTransform): void; //~ cheap, no scene rebuild
    render(): void;

    //~ picking - adapter raycasts internally, reports facts only
    setBinHoverListener(listener: (event: BinPickEvent | undefined) => void): void;
    setBinPointerDownListener(listener: (event: BinPickEvent) => void): void;
    updatePointerPosition(x: number, y: number): void; //~ app calls on every pointermove; adapter may fire the hover listener
    notifyPointerDown(modifiers: PointerModifiers): void;

    //~ appearance - split by update frequency
    setInstanceColors(structureId: StructureId, meshKind: MeshKind, colors: string[]): void; //~ full push, rare (selection changes)
    setHoveredInstance(structureId: StructureId, meshKind: MeshKind, binIndex: BinIndex | undefined): void; //~ every hover change
}
