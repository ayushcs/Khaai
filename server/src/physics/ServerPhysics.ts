import RAPIER from '@dimforge/rapier3d-compat';
import {
  ARENA_CONFIG,
  type InputState,
  type VehicleConfig,
} from '@khaai/shared';

export interface ServerVehicleBody {
  id: string;
  config: VehicleConfig;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  nitroFuel: number;
  isGrounded: boolean;
  isDrifting: boolean;
  isBraking: boolean;
  isNitroActive: boolean;
  lastHitById: string | null;
  lastHitTime: number;
  knockbackTimer: number;
  effects: {
    shield: number;
    giant_bumper: number;
    heavyweight: number;
    slippery_tyres: number;
  };
  envSlipperyFloor: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class ServerPhysics {
  public readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;
  private arenaBody!: RAPIER.RigidBody;
  private arenaCollider!: RAPIER.Collider;
  private arenaScale = 1.0;
  private warmupWalls: RAPIER.Collider[] = [];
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

  static async create(): Promise<ServerPhysics> {
    await RAPIER.init();
    return new ServerPhysics();
  }

  private createArenaPlatform(): void {
    const halfThick = ARENA_CONFIG.thickness / 2;
    this.arenaBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -halfThick, 0)
    );
    this.rebuildArenaCollider(1.0);
  }

  private rebuildArenaCollider(scale: number): void {
    if (this.arenaCollider) {
      this.world.removeCollider(this.arenaCollider, true);
    }
    const halfSize = (ARENA_CONFIG.size * scale) / 2;
    const halfThick = ARENA_CONFIG.thickness / 2;
    this.arenaCollider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfSize, halfThick, halfSize)
        .setFriction(0.15)
        .setRestitution(0.25),
      this.arenaBody
    );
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
      [0, -half - wallThick * 0.5, half + wallThick, wallThick * 0.5],
      [0, half + wallThick * 0.5, half + wallThick, wallThick * 0.5],
      [-half - wallThick * 0.5, 0, wallThick * 0.5, half + wallThick],
      [half + wallThick * 0.5, 0, wallThick * 0.5, half + wallThick],
    ];
    for (const [x, z, hx, hz] of specs) {
      const b = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(x, wallY, z)
      );
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, wallHeight * 0.5, hz)
          .setRestitution(0.75)
          .setFriction(0.05),
        b
      );
      this.warmupWalls.push(col);
    }
  }

  setWarmupWallsEnabled(enabled: boolean): void {
    if (this.warmupWallsEnabled === enabled) return;
    this.warmupWallsEnabled = enabled;
    for (const col of this.warmupWalls) col.setEnabled(enabled);
  }

  createVehicle(
    id: string,
    config: VehicleConfig,
    spawnPos: { x: number; y: number; z: number },
    yaw: number
  ): ServerVehicleBody {
    const halfYaw = yaw * 0.5;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
        .setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) })
        .setLinearDamping(0.35)
        .setAngularDamping(2.8)
        .setCcdEnabled(true)
    );
    const { width, height, length } = config.dimensions;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(width / 2, height / 2, length / 2)
        .setMass(config.mass)
        .setFriction(0.08)
        .setRestitution(0.65)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body
    );

    return {
      id,
      config,
      body,
      collider,
      nitroFuel: config.nitroMaxFuel,
      isGrounded: false,
      isDrifting: false,
      isBraking: false,
      isNitroActive: false,
      lastHitById: null,
      lastHitTime: 0,
      knockbackTimer: 0,
      effects: { shield: 0, giant_bumper: 0, heavyweight: 0, slippery_tyres: 0 },
      envSlipperyFloor: false,
    };
  }

  removeVehicle(v: ServerVehicleBody): void {
    this.world.removeRigidBody(v.body);
  }

  resetVehicle(v: ServerVehicleBody, pos: { x: number; y: number; z: number }, yaw: number): void {
    const halfYaw = yaw * 0.5;
    v.body.resetForces(true);
    v.body.resetTorques(true);
    v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    v.body.setTranslation(pos, true);
    v.body.setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) }, true);
    v.nitroFuel = v.config.nitroMaxFuel;
    v.isNitroActive = false;
    v.isDrifting = false;
    v.isBraking = false;
    v.knockbackTimer = 0;
    v.lastHitById = null;
    v.lastHitTime = 0;
    v.effects = { shield: 0, giant_bumper: 0, heavyweight: 0, slippery_tyres: 0 };
    v.envSlipperyFloor = false;
  }

  stepVehicle(v: ServerVehicleBody, input: InputState, dt: number): void {
    if (v.knockbackTimer > 0) v.knockbackTimer = Math.max(0, v.knockbackTimer - dt);
    if (v.effects.shield > 0) v.effects.shield = Math.max(0, v.effects.shield - dt);
    if (v.effects.giant_bumper > 0) v.effects.giant_bumper = Math.max(0, v.effects.giant_bumper - dt);
    if (v.effects.heavyweight > 0) v.effects.heavyweight = Math.max(0, v.effects.heavyweight - dt);
    if (v.effects.slippery_tyres > 0) v.effects.slippery_tyres = Math.max(0, v.effects.slippery_tyres - dt);

    const r = v.body.rotation();
    // Local +Z rotated by quaternion (x,y,z,w)
    const fxRaw = 2 * (r.x * r.z + r.w * r.y);
    const fzRaw = 1 - 2 * (r.x * r.x + r.y * r.y);
    const fLen = Math.hypot(fxRaw, fzRaw) || 1;
    const fx = fxRaw / fLen;
    const fz = fzRaw / fLen;
    // Left (+X) = up (0,1,0) x forward (fx,0,fz) = (fz, 0, -fx)
    const rx = fz;
    const rz = -fx;

    const lv = v.body.linvel();
    const pos = v.body.translation();
    const ray = new RAPIER.Ray(
      { x: pos.x, y: pos.y, z: pos.z },
      { x: 0, y: -1, z: 0 }
    );
    const hit = this.world.castRay(
      ray,
      v.config.dimensions.height * 0.5 + 0.55,
      true,
      undefined,
      undefined,
      v.collider
    );
    v.isGrounded = hit !== null && hit.collider.handle === this.arenaCollider.handle;

    const wantsNitro = input.nitro && v.nitroFuel > 1 && input.throttle >= 0;
    v.isNitroActive = wantsNitro && v.isGrounded;
    if (v.isNitroActive) {
      v.nitroFuel = Math.max(0, v.nitroFuel - v.config.nitroDrainPerSec * dt);
    } else {
      v.nitroFuel = Math.min(v.config.nitroMaxFuel, v.nitroFuel + v.config.nitroRegenPerSec * dt);
    }

    const effectiveThrottle = v.isNitroActive ? Math.max(input.throttle, 1) : input.throttle;
    const vForward = lv.x * fx + lv.z * fz;
    const vLateral = lv.x * rx + lv.z * rz;
    const speedAbs = Math.hypot(vForward, vLateral);

    if (v.isGrounded) {
      const topSpeed = v.config.maxSpeed + (v.isNitroActive ? v.config.nitroBonusSpeed : 0);
      v.isBraking = effectiveThrottle < -0.05 && vForward > 0.5;
      const isHandbrakeDrift = input.drift && speedAbs > 4.5;

      let nextForward = vForward;
      if (effectiveThrottle > 0.05) {
        const accel = v.config.acceleration + (v.isNitroActive ? v.config.nitroAcceleration : 0);
        nextForward = Math.min(topSpeed, nextForward + effectiveThrottle * accel * dt);
      } else if (effectiveThrottle < -0.05) {
        const accel = v.isBraking ? v.config.acceleration * 2.2 : v.config.reverseAcceleration;
        nextForward = Math.max(-v.config.maxReverseSpeed, nextForward + effectiveThrottle * accel * dt);
      } else {
        nextForward *= Math.exp(-(isHandbrakeDrift ? 1.8 : 2.2) * dt);
      }

      if (isHandbrakeDrift) nextForward *= Math.exp(-0.9 * dt);

      let effectiveGrip = isHandbrakeDrift
        ? v.config.lateralGrip * 0.18
        : Math.abs(input.steer) > 0.5 && speedAbs > 16
          ? v.config.lateralGrip * 0.65
          : v.config.lateralGrip;
      if (v.effects.slippery_tyres > 0 || v.envSlipperyFloor) {
        effectiveGrip *= 0.35;
      }

      const nextLateral = vLateral * Math.exp(-effectiveGrip * dt);
      v.isDrifting =
        (isHandbrakeDrift && Math.abs(input.steer) > 0.1) ||
        (Math.abs(vLateral) > 2.2 && speedAbs > 7);

      const targetVx = fx * nextForward + rx * nextLateral;
      const targetVz = fz * nextForward + rz * nextLateral;
      if (v.knockbackTimer > 0) {
        const controlBlend = 1 - Math.min(0.82, v.knockbackTimer * 3.0);
        v.body.setLinvel(
          {
            x: lerp(lv.x, targetVx, controlBlend * 0.35),
            y: lv.y,
            z: lerp(lv.z, targetVz, controlBlend * 0.35),
          },
          true
        );
      } else {
        v.body.setLinvel({ x: targetVx, y: lv.y, z: targetVz }, true);
      }

      const steerFactor = clamp(speedAbs / 5.0, 0.22, 1.0);
      const dirSign = vForward < -0.8 ? -1 : 1;
      const driftTurnMult = isHandbrakeDrift ? 1.38 : 1.0;
      const targetYawRate = input.steer * v.config.turnSpeed * driftTurnMult * steerFactor * dirSign;

      // Upright stabilization
      const sinP = 2 * (r.w * r.x - r.y * r.z);
      const pitch = Math.abs(sinP) >= 1 ? Math.sign(sinP) * (Math.PI / 2) : Math.asin(sinP);
      const roll = Math.atan2(2 * (r.w * r.z + r.x * r.y), 1 - 2 * (r.z * r.z + r.x * r.x));
      v.body.setAngvel({ x: -pitch * 10, y: targetYawRate, z: -roll * 10 }, true);
    } else {
      v.isDrifting = false;
      v.isBraking = false;
      const av = v.body.angvel();
      v.body.setAngvel(
        {
          x: av.x * 0.98,
          y: lerp(av.y, input.steer * v.config.turnSpeed * 0.45, dt * 4),
          z: av.z * 0.98,
        },
        true
      );
    }
  }

  step(onCollisionStart?: (handleA: number, handleB: number) => void): void {
    this.world.step(this.eventQueue);
    this.eventQueue.drainCollisionEvents((handleA, handleB, started) => {
      if (started && onCollisionStart) onCollisionStart(handleA, handleB);
    });
  }

  dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}
