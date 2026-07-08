import { expect, test } from 'vitest';
import { Vector2, Vector3 } from 'three';
import { computeBoundingCircle, projectPoint, screenToUV, unprojectToWorldSpace, uvToScreen } from './projection';
import { DEFAULT_CAMERA_PARAMS, type CameraParams } from './camera';

const cameraParams: CameraParams = { ...DEFAULT_CAMERA_PARAMS, aspect: 1 };

test('(1,1) -> (width,height)', () => {
    expect(uvToScreen(new Vector2(1, 1), 100, 100)).toStrictEqual(new Vector2(100, 100));
});

test('(width,height) -> (1,1)', () => {
    expect(screenToUV(new Vector2(100, 100), 100, 100)).toStrictEqual(new Vector2(1, 1));
});

test('projectPoint/unprojectToWorldSpace round-trip for a point on the z=0 plane', () => {
    const worldPoint = new Vector3(0, 0, 0);
    const screenUV = projectPoint(worldPoint, cameraParams);
    const roundTripped = unprojectToWorldSpace(screenUV, cameraParams);

    expect(roundTripped.x).toBeCloseTo(worldPoint.x, 5);
    expect(roundTripped.y).toBeCloseTo(worldPoint.y, 5);
    expect(roundTripped.z).toBeCloseTo(worldPoint.z, 5);
});

test('computeBoundingCircle on a square is its circumscribed circle', () => {
    const square = [new Vector2(0, 0), new Vector2(10, 0), new Vector2(10, 10), new Vector2(0, 10)];
    const [center, radius] = computeBoundingCircle(square);

    expect(center.x).toBeCloseTo(5, 5);
    expect(center.y).toBeCloseTo(5, 5);
    expect(radius).toBeCloseTo(5 * Math.SQRT2, 5);
});
