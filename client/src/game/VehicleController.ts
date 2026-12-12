import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { InputState, VehicleConfig, VehicleTelemetry } from '@khaai/shared';
import type { PhysicsWorld } from './PhysicsWorld.js';

/**
 * Custom arcade bumper-car controller built on top of a Rapier dynamic rigid body.
 */
export class VehicleController {
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;
  public nitroFuel: number;
  public isGrounded = false;
  public isDrifting = false;
  public isBraking = false;
  public isNitroActive = false;
  public lastHitById: string | null = null;
  public lastHitTime = 0;

  public effects = {
    shield: 0,
    giant_bumper: 0,
    heavyweight: 0,
    slippery_tyres: 0,
    speed_boost: 0,
  };
  public envSlipperyFloor = false;
  public envOnGrass = false;

  private knockbackTimer = 0;
  private jumpCooldown = 0;

  private readonly quat = new THREE.Quaternion();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly vel = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(
    private readonly physics: PhysicsWorld,
    public readonly config: VehicleConfig,
    spawnPos: { x: number; y: number; z: number },
    yaw: number
  ) {
    const created = physics.createVehicleBody(config, spawnPos, yaw);
    this.body = created.body;
    this.collider = created.collider;
    this.nitroFuel = config.nitroMaxFuel;
  }

  reset(pos: { x: number; y: number; z: number }, yaw: number): void {
    const halfYaw = yaw * 0.5;
    this.body.resetForces(true);
    this.body.resetTorques(true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setTranslation(pos, true);
    this.body.setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) }, true);
    this.nitroFuel = this.config.nitroMaxFuel;
    this.isNitroActive = false;
    this.isDrifting = false;
    this.isBraking = false;
    this.knockbackTimer = 0;
    this.jumpCooldown = 0;
    this.lastHitById = null;
    this.lastHitTime = 0;
    this.effects.shield = 0;
    this.effects.giant_bumper = 0;
    this.effects.heavyweight = 0;
    this.effects.slippery_tyres = 0;
    this.effects.speed_boost = 0;
    this.envSlipperyFloor = false;
    this.envOnGrass = false;
  }

  getEffectivePushPower(): number {
    return this.config.pushPower * (this.effects.giant_bumper > 0 ? 1.45 : 1.0);
  }

  getEffectiveKnockbackResistance(): number {
    let mult = 1.0;
    if (this.effects.heavyweight > 0) mult *= 1.55;
    if (this.effects.shield > 0) mult *= 2.2;
    return this.config.knockbackResistance * mult;
  }

  getEffectiveMass(): number {
    return this.config.mass * (this.effects.heavyweight > 0 ? 1.35 : 1.0);
  }

  applyKnockback(ix: number, iy: number, iz: number, stunSec = 0.28, attackerId?: string): void {
    this.body.applyImpulse({ x: ix, y: iy, z: iz }, true);
    this.knockbackTimer = Math.max(this.knockbackTimer, stunSec);
    if (attackerId) {
      this.lastHitById = attackerId;
      this.lastHitTime = performance.now();
    }
  }

  step(input: InputState, dt: number): void {
    if (this.knockbackTimer > 0) {
      this.knockbackTimer = Math.max(0, this.knockbackTimer - dt);
    }
    if (this.jumpCooldown > 0) {
      this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    }
    if (this.effects.shield > 0) this.effects.shield = Math.max(0, this.effects.shield - dt);
    if (this.effects.giant_bumper > 0) this.effects.giant_bumper = Math.max(0, this.effects.giant_bumper - dt);
    if (this.effects.heavyweight > 0) this.effects.heavyweight = Math.max(0, this.effects.heavyweight - dt);
    if (this.effects.slippery_tyres > 0) this.effects.slippery_tyres = Math.max(0, this.effects.slippery_tyres - dt);
    if (this.effects.speed_boost > 0) this.effects.speed_boost = Math.max(0, this.effects.speed_boost - dt);

    const rot = this.body.rotation();
    this.quat.set(rot.x, rot.y, rot.z, rot.w);

    // Local +Z is forward, local +X is left
    this.forward.set(0, 0, 1).applyQuaternion(this.quat);
    this.forward.y = 0;
    if (this.forward.lengthSq() > 0.0001) this.forward.normalize();

    this.right.crossVectors(this.up, this.forward).normalize(); // +X (left)

    const lv = this.body.linvel();
    this.vel.set(lv.x, lv.y, lv.z);

    this.isGrounded = this.physics.isGrounded(
      this.body,
      this.config.dimensions.height * 0.5,
      this.collider
    );

    // Nitro fuel management: pressing Nitro alone also drives the car forward
    const wantsNitro = input.nitro && this.nitroFuel > 1 && input.throttle >= 0;
    this.isNitroActive = wantsNitro && this.isGrounded;
    if (this.isNitroActive) {
      this.nitroFuel = Math.max(0, this.nitroFuel - this.config.nitroDrainPerSec * dt);
    } else {
      this.nitroFuel = Math.min(
        this.config.nitroMaxFuel,
        this.nitroFuel + this.config.nitroRegenPerSec * dt
      );
    }

    const effectiveThrottle = this.isNitroActive ? Math.max(input.throttle, 1) : input.throttle;
    const vForward = this.vel.dot(this.forward);
    const vLateral = this.vel.dot(this.right);
    const speedAbs = Math.hypot(vForward, vLateral);

    if (this.isGrounded) {
      let topSpeed =
        this.config.maxSpeed + (this.isNitroActive ? this.config.nitroBonusSpeed : 0);
      let accelMult = 1.0;

      if (this.effects.speed_boost > 0) {
        topSpeed *= 1.65;
        accelMult *= 1.8;
      } else if (this.envOnGrass) {
        topSpeed *= 0.56;
        accelMult *= 0.62;
      }

      this.isBraking = effectiveThrottle < -0.05 && vForward > 0.5;
      const isHandbrakeDrift = input.drift && speedAbs > 4.5;

      let nextForward = vForward;
      if (effectiveThrottle > 0.05) {
        const accel =
          (this.config.acceleration + (this.isNitroActive ? this.config.nitroAcceleration : 0)) *
          accelMult;
        nextForward += effectiveThrottle * accel * dt;
        if (nextForward > topSpeed) {
          // Smoothly bleed excess speed when entering grass instead of instant snap
          nextForward =
            this.envOnGrass && this.effects.speed_boost <= 0
              ? THREE.MathUtils.lerp(nextForward, topSpeed, Math.min(1, dt * 4.0))
              : topSpeed;
        }
      } else if (effectiveThrottle < -0.05) {
        // Strong dedicated brake when moving forward; smooth reverse once slowed down
        const accel = this.isBraking
          ? this.config.acceleration * 2.2
          : this.config.reverseAcceleration;
        nextForward += effectiveThrottle * accel * dt;
        nextForward = Math.max(nextForward, -this.config.maxReverseSpeed);
      } else {
        // Coasting drag
        nextForward *= Math.exp(-(isHandbrakeDrift ? 1.8 : 2.2) * dt);
      }

      if (isHandbrakeDrift) {
        nextForward *= Math.exp(-0.9 * dt);
      }

      // Arcade lateral grip: loose & slidey during handbrake drift, slippery tyres, icy floor, or grass
      let effectiveGrip = isHandbrakeDrift
        ? this.config.lateralGrip * 0.18
        : Math.abs(input.steer) > 0.5 && speedAbs > 16
          ? this.config.lateralGrip * 0.65
          : this.config.lateralGrip;
      if (this.effects.slippery_tyres > 0 || this.envSlipperyFloor) {
        effectiveGrip *= 0.35;
      }
      if (this.envOnGrass && this.effects.speed_boost <= 0) {
        effectiveGrip *= 0.72;
      }

      const gripFactor = Math.exp(-effectiveGrip * dt);
      const nextLateral = vLateral * gripFactor;
      this.isDrifting =
        (isHandbrakeDrift && Math.abs(input.steer) > 0.1) ||
        (Math.abs(vLateral) > 2.2 && speedAbs > 7);

      // Reconstruct horizontal velocity (blend smoothly during knockback stun so impacts push cleanly!)
      const targetVx = this.forward.x * nextForward + this.right.x * nextLateral;
      const targetVz = this.forward.z * nextForward + this.right.z * nextLateral;
      if (this.knockbackTimer > 0) {
        const controlBlend = 1 - Math.min(0.82, this.knockbackTimer * 3.0);
        this.body.setLinvel(
          {
            x: THREE.MathUtils.lerp(lv.x, targetVx, controlBlend * 0.35),
            y: lv.y,
            z: THREE.MathUtils.lerp(lv.z, targetVz, controlBlend * 0.35),
          },
          true
        );
      } else {
        this.body.setLinvel({ x: targetVx, y: lv.y, z: targetVz }, true);
      }

      // Steering (sharper turn-in during handbrake drift, inverted when reversing)
      const steerFactor = THREE.MathUtils.clamp(speedAbs / 5.0, 0.22, 1.0);
      const dirSign = vForward < -0.8 ? -1 : 1;
      const driftTurnMult = isHandbrakeDrift ? 1.38 : 1.0;
      const targetYawRate =
        input.steer * this.config.turnSpeed * driftTurnMult * steerFactor * dirSign;

      // Gentle roll stabilization while allowing natural pitch on hills and ramps
      this.euler.setFromQuaternion(this.quat, 'YXZ');
      const tiltRestoreX = Math.abs(this.euler.x) > 0.5 ? -this.euler.x * 5 : -this.euler.x * 1.2;
      const tiltRestoreZ = -this.euler.z * 9;

      this.body.setAngvel(
        {
          x: tiltRestoreX,
          y: targetYawRate,
          z: tiltRestoreZ,
        },
        true
      );

      // Arcade Jump (used in Stunt Rush mode)
      if (input.jump && this.jumpCooldown <= 0) {
        this.body.applyImpulse({ x: 0, y: 15.5 * this.config.mass, z: 0 }, true);
        this.jumpCooldown = 0.65;
      }
    } else {
      // Airborne: slight air steering & mild forward nudge, let gravity do its thing
      this.isDrifting = false;
      this.isBraking = false;
      const av = this.body.angvel();
      this.body.setAngvel(
        {
          x: av.x * 0.98,
          y: THREE.MathUtils.lerp(av.y, input.steer * this.config.turnSpeed * 0.45, dt * 4),
          z: av.z * 0.98,
        },
        true
      );
    }
  }

  getTelemetry(): VehicleTelemetry {
    const p = this.body.translation();
    const lv = this.body.linvel();
    const speed = Math.hypot(lv.x, lv.z);
    return {
      speed,
      maxSpeed: this.config.maxSpeed,
      nitroFuel: this.nitroFuel,
      isGrounded: this.isGrounded,
      isDrifting: this.isDrifting,
      position: { x: p.x, y: p.y, z: p.z },
    };
  }
}
