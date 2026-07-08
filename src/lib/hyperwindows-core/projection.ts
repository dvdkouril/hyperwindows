import { PerspectiveCamera, Vector2, Vector3 } from "three";
import type { CameraParams } from "./camera";
import type { HyperWindow } from "./types";

//~ A private, memoized "throwaway camera": core never receives or holds a renderer's
//~ live camera instance (see docs/adr/0001-decouple-hyperwindows-from-renderer.md) - it
//~ builds its own from the same shared CameraParams struct purely to reuse three.js's
//~ project()/unproject() math, rebuilding only when the params actually change.
let cachedCamera: PerspectiveCamera | undefined;
let cachedParams: CameraParams | undefined;

const paramsEqual = (a: CameraParams, b: CameraParams): boolean => {
    return (
        a.fov === b.fov &&
        a.near === b.near &&
        a.far === b.far &&
        a.aspect === b.aspect &&
        a.position.x === b.position.x &&
        a.position.y === b.position.y &&
        a.position.z === b.position.z
    );
};

const getMathCamera = (params: CameraParams): PerspectiveCamera => {
    if (cachedCamera && cachedParams && paramsEqual(cachedParams, params)) {
        return cachedCamera;
    }

    const camera = new PerspectiveCamera(params.fov, params.aspect, params.near, params.far);
    camera.position.set(params.position.x, params.position.y, params.position.z);
    //~ this camera is never added to a scene, so nothing else ever calls
    //~ updateMatrixWorld() on it (a live renderer does this for its own camera on every
    //~ render() call) - without this, matrixWorld stays at the identity and every
    //~ project()/unproject() call below silently uses the wrong camera transform.
    camera.updateMatrixWorld();

    cachedCamera = camera;
    cachedParams = params;
    return camera;
};

export const unprojectToWorldSpace = (screenPosition: Vector2, params: CameraParams): Vector3 => {
    const camera = getMathCamera(params);
    const vec = new Vector3();
    const pos = new Vector3();

    vec.set(screenPosition.x * 2 - 1, -screenPosition.y * 2 + 1, 0.5);
    vec.unproject(camera);
    vec.sub(camera.position).normalize();
    const distance = -camera.position.z / vec.z;
    pos.copy(camera.position).add(vec.multiplyScalar(distance));

    return pos;
};

export const projectPoint = (positionWorldSpace: Vector3, params: CameraParams): Vector2 => {
    const camera = getMathCamera(params);
    const projectedP = positionWorldSpace.clone().project(camera);
    projectedP.divideScalar(2);
    projectedP.addScalar(0.5);

    //~ flip the y
    projectedP.y = 1.0 - projectedP.y;

    return new Vector2(projectedP.x, projectedP.y);
};

export const projectModel = (hyperwindow: HyperWindow, params: CameraParams): Vector2[] => {
    const camera = getMathCamera(params);
    const newPoints: Vector2[] = [];

    const points: Vector3[] = hyperwindow.model.spheres.map(
        (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z),
    );
    for (const p of points) {
        const cp = new Vector3(p.x, p.y, p.z);

        const position = hyperwindow.threeDView.position;
        const scale = hyperwindow.threeDView.zoom;
        const rotationX = hyperwindow.threeDView.rotationX;
        const rotationY = hyperwindow.threeDView.rotationY;

        cp.applyAxisAngle(new Vector3(0, 1, 0), (rotationX * Math.PI) / 180);
        cp.applyAxisAngle(new Vector3(1, 0, 0), (rotationY * Math.PI) / 180);
        cp.multiplyScalar(scale);
        cp.add(position);

        const projectedP = cp.project(camera);
        projectedP.divideScalar(2);
        projectedP.addScalar(0.5);

        //~ flip the y
        projectedP.y = 1.0 - projectedP.y;

        //~ output is <0,1>
        newPoints.push(new Vector2(projectedP.x, projectedP.y));
    }

    return newPoints;
};

export const projectModelToScreenSpace = (
    hyperwindow: HyperWindow,
    params: CameraParams,
    canvasWidth: number,
    canvasHeight: number,
): Vector2[] => {
    const pointsIn2D = projectModel(hyperwindow, params);

    //~ transform from <0,1> to <0,width/height>
    return pointsIn2D.map((p: Vector2): Vector2 => new Vector2(p.x * canvasWidth, p.y * canvasHeight));
};

export const computeBoundingCircle = (points: Vector2[]): [Vector2, number] => {
    //~ 1. find two points that are far away
    const a = points[0];
    let b = points[1];

    const getDist = (p: Vector2, v: Vector2): number => p.distanceTo(v);

    for (const p of points) {
        const d = getDist(a, p);
        if (d > getDist(a, b)) {
            b = p;
        }
    }

    //~ 2. initial estimation
    const radiusVec = b.clone();
    radiusVec.sub(a);
    radiusVec.divideScalar(2);

    let bsCenter = a.clone();
    bsCenter.add(radiusVec);

    let bsRadius = radiusVec.length();

    //~ 3. adjust the estimation
    for (const p of points) {
        const v = p.clone().sub(bsCenter);
        const d = v.length();

        if (d > bsRadius) {
            //~ outside of the bounding sphere
            const difference = d - bsRadius;
            const newDiameter = 2 * bsRadius + difference;
            const newRadius = newDiameter / 2.0;
            v.normalize();
            const newCenter = bsCenter.clone().add(v.multiplyScalar(difference / 2.0));

            bsCenter = newCenter;
            bsRadius = newRadius;
        }
    }

    return [bsCenter, bsRadius];
};

export const uvToScreen = (coords: Vector2, width: number, height: number): Vector2 => {
    return new Vector2(coords.x * width, coords.y * height);
};

export const screenToUV = (coords: Vector2, width: number, height: number): Vector2 => {
    return new Vector2(coords.x / width, coords.y / height);
};
