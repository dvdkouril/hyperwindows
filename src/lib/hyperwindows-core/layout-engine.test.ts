import { expect, test } from 'vitest';
import { LayoutEngine } from './layout-engine';

test('initialize places every structure at the canvas center', () => {
    const engine = new LayoutEngine();
    engine.resize(1000, 800);
    engine.initialize([{ id: 0, radius: 10 }, { id: 1, radius: 20 }]);
    const layout = engine.getLayout();

    expect(layout.num).toBe(2);
    expect(layout.centers[0].x).toBeCloseTo(500, 5);
    expect(layout.centers[0].y).toBeCloseTo(400, 5);
    expect(layout.centers[1].x).toBeCloseTo(500, 5);
    expect(layout.centers[1].y).toBeCloseTo(400, 5);
    expect(layout.radii).toEqual([10, 20]);
});

test('addStructure places the new structure exactly sourceRadius+newRadius away, within canvas bounds', () => {
    const engine = new LayoutEngine();
    engine.resize(1000, 800);
    engine.initialize([{ id: 0, radius: 50 }]);
    engine.addStructure(1, 20, 0);

    const layout = engine.getLayout();
    expect(layout.num).toBe(2);

    const sourceCenter = layout.centers[0];
    const newCenter = layout.centers[1];
    expect(sourceCenter.distanceTo(newCenter)).toBeCloseTo(70, 5); // sourceRadius(50) + newRadius(20)

    // stays clamped within canvas bounds
    expect(newCenter.x).toBeGreaterThanOrEqual(20);
    expect(newCenter.x).toBeLessThanOrEqual(980);
    expect(newCenter.y).toBeGreaterThanOrEqual(20);
    expect(newCenter.y).toBeLessThanOrEqual(780);
});

test('getStructureAtScreenPosition finds the structure under a point, undefined elsewhere', () => {
    const engine = new LayoutEngine();
    engine.resize(1000, 800);
    engine.initialize([{ id: 0, radius: 50 }]);

    expect(engine.getStructureAtScreenPosition(500, 400)).toBe(0);
    expect(engine.getStructureAtScreenPosition(10, 10)).toBeUndefined();
});

test('reset clears the layout back to empty', () => {
    const engine = new LayoutEngine();
    engine.resize(1000, 800);
    engine.initialize([{ id: 0, radius: 50 }]);
    engine.reset();

    const layout = engine.getLayout();
    expect(layout.num).toBe(0);
    expect(layout.centers).toEqual([]);
    expect(layout.radii).toEqual([]);
});
