<script lang="ts">
    import { createEventDispatcher, onMount } from "svelte";
    import { Vector2 } from "three";
    import Matter from "matter-js";
    //~ my own types and components
    import { VanillaThreeAdapter } from "../../renderer-adapters/vanilla-three/VanillaThreeAdapter";
    import { HyperWindowsEngine } from "../../hyperwindows-core/engine";
    import type { BinPickEvent } from "../../hyperwindows-core/renderer-adapter";
    import SelectionsLayer from "./SelectionsLayer.svelte";
    import type { HWSelectionWidget, HyperWindow, HyperWindowsLayout, WidgetStyle } from "$lib/hyperwindows-core/types";
    import { canvasSize, hoveredBin, hoveredHyperWindowId, spatialSelection } from "$lib/stores";

    const dispatch = createEventDispatcher();

    //~ The single framework-agnostic object this component talks to for everything
    //~ layout/interaction-related (see hyperwindows-core/engine.ts). Safe to construct
    //~ eagerly: it touches no DOM.
    const engine = new HyperWindowsEngine();

    //~ Renderer adapter - the one and only RendererAdapter implementation for now.
    //~ Constructed lazily in onMount, not here: it builds a THREE.WebGLRenderer, which
    //~ touches `document` - SvelteKit renders this component's script on the server
    //~ (SSR/prerender) too, where no DOM exists. Core and the adapter never reference
    //~ each other directly - this component composes them (see
    //~ docs/adr/0001-decouple-hyperwindows-from-renderer.md).
    let adapter: VanillaThreeAdapter;
    let canvasContainer: HTMLDivElement;
    let matterRender: Matter.Render | undefined = undefined;

    //~ Main data structures: HyperWindows, widgets, and their positioning on the canvas
    export let hyperWindows: HyperWindow[];
    export let hwWidgets: HWSelectionWidget[];
    export let rootModelSizes: number[];
    let hwLayout: HyperWindowsLayout = {
        num: 0,
        centers: [],
        radii: [],
    };

    //~ Reactivity: register any newly added HyperWindow's geometry with the adapter
    let addedStructureIds = new Set<number>();
    $: syncStructures(hyperWindows);

    const syncStructures = (hws: HyperWindow[]) => {
        if (!adapter) return; //~ not mounted yet (also runs during SSR, where there's no adapter at all)

        for (const hw of hws) {
            if (!addedStructureIds.has(hw.id)) {
                adapter.addStructure(hw.id, hw.model);
                addedStructureIds.add(hw.id);
            }
        }
    };

    export let widgetDesign: WidgetStyle;
    export let showingAllWidgets: boolean;

    let canvasWidth = 800;
    let canvasHeight = 600;
    $: sizeChanged($canvasSize);

    //~ Interaction (DOM-gesture state only - hover/spatial-selection state lives in the
    //~ engine)
    let lastMousePos = { x: 0, y: 0 };
    let dragging = false;

    export let showMatterDebug: boolean = false;
    export let matterjsDebugCanvas: HTMLCanvasElement | undefined = undefined;
    $: initMatterDebugView(matterjsDebugCanvas);

    /*
     * Solving the initialization problem: I can't set up anything until I have some stuff
     */
    let layoutInitialized = false;
    $: initializePhysicsSim(hyperWindows, canvasWidth, canvasHeight);

    const initializePhysicsSim = (hws: HyperWindow[], width: number, height: number) => {
        if (layoutInitialized) return;
        if ((hws == undefined) || (hws.length == 0)) return;
        if ((width == 0) || (height == 0)) return;

        hwLayout = engine.initializeLayout(hyperWindows, canvasWidth, canvasHeight);
        layoutInitialized = true;
    };

    const sizeChanged = (size: { width: number, height: number }) => {
        canvasWidth = size.width;
        canvasHeight = size.height;

        if (adapter && canvasWidth > 0 && canvasHeight > 0) {
            engine.resize(canvasWidth, canvasHeight);
            adapter.resize(canvasWidth, canvasHeight);
            adapter.configureCamera(engine.getCameraParams());
        }
    };

    $: toggleMatterDebugView(showMatterDebug);
    const toggleMatterDebugView = (show: boolean) => {
        if ((matterjsDebugCanvas == undefined) || (matterRender == undefined)) {
            return;
        }

        if (show == true) {
            Matter.Render.run(matterRender);
        } else {
            Matter.Render.stop(matterRender);

            const context = matterjsDebugCanvas.getContext("2d");
            if (context == null) {
                return;
            }
            context.clearRect(0, 0, canvasWidth, canvasHeight);
            matterjsDebugCanvas.style.background = "none";
        }
    };

    const initMatterDebugView = (debugCanvas: HTMLCanvasElement | undefined) => {
        if (debugCanvas == undefined) {
            return;
        }

        matterRender = Matter.Render.create({
            canvas: debugCanvas,
            engine: engine.getEngineForDebug(),
            options: { width: canvasWidth, height: canvasHeight },
        });
    };

    export const addNewHyperWindowToLayout = (newHW: HyperWindow, sourceHW: HyperWindow) => {
        hwLayout = engine.addHyperWindow(newHW, sourceHW, canvasWidth, canvasHeight);
    };

    const update = () => {
        hwLayout = engine.getLayout();

        layoutChanged(hwLayout);
        pushColorsForAll();
        mirrorHoverState();
        adapter.render();

        requestAnimationFrame(update);
    };

    //~ $hoveredBin is a one-way mirror of engine's hover state, refreshed here each
    //~ frame - both write paths (the adapter's pick callback below, and
    //~ SelectionWidget.svelte's SVG-arc hover) call only engine.setHoveredBin/
    //~ clearHoveredBin, never the store directly, so there's a single writer to the
    //~ store and no race between a 3D-driven hover-clear and a widget-driven hover-set.
    const mirrorHoverState = () => {
        const hover = engine.getHoverState();
        $hoveredBin = hover ? { hwId: hover.structureId, binId: hover.binId } : undefined;
    };

    const layoutChanged = (layout: HyperWindowsLayout) => {
        if (layout == undefined) return;
        if (layout.num != hyperWindows.length) return; //~ a new HW was added, layout not yet caught up

        for (const [i, hw] of hyperWindows.entries()) {
            const hwPosition = new Vector2(layout.centers[i].x, layout.centers[i].y);
            hw.threeDView.position = engine.resolveWorldPosition(hwPosition, canvasWidth, canvasHeight);
            adapter.setStructureTransform(hw.id, hw.threeDView);
        }
    };

    /**
     * Base (non-hover) color for a bin: linear selection, else spatial selection, else
     * white. Hover highlighting is applied separately by the adapter via
     * setHoveredInstance, not baked into this array.
     */
    const binBaseColor = (hw: HyperWindow, binId: number): string => {
        for (const sel of hw.widget.selections) {
            if (binId <= sel.end && binId >= sel.start) return sel.color;
        }
        for (const sel of hw.threeDView.spatialSelections) {
            if (sel && sel.bins.includes(binId)) return "yellow";
        }
        return "#ffffff";
    };

    //~ Phase 1 simplification, still applicable here: recompute+push colors for every
    //~ HyperWindow every frame, rather than tracing every mutation site (selections are
    //~ mutated in several places without reliable Svelte reactivity).
    const pushColorsForAll = () => {
        for (const hw of hyperWindows) {
            const sphereColors = hw.model.spheres.map((_, i) => binBaseColor(hw, i));
            adapter.setInstanceColors(hw.id, "spheres", sphereColors);
            adapter.setInstanceColors(hw.id, "tubes", sphereColors.slice(0, hw.model.tubes.length));
        }
    };

    export const reset = () => {
        engine.reset();
        hwLayout = { num: 0, centers: [], radii: [] };
        layoutInitialized = false;

        for (const id of addedStructureIds) {
            adapter.removeStructure(id);
        }
        addedStructureIds = new Set<number>();
    };

    //~ ---- picking wiring: the adapter reports facts, this component decides policy ----
    //~ (registered onto the adapter inside onMount, once it's actually been constructed)

    const handleBinHover = (event: BinPickEvent | undefined) => {
        const previous = engine.getHoverState();
        if (previous) {
            adapter.setHoveredInstance(previous.structureId, "spheres", undefined);
            adapter.setHoveredInstance(previous.structureId, "tubes", undefined);
        }

        if (event) {
            adapter.setHoveredInstance(event.structureId, "spheres", event.binIndex);
            adapter.setHoveredInstance(event.structureId, "tubes", event.binIndex);
            engine.setHoveredBin(event.structureId, event.binIndex);
        } else {
            engine.clearHoveredBin();
        }
    };

    const handleBinPointerDown = (event: BinPickEvent) => {
        if (!event.modifiers.shiftKey) return;

        const hprWindow = hyperWindows[event.structureId];
        if (!hprWindow) return;

        engine.startSpatialSelection(hprWindow, event.binIndex, event.screenPosition);
        $spatialSelection = engine.getSpatialSelectionState();
    };

    //~ ---- raw DOM pointer/wheel handling -----------------------------------------

    const onMouseDown = (e: MouseEvent) => {
        if (!(e.target instanceof Element)) return;

        dragging = true;

        const rect = e.target.getBoundingClientRect();
        lastMousePos = { x: e.clientX - rect.left, y: e.clientY - rect.top };

        adapter.notifyPointerDown({ shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey });
    };

    const onTouchStart = (e: TouchEvent) => {
        switch (e.touches.length) {
            case 1:
                if (e.target == undefined || !(e.target instanceof Element)) break;
                dragging = true;
                {
                    const rect = e.target.getBoundingClientRect();
                    lastMousePos = { x: e.touches[0].clientX - rect.left, y: e.touches[0].clientY - rect.top };
                }
                break;
            default:
                break;
        }
    };

    const onMouseUp = (_: MouseEvent) => {
        dragging = false;

        const spatialSelectionState = engine.getSpatialSelectionState();
        if (!spatialSelectionState) return;

        dispatch("spatialSelectionFinished", {
            selection: spatialSelectionState.selection,
            sourceHWId: spatialSelectionState.hwId,
        });

        //~ started on a certain object, but ends here since the cursor is now away from it
        engine.endSpatialSelection();
        $spatialSelection = undefined;
    };

    const onTouchEnd = (_: TouchEvent) => {
        dragging = false;
    };

    const onMouseMove = (e: MouseEvent) => {
        if (e.target == null || !(e.target instanceof Element)) return;

        const rect = e.target.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        const deltaX = x - lastMousePos.x;
        const deltaY = y - lastMousePos.y;
        lastMousePos = { x, y };

        adapter.updatePointerPosition(x, y);

        const hprWindow = engine.getHyperWindowAt(x, y, hyperWindows);
        $hoveredHyperWindowId = hprWindow ? hprWindow.id : undefined;

        if (engine.getSpatialSelectionState()) {
            if (hprWindow) processSpatialSelection(x, y, hprWindow);
            return; //~ skip the orbiting
        }

        if (dragging) {
            if (hprWindow) processOrbiting(deltaX, deltaY, hprWindow);
        }
    };

    const onTouchMove = (event: TouchEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const firstTouch = event.touches[0];
        const elUnderTouch = document.elementFromPoint(firstTouch.clientX, firstTouch.clientY);

        if (elUnderTouch == null || event.target == null || !(event.target instanceof Element)) return;

        const rect = event.target.getBoundingClientRect();
        const x = firstTouch.clientX - rect.left;
        const y = firstTouch.clientY - rect.top;

        const deltaX = x - lastMousePos.x;
        const deltaY = y - lastMousePos.y;
        lastMousePos = { x, y };

        adapter.updatePointerPosition(x, y);

        if (dragging) {
            const hprWindow = engine.getHyperWindowAt(x, y, hyperWindows);
            if (hprWindow) processOrbiting(deltaX, deltaY, hprWindow);
        }
    };

    const processOrbiting = (deltaX: number, deltaY: number, hprWindow: HyperWindow) => {
        engine.orbit(hprWindow, deltaX, deltaY, canvasWidth, canvasHeight, hwLayout.radii[hprWindow.id]);
    };

    const processSpatialSelection = (x: number, y: number, hprWindow: HyperWindow) => {
        engine.growSpatialSelection(hprWindow, x, y);
        $spatialSelection = engine.getSpatialSelectionState();
    };

    const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();

        if (!(e.target instanceof Element)) return;

        const rect = e.target.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        processZooming(x, y, e.deltaY);
    };

    const processZooming = (x: number, y: number, delta: number) => {
        const hprWindow = engine.getHyperWindowAt(x, y, hyperWindows);
        if (hprWindow == undefined) return;

        engine.zoom(hprWindow, delta, canvasWidth, canvasHeight, hwLayout.radii[hprWindow.id]);
    };

    onMount(() => {
        adapter = new VanillaThreeAdapter();
        adapter.setBinHoverListener(handleBinHover);
        adapter.setBinPointerDownListener(handleBinPointerDown);

        //~ catch up on anything the pre-mount reactive statements skipped while `adapter`
        //~ was still undefined
        syncStructures(hyperWindows);
        sizeChanged($canvasSize);

        canvasContainer.appendChild(adapter.getCanvasElement());

        const canvas = adapter.getCanvasElement();
        canvas.addEventListener("mousemove", onMouseMove);
        canvas.addEventListener("mousedown", onMouseDown);
        canvas.addEventListener("mouseup", onMouseUp);
        canvas.addEventListener("wheel", onWheel);
        canvas.addEventListener("touchstart", onTouchStart);
        canvas.addEventListener("touchend", onTouchEnd);
        canvas.addEventListener("touchmove", onTouchMove);

        //~ replaces Threlte's automatic canvas-resize detection
        const resizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const { width, height } = entry.contentRect;
                $canvasSize = { width, height };
            }
        });
        resizeObserver.observe(canvasContainer);

        engine.start();

        requestAnimationFrame(update);

        return () => resizeObserver.disconnect();
    });
</script>

<!--
@component
The purpose of LayoutOptimizer is to manage all the Matter.js logic behind placing HyperWindows around the canvas.
-->
<!-- Canvas containing 3D models, rendered by the VanillaThreeAdapter -->
<div id="canvas-wrapper" bind:this={canvasContainer}></div>

<!-- SVG-based layer with selection widgets for each 3D (sub)model -->
<SelectionsLayer
    width={canvasWidth}
    height={canvasHeight}
    widgets={hwWidgets}
    {hyperWindows}
    layout={hwLayout}
    on:selectionFinished
    {widgetDesign}
    {rootModelSizes}
    {showingAllWidgets}
    {engine}
/>

<style>
    #canvas-wrapper {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
    }
</style>
