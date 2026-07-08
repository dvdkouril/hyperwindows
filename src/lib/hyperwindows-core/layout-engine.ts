import Matter from "matter-js";
import { Vector2 } from "three";
import type { HyperWindowsLayout } from "./types";

type WallBodies = {
    top: Matter.Body | undefined;
    bottom: Matter.Body | undefined;
    left: Matter.Body | undefined;
    right: Matter.Body | undefined;
};

type PhysicsData = {
    body: Matter.Body;
    constraints: Matter.Constraint[];
};

const randomPositionAroundStructure = (sourcePosition: Vector2, sourceRadius: number, newRadius: number): Vector2 => {
    const rndAngle = Math.floor(Math.random() * 360);
    const unitVec = new Vector2(1, 0);
    unitVec.rotateAround(new Vector2(0, 0), (rndAngle * Math.PI) / 180.0);
    unitVec.normalize();
    unitVec.multiplyScalar(sourceRadius + newRadius);

    return sourcePosition.clone().add(unitVec);
};

const checkBoundsAndCorrect = (pos: Vector2, radius: number, width: number, height: number): Vector2 => {
    const clamped = pos.clone();
    clamped.clamp(new Vector2(radius, radius), new Vector2(width - radius, height - radius));
    return clamped;
};

/**
 * Matter.js-backed 2D layout for HyperWindows: places circular bodies (one per
 * structure id) and lets physics resolve overlaps. Operates purely on structure ids and
 * radii - no HyperWindow objects, no camera, no rendering. See
 * docs/adr/0001-decouple-hyperwindows-from-renderer.md.
 */
export class LayoutEngine {
    private engine = Matter.Engine.create();
    private runner: Matter.Runner | undefined;
    private wallBodies: WallBodies = { top: undefined, bottom: undefined, left: undefined, right: undefined };
    private physicsData: PhysicsData[] = [];
    private bodyToStructureId = new Map<number, number>();
    private layout: HyperWindowsLayout = { num: 0, centers: [], radii: [] };
    private width = 0;
    private height = 0;

    start(): void {
        this.engine.gravity.y = 0;
        this.engine.positionIterations = 10;
        this.runner = Matter.Runner.create();
        Matter.Runner.run(this.runner, this.engine);
    }

    stop(): void {
        if (this.runner) Matter.Runner.stop(this.runner);
    }

    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;

        const thickness = 50;
        const ground = Matter.Bodies.rectangle(width / 2, height, width, thickness, { isStatic: true });
        const leftWall = Matter.Bodies.rectangle(0, height / 2, thickness, height, { isStatic: true });
        const rightWall = Matter.Bodies.rectangle(width, height / 2, thickness, height, { isStatic: true });
        const topWall = Matter.Bodies.rectangle(width / 2, 0, width, thickness, { isStatic: true });

        if (this.wallBodies.top && this.wallBodies.bottom && this.wallBodies.left && this.wallBodies.right) {
            Matter.Composite.remove(this.engine.world, [
                this.wallBodies.top,
                this.wallBodies.bottom,
                this.wallBodies.left,
                this.wallBodies.right,
            ]);
        }

        this.wallBodies = { top: topWall, bottom: ground, left: leftWall, right: rightWall };
        Matter.Composite.add(this.engine.world, [ground, leftWall, rightWall, topWall]);
    }

    /** (Re)initializes the layout from scratch: every structure starts stacked at the
     * canvas center with its given radius, and the physics simulation spreads them
     * apart from there (matches prior behavior). */
    initialize(structures: { id: number; radius: number }[]): void {
        const center = new Vector2(0.5 * this.width, 0.5 * this.height);

        this.layout = { num: 0, centers: [], radii: [] };
        this.physicsData = [];
        this.bodyToStructureId.clear();

        const bodies: Matter.Body[] = [];
        for (const s of structures) {
            const newBody = Matter.Bodies.circle(center.x, center.y, s.radius, {
                restitution: 0,
                friction: 1,
                frictionAir: 1,
            });
            bodies.push(newBody);
            this.physicsData.push({ body: newBody, constraints: [] });
            this.bodyToStructureId.set(newBody.id, s.id);

            this.layout.num += 1;
            this.layout.centers.push(center.clone());
            this.layout.radii.push(s.radius);
        }

        Matter.Composite.add(this.engine.world, bodies);
    }

    /** Adds a new structure constrained to (springily attached near) an existing
     * sourceId, placed just outside the source's current radius. */
    addStructure(newId: number, radius: number, sourceId: number): void {
        if (sourceId >= this.layout.num) return;

        const sourceCenter = this.layout.centers[sourceId];
        const sourceRadius = this.layout.radii[sourceId];

        let pos = randomPositionAroundStructure(sourceCenter, sourceRadius, radius);
        pos = checkBoundsAndCorrect(pos, radius, this.width, this.height);

        this.layout.num += 1;
        this.layout.centers.push(pos);
        this.layout.radii.push(radius);

        const newBody = Matter.Bodies.circle(pos.x, pos.y, radius, {
            restitution: 0,
            friction: 1,
            frictionAir: 1,
        });

        const sourceBody = this.physicsData[sourceId].body;
        const constraint = Matter.Constraint.create({
            bodyA: sourceBody,
            bodyB: newBody,
            stiffness: 0.001,
            damping: 0.1,
        });

        this.physicsData.push({ body: newBody, constraints: [constraint] });
        this.physicsData[sourceId].constraints.push(constraint);
        this.bodyToStructureId.set(newBody.id, newId);

        Matter.Composite.add(this.engine.world, [newBody, constraint]);
    }

    /** Which structure's layout circle is under a screen position - a Matter.js point
     * query against the physics layout, unrelated to 3D picking. */
    getStructureAtScreenPosition(x: number, y: number): number | undefined {
        const hitBodies = Matter.Query.point(this.engine.world.bodies, { x, y });
        if (hitBodies.length === 0) return undefined; //~ assumes no overlapping bodies

        return this.bodyToStructureId.get(hitBodies[0].id);
    }

    rescaleStructure(id: number, scaleFactor: number): void {
        const data = this.physicsData[id];
        if (!data) return;

        Matter.Body.scale(data.body, scaleFactor, scaleFactor);

        const prevRadius = this.layout.radii[id];
        for (const c of data.constraints) {
            const delta = prevRadius * scaleFactor - prevRadius;
            c.length = c.length + delta;
        }
    }

    /** Polls current Matter.js body positions/radii into a fresh layout snapshot.
     * Called once per app-owned animation-frame tick - LayoutEngine never schedules its
     * own requestAnimationFrame (a DOM API core must stay free of; Matter.Runner's own
     * internal timer is an accepted property of the matter-js dependency itself, not
     * something core authors). */
    getLayout(): HyperWindowsLayout {
        const newLayout: HyperWindowsLayout = { num: 0, centers: [], radii: [] };
        for (const data of this.physicsData) {
            const b = data.body;
            newLayout.centers.push(new Vector2(b.position.x, b.position.y));
            newLayout.radii.push(b.circleRadius || 0);
            newLayout.num += 1;
        }
        this.layout = newLayout;
        return newLayout;
    }

    reset(): void {
        const allBodies = this.physicsData.map((d) => d.body);
        const allConstraints = this.physicsData.flatMap((d) => d.constraints);
        Matter.Composite.remove(this.engine.world, allBodies);
        Matter.Composite.remove(this.engine.world, allConstraints);

        this.physicsData = [];
        this.bodyToStructureId.clear();
        this.layout = { num: 0, centers: [], radii: [] };
    }

    /** Escape hatch for Matter.js debug rendering only (Matter.Render.create() needs the
     * raw engine) - nothing else should reach into it. */
    getEngineForDebug(): Matter.Engine {
        return this.engine;
    }
}
