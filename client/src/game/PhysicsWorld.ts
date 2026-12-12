import RAPIER from '@dimforge/rapier3d-compat';
import { ARENA_CONFIG, type VehicleConfig } from '@khaai/shared';

export class PhysicsWorld {
  public readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;
  private arenaBody!: RAPIER.RigidBody;
  private arenaCollider!: RAPIER.Collider;
  private arenaScale = 1.0;
  private warmupWallColliders: RAPIER.Collider[] = [];
  private warmupWallsEnabled = true;

  private constructor() {
    this.world = new RAPIER.World({
      x: 0,
      y: ARENA_CONFIG.gravity,
      z: 0,
    });
    this.world.timestep = ARENA_CONFIG.fixedTimestep;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.createArenaPlatform();
    this.createWarmupWalls();
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  private createArenaPlatform(): void {
    const halfThick = ARENA_CONFIG.thickness / 2;
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(0, -halfThick, 0);
    this.arenaBody = this.world.createRigidBody(bodyDesc);
    this.rebuildArenaCollider(1.0);
  }

  private rebuildArenaCollider(scale: number): void {
    if (this.arenaCollider) {
      this.world.removeCollider(this.arenaCollider, true);
    }
    const halfSize = (ARENA_CONFIG.size * scale) / 2;
    const halfThick = ARENA_CONFIG.thickness / 2;
    const colliderDesc = RAPIER.ColliderDesc.cuboid(halfSize, halfThick, halfSize)
      .setFriction(0.15)
      .setRestitution(0.25);
    this.arenaCollider = this.world.createCollider(colliderDesc, this.arenaBody);
  }

  setArenaScale(scale: number): void {
    if (Math.abs(scale - this.arenaScale) < 0.01 && scale !== 1.0) return;
    this.arenaScale = scale;
    this.rebuildArenaCollider(scale);
  }

  setGravity(y: number): void {
    this.world.gravity = { x: 0, y, z: 0 };
  }

  private createWarmupWalls(): void {
    const half = ARENA_CONFIG.size / 2;
    const wallThick = 1.0;
    const wallHeight = 14.0;
    const wallY = wallHeight * 0.5 - 0.5;

    const specs: Array<[number, number, number, number]> = [
      [0, -half - wallThick * 0.5, half + wallThick, wallThick * 0.5], // North
      [0, half + wallThick * 0.5, half + wallThick, wallThick * 0.5],  // South
      [-half - wallThick * 0.5, 0, wallThick * 0.5, half + wallThick], // West
      [half + wallThick * 0.5, 0, wallThick * 0.5, half + wallThick],  // East
    ];

    for (const [x, z, hx, hz] of specs) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(x, wallY, z)
      );
      const colDesc = RAPIER.ColliderDesc.cuboid(hx, wallHeight * 0.5, hz)
        .setRestitution(0.75)
        .setFriction(0.05);
      this.warmupWallColliders.push(this.world.createCollider(colDesc, body));
    }
  }

  setWarmupWallsEnabled(enabled: boolean): void {
    if (this.warmupWallsEnabled === enabled) return;
    this.warmupWallsEnabled = enabled;
    for (const col of this.warmupWallColliders) {
      col.setEnabled(enabled);
    }
  }

  createVehicleBody(
    config: VehicleConfig,
    spawnPos: { x: number; y: number; z: number },
    yaw: number
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const halfYaw = yaw * 0.5;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) })
      .setLinearDamping(0.35)
      .setAngularDamping(2.8)
      .setCcdEnabled(true);

    const body = this.world.createRigidBody(bodyDesc);

    const { width, height, length } = config.dimensions;
    const bevel = 0.18;
    const colliderDesc = RAPIER.ColliderDesc.roundCuboid(
      Math.max(0.2, width / 2 - bevel),
      Math.max(0.2, height / 2 - bevel),
      Math.max(0.2, length / 2 - bevel),
      bevel
    )
      .setMass(config.mass)
      .setFriction(0.05)
      .setRestitution(0.65)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const collider = this.world.createCollider(colliderDesc, body);
    return { body, collider };
  }

  removeVehicleBody(body: RAPIER.RigidBody): void {
    this.world.removeRigidBody(body);
  }

  setArenaEnabled(enabled: boolean): void {
    this.arenaCollider.setEnabled(enabled);
  }

  createStaticBox(
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
    rotX = 0,
    rotY = 0
  ): RAPIER.RigidBody {
    const cx = Math.cos(rotX * 0.5);
    const sx = Math.sin(rotX * 0.5);
    const cy = Math.cos(rotY * 0.5);
    const sy = Math.sin(rotY * 0.5);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(x, y, z)
        .setRotation({
          x: sx * cy,
          y: cx * sy,
          z: -sx * sy,
          w: cx * cy,
        })
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.15).setRestitution(0.2),
      body
    );
    return body;
  }

  createKinematicBox(
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number
  ): RAPIER.RigidBody {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.1).setRestitution(0.85),
      body
    );
    return body;
  }

  isGrounded(body: RAPIER.RigidBody, halfHeight: number, excludeCollider: RAPIER.Collider): boolean {
    const pos = body.translation();
    const ray = new RAPIER.Ray(
      { x: pos.x, y: pos.y, z: pos.z },
      { x: 0, y: -1, z: 0 }
    );
    const maxToi = halfHeight + 0.6;
    const hit = this.world.castRay(ray, maxToi, true, undefined, undefined, excludeCollider);
    return hit !== null;
  }

  step(onCollisionStart?: (handleA: number, handleB: number) => void): void {
    this.world.step(this.eventQueue);
    if (onCollisionStart) {
      this.eventQueue.drainCollisionEvents((handleA, handleB, started) => {
        if (started) {
          onCollisionStart(handleA, handleB);
        }
      });
    } else {
      this.eventQueue.drainCollisionEvents(() => {});
    }
  }

  dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}
