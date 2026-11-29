import * as THREE from 'three';
import { ARENA_CONFIG, type InputState } from '@khaai/shared';
import type { VehicleController } from './VehicleController.js';

/**
 * Arcade AI driver for local testing and bot-filled matches.
 * Steers toward opponents to ram them off while avoiding arena edges.
 */
export class BotAI {
  private readonly forward = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private stuckTimer = 0;
  private reverseTimer = 0;
  private wanderAngle = Math.random() * Math.PI * 2;
  private retargetTimer = 0;

  computeInput(
    self: VehicleController,
    opponents: VehicleController[],
    dt: number
  ): InputState {
    const pos = self.body.translation();
    const rot = self.body.rotation();
    const lv = self.body.linvel();
    const speed = Math.hypot(lv.x, lv.z);

    this.quat.set(rot.x, rot.y, rot.z, rot.w);
    this.forward.set(0, 0, 1).applyQuaternion(this.quat);
    this.forward.y = 0;
    if (this.forward.lengthSq() > 0.0001) this.forward.normalize();

    // Unstick if pinned for > 0.9s
    if (speed < 2.2) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.9) {
        this.reverseTimer = 0.65;
        this.stuckTimer = 0;
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt);
    }

    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return {
        throttle: -1,
        steer: 0.8,
        drift: false,
        nitro: false,
        horn: false,
      };
    }

    const safeLimit = ARENA_CONFIG.size * 0.5 - 7.5;
    let targetX = 0;
    let targetZ = 0;
    let wantsNitro = false;

    // Priority 1: Stay away from the void edge
    if (Math.abs(pos.x) > safeLimit || Math.abs(pos.z) > safeLimit) {
      targetX = 0;
      targetZ = 0;
    } else {
      // Priority 2: Hunt nearest alive opponent
      let bestScore = Infinity;
      let bestOpp: VehicleController | null = null;
      for (const opp of opponents) {
        if (opp === self) continue;
        const op = opp.body.translation();
        if (op.y < -3) continue;
        const dist = Math.hypot(op.x - pos.x, op.z - pos.z);
        // Prefer targets closer to the edge for cheeky knockoffs
        const edgeBonus = Math.max(Math.abs(op.x), Math.abs(op.z)) * 0.35;
        const score = dist - edgeBonus;
        if (score < bestScore) {
          bestScore = score;
          bestOpp = opp;
        }
      }

      if (bestOpp) {
        const op = bestOpp.body.translation();
        targetX = op.x;
        targetZ = op.z;
        const dist = Math.hypot(targetX - pos.x, targetZ - pos.z);
        wantsNitro = dist > 8 && dist < 24 && self.nitroFuel > 35;
      } else {
        this.retargetTimer -= dt;
        if (this.retargetTimer <= 0) {
          this.wanderAngle += (Math.random() - 0.5) * 2.0;
          this.retargetTimer = 2.0;
        }
        targetX = Math.cos(this.wanderAngle) * 14;
        targetZ = Math.sin(this.wanderAngle) * 14;
      }
    }

    this.toTarget.set(targetX - pos.x, 0, targetZ - pos.z);
    if (this.toTarget.lengthSq() > 0.001) this.toTarget.normalize();

    // Cross product Y gives signed turn direction (+Y = turn left)
    const crossY = this.forward.z * this.toTarget.x - this.forward.x * this.toTarget.z;
    const dot = this.forward.dot(this.toTarget);

    let steer = THREE.MathUtils.clamp(crossY * 2.4, -1, 1);
    if (dot < -0.35 && Math.abs(steer) < 0.4) {
      steer = crossY >= 0 ? 1 : -1;
    }

    const sharpTurn = Math.abs(crossY) > 0.75 && speed > 14;
    return {
      throttle: dot < -0.5 ? 0.55 : 1,
      steer,
      drift: sharpTurn,
      nitro: wantsNitro && dot > 0.75,
      horn: false,
    };
  }
}
