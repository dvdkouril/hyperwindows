import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { isHoveredBin, isWithinSphere, mergeSequentialNumbers } from './selection-state';

test('isHoveredBin is true only when both hwId and binId match', () => {
    expect(isHoveredBin(undefined, 3, 0)).toBe(false);
    expect(isHoveredBin({ hwId: 0, binId: 3 }, 3, 0)).toBe(true);
    expect(isHoveredBin({ hwId: 0, binId: 3 }, 4, 0)).toBe(false);
    expect(isHoveredBin({ hwId: 1, binId: 3 }, 3, 0)).toBe(false);
});

test('mergeSequentialNumbers groups consecutive runs', () => {
    expect(mergeSequentialNumbers([])).toEqual([]);
    expect(mergeSequentialNumbers([1, 2, 3, 5, 7, 8])).toEqual([[1, 2, 3], [5], [7, 8]]);
    expect(mergeSequentialNumbers([4])).toEqual([[4]]);
});

test('isWithinSphere is true iff distance is strictly less than radius', () => {
    const origin = new Vector3(0, 0, 0);
    expect(isWithinSphere(origin, 5, new Vector3(3, 0, 0))).toBe(true);
    expect(isWithinSphere(origin, 5, new Vector3(5, 0, 0))).toBe(false);
    expect(isWithinSphere(origin, 5, new Vector3(6, 0, 0))).toBe(false);
});
