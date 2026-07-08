import * as THREE from "three";
import type { CameraParams } from "../../hyperwindows-core/camera";
import type {
    BinIndex,
    BinPickEvent,
    MeshKind,
    PointerModifiers,
    RendererAdapter,
    StructureGeometry,
    StructureId,
    StructureTransform,
} from "../../hyperwindows-core/renderer-adapter";

const HOVER_COLOR = "red";
const DEG2RAD = Math.PI / 180;

type StructureEntry = {
    group: THREE.Group;
    meshes: { spheres: THREE.InstancedMesh; tubes: THREE.InstancedMesh };
    baseColors: { spheres: string[]; tubes: string[] };
    hoveredIndex: { spheres: BinIndex | undefined; tubes: BinIndex | undefined };
};

/**
 * The one and only RendererAdapter implementation for now: owns a real
 * THREE.WebGLRenderer/Scene/PerspectiveCamera and renders HyperWindows-core's
 * Structures as instanced meshes, with its own manual raycast-based picking.
 * See docs/adr/0001-decouple-hyperwindows-from-renderer.md.
 */
export class VanillaThreeAdapter implements RendererAdapter {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene: THREE.Scene;
    private readonly camera: THREE.PerspectiveCamera;
    private readonly structures = new Map<StructureId, StructureEntry>();
    private readonly raycaster = new THREE.Raycaster();
    private readonly dummy = new THREE.Object3D();
    private readonly scratchColor = new THREE.Color();

    private hoverListener: ((event: BinPickEvent | undefined) => void) | undefined;
    private pointerDownListener: ((event: BinPickEvent) => void) | undefined;

    private lastPointerScreen = { x: 0, y: 0 };
    private lastPointerNDC = new THREE.Vector2();
    private currentHoverKey: string | undefined;

    constructor() {
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera();

        const lightA = new THREE.DirectionalLight(0xffffff, 1);
        lightA.position.set(3, 10, 10);
        lightA.castShadow = true;
        const lightB = new THREE.DirectionalLight(0xffffff, 0.2);
        lightB.position.set(-3, 10, -10);
        const lightC = new THREE.AmbientLight(0xffffff, 0.2);
        this.scene.add(lightA, lightB, lightC);
    }

    //~ ---- lifecycle / scene -------------------------------------------------

    getCanvasElement(): HTMLCanvasElement {
        return this.renderer.domElement;
    }

    configureCamera(params: CameraParams): void {
        this.camera.position.set(params.position.x, params.position.y, params.position.z);
        this.camera.fov = params.fov;
        this.camera.near = params.near;
        this.camera.far = params.far;
        this.camera.aspect = params.aspect;
        this.camera.updateProjectionMatrix();
    }

    resize(width: number, height: number): void {
        this.renderer.setSize(width, height);
    }

    addStructure(id: StructureId, geometry: StructureGeometry): void {
        this.removeStructure(id); //~ guard against double-add

        const group = new THREE.Group();

        const tubesMesh = this.buildTubesMesh(geometry);
        const spheresMesh = this.buildSpheresMesh(geometry);
        tubesMesh.userData.structureId = id;
        tubesMesh.userData.meshKind = "tubes" satisfies MeshKind;
        spheresMesh.userData.structureId = id;
        spheresMesh.userData.meshKind = "spheres" satisfies MeshKind;

        group.add(tubesMesh, spheresMesh);
        this.scene.add(group);

        this.structures.set(id, {
            group,
            meshes: { spheres: spheresMesh, tubes: tubesMesh },
            baseColors: {
                spheres: new Array(geometry.spheres.length).fill("#ffffff"),
                tubes: new Array(geometry.tubes.length).fill("#ffffff"),
            },
            hoveredIndex: { spheres: undefined, tubes: undefined },
        });
    }

    removeStructure(id: StructureId): void {
        const entry = this.structures.get(id);
        if (!entry) return;

        this.scene.remove(entry.group);
        for (const mesh of [entry.meshes.spheres, entry.meshes.tubes]) {
            mesh.geometry.dispose();
            (mesh.material as THREE.Material).dispose();
        }
        this.structures.delete(id);
    }

    setStructureTransform(id: StructureId, transform: StructureTransform): void {
        const entry = this.structures.get(id);
        if (!entry) return;

        entry.group.position.set(transform.position.x, transform.position.y, transform.position.z);
        //~ preserving the existing (x<-rotationY, y<-rotationX) axis mapping verbatim
        entry.group.rotation.set(transform.rotationY * DEG2RAD, transform.rotationX * DEG2RAD, 0);
        entry.group.scale.setScalar(transform.zoom);
    }

    render(): void {
        this.renderer.render(this.scene, this.camera);
    }

    //~ ---- picking - raycasts internally, reports facts only ------------------

    setBinHoverListener(listener: (event: BinPickEvent | undefined) => void): void {
        this.hoverListener = listener;
    }

    setBinPointerDownListener(listener: (event: BinPickEvent) => void): void {
        this.pointerDownListener = listener;
    }

    updatePointerPosition(x: number, y: number): void {
        this.lastPointerScreen = { x, y };
        this.lastPointerNDC = this.toNDC(x, y);

        const hit = this.pickAt(this.lastPointerNDC);
        const hoverKey = hit ? `${hit.structureId}:${hit.binIndex}` : undefined;
        if (hoverKey === this.currentHoverKey) return;

        this.currentHoverKey = hoverKey;
        this.hoverListener?.(
            hit
                ? {
                    ...hit,
                    screenPosition: { x, y },
                    modifiers: { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false },
                }
                : undefined,
        );
    }

    notifyPointerDown(modifiers: PointerModifiers): void {
        const hit = this.pickAt(this.lastPointerNDC);
        if (!hit) return;

        this.pointerDownListener?.({ ...hit, screenPosition: this.lastPointerScreen, modifiers });
    }

    //~ ---- appearance - split by update frequency ------------------------------

    setInstanceColors(structureId: StructureId, meshKind: MeshKind, colors: string[]): void {
        const entry = this.structures.get(structureId);
        if (!entry) return;

        entry.baseColors[meshKind] = colors;
        this.applyColors(entry, meshKind);
    }

    setHoveredInstance(structureId: StructureId, meshKind: MeshKind, binIndex: BinIndex | undefined): void {
        const entry = this.structures.get(structureId);
        if (!entry) return;

        entry.hoveredIndex[meshKind] = binIndex;
        this.applyColors(entry, meshKind);
    }

    //~ ---- internals -----------------------------------------------------------

    private buildTubesMesh(geometry: StructureGeometry): THREE.InstancedMesh {
        const geom = new THREE.CylinderGeometry(geometry.tubeBaseSize, geometry.tubeBaseSize, 1.0, 3, 1);
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
        const mesh = new THREE.InstancedMesh(geom, mat, geometry.tubes.length);

        geometry.tubes.forEach((tube, i) => {
            this.dummy.position.copy(tube.position);
            this.dummy.quaternion.setFromEuler(tube.rotation);
            this.dummy.scale.set(1, tube.scale, 1);
            this.dummy.updateMatrix();
            mesh.setMatrixAt(i, this.dummy.matrix);
            mesh.setColorAt(i, this.scratchColor.set("#ffffff"));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

        return mesh;
    }

    private buildSpheresMesh(geometry: StructureGeometry): THREE.InstancedMesh {
        const geom = new THREE.SphereGeometry(geometry.sphereRadius);
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
        const mesh = new THREE.InstancedMesh(geom, mat, geometry.spheres.length);

        geometry.spheres.forEach((sphere, i) => {
            this.dummy.position.copy(sphere);
            this.dummy.quaternion.identity();
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            mesh.setMatrixAt(i, this.dummy.matrix);
            mesh.setColorAt(i, this.scratchColor.set("#ffffff"));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

        return mesh;
    }

    private applyColors(entry: StructureEntry, meshKind: MeshKind): void {
        const mesh = entry.meshes[meshKind];
        const base = entry.baseColors[meshKind];
        const hovered = entry.hoveredIndex[meshKind];

        for (let i = 0; i < mesh.count; i++) {
            const colorStr = i === hovered ? HOVER_COLOR : base[i] ?? "#ffffff";
            mesh.setColorAt(i, this.scratchColor.set(colorStr));
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    /** Picking only ever targets the spheres mesh, matching prior behavior where only
     *  sphere `<Instance>`s carried pointer handlers - tubes are never independently
     *  pickable. */
    private pickAt(ndc: THREE.Vector2): { structureId: StructureId; meshKind: MeshKind; binIndex: BinIndex } | undefined {
        this.raycaster.setFromCamera(ndc, this.camera);

        const targets = Array.from(this.structures.values()).map((entry) => entry.meshes.spheres);
        const hits = this.raycaster.intersectObjects(targets);
        if (hits.length === 0) return undefined;

        const hit = hits[0];
        const mesh = hit.object as THREE.InstancedMesh;
        const structureId = mesh.userData.structureId as StructureId;
        const binIndex = hit.instanceId;
        if (binIndex === undefined) return undefined;

        return { structureId, meshKind: "spheres", binIndex };
    }

    private toNDC(x: number, y: number): THREE.Vector2 {
        const canvas = this.renderer.domElement;
        return new THREE.Vector2((x / canvas.clientWidth) * 2 - 1, -(y / canvas.clientHeight) * 2 + 1);
    }
}
