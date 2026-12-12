import * as THREE from 'three';
import { ARENA_CONFIG, type InputState } from '@khaai/shared';
import type { VehicleController } from './VehicleController.js';

/**
 * Smart arcade AI driver:
 * - Targets human player ~70% of the time with predictive velocity lead.
 * - Uses edge-awareness + Nitro recovery to avoid falling off.
 * - Uses handbrake drift on sharp turns and Nitro rams when lined up.
 */
export class BotAI {
  private readonly forward = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private stuckTimer = 0;
  private reverseTimer = 0;
  private reverseSteer = 1;
  private focusPlayer = Math.random() < 0.1;
  private retargetTimer = 2 + Math.random() * 3;

  computeInput(
    self: VehicleController,
    opponents: VehicleController[],
    dt: number,
    arenaScale = 1.0,
    playerController?: VehicleController | null,
    matchProgress = 0
  ): InputState {
    const pos = self.body.translation();
    const rot = self.body.rotation();
    const lv = self.body.linvel();
    const speed = Math.hypot(lv.x, lv.z);

    this.quat.set(rot.x, rot.y, rot.z, rot.w);
    this.forward.set(0, 0, 1).applyQuaternion(this.quat);
    this.forward.y = 0;
    if (this.forward.lengthSq() > 0.0001) this.forward.normalize();

    this.retargetTimer -= dt;
    if (this.retargetTimer <= 0) {
      const targetChance = 0.1 + 0.15 * THREE.MathUtils.clamp(matchProgress, 0, 1);
      this.focusPlayer = Math.random() < targetChance;
      this.retargetTimer = 2.5 + Math.random() * 2.5;
    }

    // Unstick if pinned or moving very slowly for > 0.7s
    if (speed < 2.2) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.7) {
        this.reverseTimer = 0.6;
        this.reverseSteer = Math.random() < 0.5 ? 1 : -1;
        this.stuckTimer = 0;
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt);
    }

    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return {
        throttle: -1,
        steer: this.reverseSteer,
        drift: false,
        nitro: false,
        horn: false,
      };
    }

    const halfSize = (ARENA_CONFIG.size * arenaScale) * 0.5;
    const safeLimit = Math.max(6, halfSize - 7.5);
    const dangerLimit = Math.max(4, halfSize - 4.5);

    let targetX = 0;
    let targetZ = 0;
    let wantsNitro = false;

    const nearEdge = Math.abs(pos.x) > safeLimit || Math.abs(pos.z) > safeLimit;
    const inDanger = Math.abs(pos.x) > dangerLimit || Math.abs(pos.z) > dangerLimit;
    const movingOutward = pos.x * lv.x + pos.z * lv.z > 15;

    // Priority 1: Smart edge recovery (steer back to center + nitro boost out of danger)
    if (inDanger || (nearEdge && movingOutward)) {
      targetX = 0;
      targetZ = 0;
      wantsNitro = self.nitroFuel > 15;
    } else {
      let chosen: VehicleController | null = null;

      // ~70% of the time target the human player if alive & inside arena
      if (
        this.focusPlayer &&
        playerController &&
        playerController !== self &&
        playerController.body.translation().y > -2
      ) {
        chosen = playerController;
      }

      if (!chosen) {
        let bestScore = Infinity;
        for (const opp of opponents) {
          if (opp === self) continue;
          const op = opp.body.translation();
          if (op.y < -2) continue;
          const dist = Math.hypot(op.x - pos.x, op.z - pos.z);
          const edgeBonus = Math.max(Math.abs(op.x), Math.abs(op.z)) * 0.4;
          const score = dist - edgeBonus;
          if (score < bestScore) {
            bestScore = score;
            chosen = opp;
          }
        }
      }

      if (chosen) {
        const op = chosen.body.translation();
        const ov = chosen.body.linvel();
        const dist = Math.hypot(op.x - pos.x, op.z - pos.z);
        const leadSec = Math.min(0.45, dist / 45);
        targetX = THREE.MathUtils.clamp(op.x + ov.x * leadSec, -safeLimit, safeLimit);
        targetZ = THREE.MathUtils.clamp(op.z + ov.z * leadSec, -safeLimit, safeLimit);
        wantsNitro = dist > 6 && dist < 24 && self.nitroFuel > 25;
      }
    }

    this.toTarget.set(targetX - pos.x, 0, targetZ - pos.z);
    if (this.toTarget.lengthSq() > 0.001) this.toTarget.normalize();

    const crossY = this.forward.z * this.toTarget.x - this.forward.x * this.toTarget.z;
    const dot = this.forward.dot(this.toTarget);

    let steer = THREE.MathUtils.clamp(crossY * 2.6, -1, 1);
    if (dot < -0.3 && Math.abs(steer) < 0.5) {
      steer = crossY >= 0 ? 1 : -1;
    }

    const sharpTurn = Math.abs(crossY) > 0.7 && speed > 11;
    return {
      throttle: dot < -0.55 ? 0.55 : 1,
      steer,
      drift: sharpTurn,
      nitro: wantsNitro && dot > 0.8,
      horn: false,
    };
  }
}
