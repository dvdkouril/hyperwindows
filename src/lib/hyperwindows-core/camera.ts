export type CameraParams = {
    position: { x: number; y: number; z: number };
    fov: number;
    near: number;
    far: number;
    aspect: number; //~ canvasWidth / canvasHeight, recomputed by the app on resize
};

export const DEFAULT_CAMERA_PARAMS: Omit<CameraParams, "aspect"> = {
    position: { x: 0, y: 0, z: 50 },
    fov: 24,
    near: 0.1,
    far: 1000,
};
