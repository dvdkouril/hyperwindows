import type { Vector3 } from "three";

export const isHoveredBin = (
    hoveredBin: { hwId: number; binId: number } | undefined,
    binId: number,
    hwId: number,
): boolean => {
    if (hoveredBin == undefined) return false;
    return hoveredBin.hwId === hwId && hoveredBin.binId === binId;
};

export const mergeSequentialNumbers = (arr: number[]): number[][] => {
    if (arr.length === 0) return [];

    const result: number[][] = [[arr[0]]];
    for (let i = 1; i < arr.length; i++) {
        if (arr[i] === arr[i - 1] + 1) {
            result[result.length - 1].push(arr[i]);
        } else {
            result.push([arr[i]]);
        }
    }
    return result;
};

/** True if `position` lies within `radius` of `origin` - the sphere-containment
 * predicate driving spatial-selection growth. */
export const isWithinSphere = (origin: Vector3, radius: number, position: Vector3): boolean => {
    return position.distanceTo(origin) < radius;
};
