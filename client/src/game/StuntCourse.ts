import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './PhysicsWorld.js';
import type { VehicleController } from './VehicleController.js';

interface SweeperObstacle {
  body: RAPIER.RigidBody;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  angle: number;
  speed: number;
}

interface BoostPad {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  mesh: THREE.Mesh;
}

interface Checkpoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  reached: boolean;
  mesh: THREE.Mesh;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates unlimited, winding, hilly, and guaranteed-clearable stunt/obstacle
 * courses over the KHAAI canyon (kept safely inside the canyon walls).
 */
export class StuntCourse {
  public readonly group = new THREE.Group();
  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly sweepers: SweeperObstacle[] = [];
  private readonly boostPads: BoostPad[] = [];
  private readonly checkpoints: Checkpoint[] = [];

  public startPos = { x: 0, y: 1.8, z: -2 };
  public respawnPos = { x: 0, y: 1.8, z: -2 };
  public respawnYaw = 0;
  public finishPos = { x: 0, y: 0, z: 100 };
  public minFallY = -22;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld
  ) {
    this.scene.add(this.group);
  }

  buildLevel(level: number): void {
    this.clear();
    const rand = mulberry32(level * 9973 + 1337);

    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x3b445b,
      roughness: 0.72,
      metalness: 0.1,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xffd32a,
      emissive: 0xff9f1a,
      emissiveIntensity: 0.25,
      roughness: 0.5,
    });
    const rampMat = new THREE.MeshStandardMaterial({
      color: 0x00d2d3,
      emissive: 0x01a3a4,
      emissiveIntensity: 0.3,
      roughness: 0.45,
    });
    const hillMat = new THREE.MeshStandardMaterial({
      color: 0x576574,
      roughness: 0.75,
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0xff6b81,
      roughness: 0.55,
    });

    // Cursor in 3D space + heading yaw (stays inside radius ~145 by curving inward if far)
    let curX = 0;
    let curY = 0;
    let curZ = 0;
    let yaw = 0;

    const fwdX = () => Math.sin(yaw);
    const fwdZ = () => Math.cos(yaw);

    // 1. Start Pad
    this.addOrientedBox(curX, curY - 1, curZ, 15, 2, 18, 0, yaw, deckMat, stripeMat);
    this.startPos = { x: curX, y: curY + 1.8, z: curZ - 3 };
    this.respawnPos = { ...this.startPos };
    this.respawnYaw = yaw;
    curX += fwdX() * 9;
    curZ += fwdZ() * 9;

    const segmentCount = 5 + Math.min(5, Math.floor((level - 1) / 2));

    for (let s = 0; s < segmentCount; s++) {
      // Curve gently left/right, steering back toward origin if > 110 units out so we NEVER hit canyon walls
      const distFromOrigin = Math.hypot(curX, curZ);
      if (distFromOrigin > 105) {
        const toCenterYaw = Math.atan2(-curX, -curZ);
        let diff = toCenterYaw - yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        yaw += Math.max(-0.55, Math.min(0.55, diff));
      } else if (s > 0) {
        yaw += (rand() - 0.5) * 0.65;
      }

      // Connector junction pad so angled turns meet seamlessly without gaps
      this.addOrientedBox(curX, curY - 1, curZ, 14, 2, 10, 0, yaw, deckMat);

      const kind = (s + level) % 5;

      if (kind === 0) {
        // Nitro Stunt Ramp + Clearable Canyon Gap + Landing Deck
        const runLen = 17;
        const rx = curX + fwdX() * (runLen * 0.5);
        const rz = curZ + fwdZ() * (runLen * 0.5);
        this.addOrientedBox(rx, curY - 1, rz, 12, 2, runLen, 0, yaw, deckMat, stripeMat);
        this.addBoostPad(
          curX + fwdX() * 7,
          curY + 0.08,
          curZ + fwdZ() * 7,
          fwdX(),
          fwdZ(),
          yaw
        );

        const rampLen = 7;
        const rampPitch = -0.25; // ~14 deg upward launch
        const rampCenterDist = runLen + rampLen * 0.45;
        this.addOrientedBox(
          curX + fwdX() * rampCenterDist,
          curY + 0.65,
          curZ + fwdZ() * rampCenterDist,
          10.5,
          0.9,
          rampLen,
          rampPitch,
          yaw,
          rampMat
        );

        const gap = 9 + Math.min(6, level * 0.7);
        const advance = runLen + rampLen + gap;
        curX += fwdX() * advance;
        curZ += fwdZ() * advance;
        curY -= 0.6;

        const landLen = 20;
        this.addOrientedBox(
          curX + fwdX() * (landLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (landLen * 0.5),
          15,
          2,
          landLen,
          0,
          yaw,
          deckMat,
          stripeMat
        );
        curX += fwdX() * landLen;
        curZ += fwdZ() * landLen;
      } else if (kind === 1) {
        // Uphill Climb + Downhill Drop (3D elevation!)
        const slopeLen = 18;
        const upPitch = -0.18; // uphill toward +Z
        const horiz = Math.cos(upPitch) * slopeLen;
        const rise = Math.sin(-upPitch) * slopeLen;

        this.addOrientedBox(
          curX + fwdX() * (horiz * 0.5),
          curY + rise * 0.5 - 1,
          curZ + fwdZ() * (horiz * 0.5),
          12,
          2,
          slopeLen,
          upPitch,
          yaw,
          hillMat,
          stripeMat
        );
        curX += fwdX() * horiz;
        curZ += fwdZ() * horiz;
        curY += rise;

        // Crest plateau with Boost Pad
        this.addOrientedBox(
          curX + fwdX() * 5,
          curY - 1,
          curZ + fwdZ() * 5,
          13,
          2,
          11,
          0,
          yaw,
          deckMat,
          stripeMat
        );
        this.addBoostPad(
          curX + fwdX() * 5,
          curY + 0.08,
          curZ + fwdZ() * 5,
          fwdX(),
          fwdZ(),
          yaw
        );
        curX += fwdX() * 10;
        curZ += fwdZ() * 10;

        // Downhill drop
        const downPitch = 0.16;
        const dHoriz = Math.cos(downPitch) * slopeLen;
        const drop = Math.sin(downPitch) * slopeLen;
        this.addOrientedBox(
          curX + fwdX() * (dHoriz * 0.5),
          curY - drop * 0.5 - 1,
          curZ + fwdZ() * (dHoriz * 0.5),
          12,
          2,
          slopeLen,
          downPitch,
          yaw,
          hillMat,
          stripeMat
        );
        curX += fwdX() * dHoriz;
        curZ += fwdZ() * dHoriz;
        curY -= drop;
      } else if (kind === 2) {
        // Sweeper Bridge
        const bridgeLen = 26;
        this.addOrientedBox(
          curX + fwdX() * (bridgeLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (bridgeLen * 0.5),
          11.5,
          2,
          bridgeLen,
          0,
          yaw,
          deckMat,
          stripeMat
        );
        const sweeperSpeed = (1.55 + Math.min(1.8, level * 0.14)) * (s % 2 === 0 ? 1 : -1);
        this.addSweeper(
          curX + fwdX() * (bridgeLen * 0.5),
          curY + 0.85,
          curZ + fwdZ() * (bridgeLen * 0.5),
          9.5,
          sweeperSpeed
        );
        curX += fwdX() * bridgeLen;
        curZ += fwdZ() * bridgeLen;
      } else if (kind === 3) {
        // Slalom Bumper Pillars
        const segLen = 24;
        this.addOrientedBox(
          curX + fwdX() * (segLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (segLen * 0.5),
          14,
          2,
          segLen,
          0,
          yaw,
          deckMat,
          stripeMat
        );
        const sideX = Math.cos(yaw);
        const sideZ = -Math.sin(yaw);
        for (let p = 0; p < 3; p++) {
          const offset = p % 2 === 0 ? -2.8 : 2.8;
          const dist = 6 + p * 6;
          this.addOrientedBox(
            curX + fwdX() * dist + sideX * offset,
            curY + 1.0,
            curZ + fwdZ() * dist + sideZ * offset,
            1.8,
            2.0,
            1.8,
            0,
            yaw,
            pillarMat
          );
        }
        curX += fwdX() * segLen;
        curZ += fwdZ() * segLen;
      } else {
        // Stepped Jump Pads
        for (let h = 0; h < 2; h++) {
          curX += fwdX() * 5.2;
          curZ += fwdZ() * 5.2;
          curY += 0.45;
          this.addOrientedBox(
            curX + fwdX() * 6,
            curY - 1,
            curZ + fwdZ() * 6,
            12,
            2,
            12,
            0,
            yaw,
            deckMat,
            stripeMat
          );
          curX += fwdX() * 12;
          curZ += fwdZ() * 12;
        }
      }

      if (s % 2 === 1 && s < segmentCount - 1) {
        this.addCheckpoint(curX - fwdX() * 3, curY, curZ - fwdZ() * 3, yaw);
      }

      curX += fwdX() * 3.2;
      curZ += fwdZ() * 3.2;
    }

    // Final Finish Platform + Arch
    const finLen = 22;
    this.addOrientedBox(
      curX + fwdX() * (finLen * 0.5),
      curY - 1,
      curZ + fwdZ() * (finLen * 0.5),
      18,
      2,
      finLen,
      0,
      yaw,
      deckMat,
      stripeMat
    );
    this.finishPos = {
      x: curX + fwdX() * (finLen * 0.55),
      y: curY,
      z: curZ + fwdZ() * (finLen * 0.55),
    };
    this.buildFinishArch(this.finishPos.x, this.finishPos.y, this.finishPos.z, yaw);

    this.minFallY = Math.min(-22, curY - 22);
  }

  private addOrientedBox(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    rotX: number,
    rotY: number,
    mat: THREE.Material,
    borderMat?: THREE.Material
  ): void {
    const body = this.physics.createStaticBox(x, y, z, w / 2, h / 2, l / 2, rotX, rotY);
    this.bodies.push(body);

    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.order = 'YXZ';
    holder.rotation.y = rotY;
    holder.rotation.x = rotX;

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    holder.add(mesh);

    if (borderMat) {
      const stripGeo = new THREE.BoxGeometry(0.45, 0.12, l);
      for (const side of [-1, 1]) {
        const strip = new THREE.Mesh(stripGeo, borderMat);
        strip.position.set(side * (w / 2 - 0.25), h / 2 + 0.04, 0);
        holder.add(strip);
      }
    }
    this.group.add(holder);
  }

  private addSweeper(x: number, y: number, z: number, length: number, speed: number): void {
    const body = this.physics.createKinematicBox(x, y, z, length / 2, 0.45, 0.45);
    this.bodies.push(body);

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.9, 0.9),
      new THREE.MeshStandardMaterial({
        color: 0xff4757,
        emissive: 0xff2e43,
        emissiveIntensity: 0.35,
      })
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.group.add(mesh);

    this.sweepers.push({ body, mesh, x, y, z, angle: 0, speed });
  }

  private addBoostPad(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    yaw: number
  ): void {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4.5, 5.5),
      new THREE.MeshBasicMaterial({
        color: 0x00d2d3,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    this.boostPads.push({ x, y, z, dirX, dirZ, mesh });
  }

  private addCheckpoint(x: number, y: number, z: number, yaw: number): void {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.22, 8, 24),
      new THREE.MeshStandardMaterial({
        color: 0xffd32a,
        emissive: 0xffa502,
        emissiveIntensity: 0.7,
      })
    );
    mesh.position.set(x, y + 2.2, z);
    mesh.rotation.y = yaw;
    this.group.add(mesh);
    this.checkpoints.push({ x, y, z, yaw, reached: false, mesh });
  }

  private buildFinishArch(x: number, y: number, z: number, yaw: number): void {
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.y = yaw;

    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(4.8, 24),
      new THREE.MeshBasicMaterial({ color: 0x2ed573, transparent: true, opacity: 0.75 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.06;
    holder.add(pad);

    const archMat = new THREE.MeshStandardMaterial({
      color: 0x2ed573,
      emissive: 0x1dd1a1,
      emissiveIntensity: 0.55,
    });
    const pillarGeo = new THREE.BoxGeometry(1.1, 7.5, 1.1);
    for (const side of [-4.8, 4.8]) {
      const p = new THREE.Mesh(pillarGeo, archMat);
      p.position.set(side, 3.75, 0);
      holder.add(p);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(10.8, 1.4, 1.4), archMat);
    top.position.set(0, 7.5, 0);
    holder.add(top);

    this.group.add(holder);
  }

  step(
    dt: number,
    player: VehicleController,
    onCheckpoint: () => void,
    onBoostPad: () => void,
    onFinish: () => void
  ): void {
    for (const sw of this.sweepers) {
      sw.angle += sw.speed * dt;
      const half = sw.angle * 0.5;
      sw.body.setNextKinematicRotation({
        x: 0,
        y: Math.sin(half),
        z: 0,
        w: Math.cos(half),
      });
      sw.mesh.rotation.y = sw.angle;
    }

    const pos = player.body.translation();

    for (const bp of this.boostPads) {
      if (Math.hypot(pos.x - bp.x, pos.z - bp.z) < 3.4 && Math.abs(pos.y - bp.y) < 2.4) {
        player.nitroFuel = player.config.nitroMaxFuel;
        const lv = player.body.linvel();
        const spd = Math.hypot(lv.x, lv.z);
        if (spd < player.config.maxSpeed * 1.15) {
          player.body.applyImpulse(
            {
              x: bp.dirX * 14 * dt * player.config.mass * 12,
              y: 0,
              z: bp.dirZ * 14 * dt * player.config.mass * 12,
            },
            true
          );
          onBoostPad();
        }
      }
    }

    for (const cp of this.checkpoints) {
      if (cp.reached) continue;
      if (Math.hypot(pos.x - cp.x, pos.z - cp.z) < 4.5 && Math.abs(pos.y - cp.y) < 4) {
        cp.reached = true;
        this.respawnPos = { x: cp.x, y: cp.y + 1.8, z: cp.z };
        this.respawnYaw = cp.yaw;
        (cp.mesh.material as THREE.MeshStandardMaterial).color.setHex(0x2ed573);
        onCheckpoint();
      }
    }

    if (
      Math.hypot(pos.x - this.finishPos.x, pos.z - this.finishPos.z) < 5.2 &&
      Math.abs(pos.y - this.finishPos.y) < 4
    ) {
      onFinish();
    }
  }

  clear(): void {
    for (const b of this.bodies) {
      this.physics.removeVehicleBody(b);
    }
    this.bodies.length = 0;
    this.sweepers.length = 0;
    this.boostPads.length = 0;
    this.checkpoints.length = 0;
    this.group.clear();
  }
}
