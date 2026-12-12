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

interface MovingBridge {
  body: RAPIER.RigidBody;
  group: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  axisX: number;
  axisZ: number;
  amplitude: number;
  speed: number;
  phase: number;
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
 * Generates long, smooth, exciting stunt courses:
 * - Odd levels: Winding Canyon Gauntlets with smooth rolling hills, moving bridges,
 *   Nitro mega-ramps, and sweeper gauntlets.
 * - Even levels: Giant Circular Sky Ring circuits high above the canyon.
 */
export class StuntCourse {
  public readonly group = new THREE.Group();
  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly sweepers: SweeperObstacle[] = [];
  private readonly movingBridges: MovingBridge[] = [];
  private readonly boostPads: BoostPad[] = [];
  private readonly checkpoints: Checkpoint[] = [];
  private time = 0;

  public startPos = { x: 0, y: 1.8, z: -2 };
  public respawnPos = { x: 0, y: 1.8, z: -2 };
  public respawnYaw = 0;
  public finishPos = { x: 0, y: 0, z: 100 };
  public minFallY = -24;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld
  ) {
    this.scene.add(this.group);
  }

  buildLevel(level: number): void {
    this.clear();
    this.time = 0;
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

    if (level % 2 === 0) {
      this.buildCircularRingLevel(level, deckMat, stripeMat, rampMat, pillarMat);
    } else {
      this.buildGauntletLevel(level, rand, deckMat, stripeMat, rampMat, hillMat, pillarMat);
    }
  }

  /**
   * Even levels: Giant 330-degree Circular Sky Ring track with curves, sweepers,
   * boost pads, and a final Nitro sky-jump into the center Finish Island!
   */
  private buildCircularRingLevel(
    level: number,
    deckMat: THREE.Material,
    stripeMat: THREE.Material,
    rampMat: THREE.Material,
    pillarMat: THREE.Material
  ): void {
    const difficulty = Math.min(1, (level - 1) / 10);
    const radius = 58;
    const arcSegments = 22;
    const totalAngle = Math.PI * 1.82; // ~328 deg around the ring
    const trackWidth = Math.max(9.5, 13.5 - difficulty * 3.5);

    // Safe Start Pad centered at (radius, 0, -2) so player NEVER spawns off the edge
    this.addOrientedBox(radius, -1, -2, trackWidth + 4, 2, 18, 0, 0, deckMat, stripeMat);
    this.startPos = { x: radius, y: 2.2, z: -2 };
    this.respawnPos = { ...this.startPos };
    this.respawnYaw = 0;

    for (let i = 0; i < arcSegments; i++) {
      const a0 = (i / arcSegments) * totalAngle;
      const a1 = ((i + 1) / arcSegments) * totalAngle;
      const aMid = (a0 + a1) * 0.5;

      const x = Math.cos(aMid) * radius;
      const z = Math.sin(aMid) * radius;
      // Gentle rolling elevation wave around the ring (smooth sine wave)
      const y = Math.sin(aMid * 2) * 2.2;
      const nextY = Math.sin(a1 * 2) * 2.2;
      const prevY = Math.sin(a0 * 2) * 2.2;

      const segLen = radius * (totalAngle / arcSegments) + 1.8; // slight overlap so seams never catch
      const tangentYaw = Math.atan2(-Math.sin(aMid), Math.cos(aMid));
      const pitch = -Math.atan2(nextY - prevY, segLen);

      this.addOrientedBox(x, y - 1, z, trackWidth, 2, segLen, pitch, tangentYaw, deckMat, stripeMat);

      if (i === 4 || i === 12 || i === 18) {
        this.addBoostPad(x, y + 0.08, z, -Math.sin(aMid), Math.cos(aMid), tangentYaw);
      }
      if (i === 6 || i === 14 || (level >= 4 && i === 10)) {
        const spd = (1.5 + difficulty * 1.4) * (i % 2 === 0 ? 1 : -1);
        this.addSweeper(x, y + 0.85, z, trackWidth - 1.5, spd);
      }
      if (i === 8 || i === 16) {
        this.addCheckpoint(x, y, z, tangentYaw);
      }
      if (i === 9 || i === 15) {
        this.addOrientedBox(x, y + 1.0, z, 2.0, 2.0, 2.0, 0, tangentYaw, pillarMat);
      }
    }

    // Final Nitro Launch Ramp pointing inward toward the center Finish Island!
    const endAngle = totalAngle;
    const ex = Math.cos(endAngle) * radius;
    const ez = Math.sin(endAngle) * radius;
    const ey = Math.sin(endAngle * 2) * 2.2;
    const inwardYaw = Math.atan2(-ex, -ez);
    const inX = Math.sin(inwardYaw);
    const inZ = Math.cos(inwardYaw);

    this.addOrientedBox(
      ex + inX * 8,
      ey - 1,
      ez + inZ * 8,
      trackWidth,
      2,
      16,
      0,
      inwardYaw,
      deckMat,
      stripeMat
    );
    this.addBoostPad(ex + inX * 7, ey + 0.08, ez + inZ * 7, inX, inZ, inwardYaw);
    this.addOrientedBox(
      ex + inX * 19,
      ey + 0.75,
      ez + inZ * 19,
      trackWidth,
      1.0,
      8,
      -0.2,
      inwardYaw,
      rampMat
    );

    // Huge Finish Island in the center of the ring!
    this.finishPos = { x: 0, y: 0, z: 0 };
    this.addOrientedBox(0, -1, 0, 28, 2, 28, 0, 0, deckMat, stripeMat);
    this.buildFinishArch(0, 0, 0, inwardYaw);
    this.minFallY = -24;
  }

  /**
   * Odd levels: Long winding Canyon Gauntlet with smooth multi-step rolling hills,
   * moving sliding bridges, double sweepers, and Nitro stunt jumps.
   */
  private buildGauntletLevel(
    level: number,
    rand: () => number,
    deckMat: THREE.Material,
    stripeMat: THREE.Material,
    rampMat: THREE.Material,
    hillMat: THREE.Material,
    pillarMat: THREE.Material
  ): void {
    const difficulty = Math.min(1, (level - 1) / 10);
    let curX = 0;
    let curY = 0;
    let curZ = 0;
    let yaw = 0;

    const fwdX = () => Math.sin(yaw);
    const fwdZ = () => Math.cos(yaw);

    // Generous Start Pad
    this.addOrientedBox(curX, curY - 1, curZ, 16, 2, 20, 0, yaw, deckMat, stripeMat);
    this.startPos = { x: curX, y: curY + 2.2, z: curZ - 3 };
    this.respawnPos = { ...this.startPos };
    this.respawnYaw = yaw;
    curX += fwdX() * 10;
    curZ += fwdZ() * 10;

    const segmentCount = 7 + Math.min(5, Math.floor(level / 2));

    for (let s = 0; s < segmentCount; s++) {
      // Curve smoothly while keeping course well inside radius 95 (far from dist=250 canyon walls!)
      const distFromOrigin = Math.hypot(curX, curZ);
      if (distFromOrigin > 82) {
        const toCenterYaw = Math.atan2(-curX, -curZ);
        let diff = toCenterYaw - yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        yaw += Math.max(-0.55, Math.min(0.55, diff));
      } else if (s > 0) {
        yaw += (rand() - 0.5) * 0.6;
      }

      // Smooth wide junction pad
      const baseWidth = Math.max(9.5, 14 - difficulty * 3.5);
      this.addOrientedBox(curX, curY - 1, curZ, baseWidth + 2, 2, 11, 0, yaw, deckMat);

      const kind = (s + Math.floor(level / 2)) % 5;

      if (kind === 0) {
        // Nitro Stunt Ramp + Clearable Canyon Gap + Landing Deck
        const runLen = 18;
        this.addOrientedBox(
          curX + fwdX() * (runLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (runLen * 0.5),
          baseWidth,
          2,
          runLen,
          0,
          yaw,
          deckMat,
          stripeMat
        );
        this.addBoostPad(
          curX + fwdX() * 8,
          curY + 0.08,
          curZ + fwdZ() * 8,
          fwdX(),
          fwdZ(),
          yaw
        );

        // Smooth 2-step gentle ramp (6° -> 12°) so car never snags!
        const r1 = 5;
        this.addOrientedBox(
          curX + fwdX() * (runLen + 1.5),
          curY + 0.12 - 0.5,
          curZ + fwdZ() * (runLen + 1.5),
          baseWidth,
          1.2,
          r1,
          -0.1,
          yaw,
          rampMat
        );
        this.addOrientedBox(
          curX + fwdX() * (runLen + 5.5),
          curY + 0.8 - 0.5,
          curZ + fwdZ() * (runLen + 5.5),
          baseWidth,
          1.2,
          6,
          -0.21,
          yaw,
          rampMat
        );

        const gap = 8 + difficulty * 6;
        const advance = runLen + 8 + gap;
        curX += fwdX() * advance;
        curZ += fwdZ() * advance;
        curY -= 0.7;

        const landLen = 20;
        this.addOrientedBox(
          curX + fwdX() * (landLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (landLen * 0.5),
          baseWidth + 3,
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
        // Silky-Smooth Multi-Segment Rolling Hill (gentle 5° -> 10° -> 5° -> 0° -> -5° -> -10° -> -5°)
        const pitches = [-0.08, -0.15, -0.08, 0, 0.08, 0.15, 0.08];
        const segLen = 7.5;
        for (let h = 0; h < pitches.length; h++) {
          const p = pitches[h];
          const horiz = Math.cos(p) * segLen;
          const dy = -Math.sin(p) * segLen;
          this.addOrientedBox(
            curX + fwdX() * (horiz * 0.5),
            curY + dy * 0.5 - 1,
            curZ + fwdZ() * (horiz * 0.5),
            baseWidth,
            2.2,
            segLen + 1.2, // overlap slightly for seamless transitions
            p,
            yaw,
            h === 3 ? deckMat : hillMat,
            stripeMat
          );
          if (h === 3) {
            this.addBoostPad(
              curX + fwdX() * (horiz * 0.5),
              curY + 0.16,
              curZ + fwdZ() * (horiz * 0.5),
              fwdX(),
              fwdZ(),
              yaw
            );
          }
          curX += fwdX() * horiz;
          curZ += fwdZ() * horiz;
          curY += dy;
        }
      } else if (kind === 2) {
        // Moving Sliding Bridge + Sweeper!
        const bridgeLen = 16;
        const sideX = Math.cos(yaw);
        const sideZ = -Math.sin(yaw);
        curX += fwdX() * 2;
        curZ += fwdZ() * 2;
        this.addMovingBridge(
          curX + fwdX() * (bridgeLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (bridgeLen * 0.5),
          baseWidth - 1.5,
          bridgeLen + 2,
          yaw,
          sideX,
          sideZ,
          3.5 + difficulty * 2.5,
          1.2 + difficulty * 0.8,
          s,
          rampMat
        );
        curX += fwdX() * (bridgeLen + 2);
        curZ += fwdZ() * (bridgeLen + 2);
      } else if (kind === 3) {
        // Sweeper Gauntlet (1 sweeper early, 2 counter-rotating sweepers on level 3+)
        const bridgeLen = 30;
        this.addOrientedBox(
          curX + fwdX() * (bridgeLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (bridgeLen * 0.5),
          baseWidth,
          2,
          bridgeLen,
          0,
          yaw,
          deckMat,
          stripeMat
        );
        const spd = 1.6 + difficulty * 1.5;
        this.addSweeper(
          curX + fwdX() * 10,
          curY + 0.85,
          curZ + fwdZ() * 10,
          baseWidth - 1.5,
          spd
        );
        if (level >= 3) {
          this.addSweeper(
            curX + fwdX() * 21,
            curY + 0.85,
            curZ + fwdZ() * 21,
            baseWidth - 1.5,
            -spd * 1.15
          );
        }
        curX += fwdX() * bridgeLen;
        curZ += fwdZ() * bridgeLen;
      } else {
        // Slalom Pillars + Jump Pad Combo
        const segLen = 26;
        this.addOrientedBox(
          curX + fwdX() * (segLen * 0.5),
          curY - 1,
          curZ + fwdZ() * (segLen * 0.5),
          baseWidth + 1,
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
          const dist = 6 + p * 6.5;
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
      }

      if (s % 2 === 1 && s < segmentCount - 1) {
        // Place checkpoint on a guaranteed flat safe pad
        this.addOrientedBox(curX, curY - 1, curZ, baseWidth + 2, 2, 10, 0, yaw, deckMat, stripeMat);
        this.addCheckpoint(curX, curY, curZ, yaw);
        curX += fwdX() * 5;
        curZ += fwdZ() * 5;
      }

      curX += fwdX() * 2.5;
      curZ += fwdZ() * 2.5;
    }

    // Final Finish Platform + Arch
    const finLen = 24;
    this.addOrientedBox(
      curX + fwdX() * (finLen * 0.5),
      curY - 1,
      curZ + fwdZ() * (finLen * 0.5),
      20,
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

    this.minFallY = Math.min(-24, curY - 24);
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

  private addMovingBridge(
    x: number,
    y: number,
    z: number,
    w: number,
    l: number,
    yaw: number,
    axisX: number,
    axisZ: number,
    amplitude: number,
    speed: number,
    phase: number,
    mat: THREE.Material
  ): void {
    const body = this.physics.createKinematicBox(x, y, z, w / 2, 1.0, l / 2);
    const halfYaw = yaw * 0.5;
    body.setNextKinematicRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) });
    this.bodies.push(body);

    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 2.0, l), mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
    this.group.add(group);

    this.movingBridges.push({
      body,
      group,
      baseX: x,
      baseY: y,
      baseZ: z,
      axisX,
      axisZ,
      amplitude,
      speed,
      phase,
    });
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
      new THREE.CircleGeometry(5.5, 24),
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
    for (const side of [-5.2, 5.2]) {
      const p = new THREE.Mesh(pillarGeo, archMat);
      p.position.set(side, 3.75, 0);
      holder.add(p);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.4, 1.4), archMat);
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
    this.time += dt;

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

    for (const mb of this.movingBridges) {
      const offset = Math.sin(this.time * mb.speed + mb.phase) * mb.amplitude;
      const nx = mb.baseX + mb.axisX * offset;
      const nz = mb.baseZ + mb.axisZ * offset;
      mb.body.setNextKinematicTranslation({ x: nx, y: mb.baseY, z: nz });
      mb.group.position.set(nx, mb.baseY, nz);
    }

    const pos = player.body.translation();

    for (const bp of this.boostPads) {
      if (Math.hypot(pos.x - bp.x, pos.z - bp.z) < 3.6 && Math.abs(pos.y - bp.y) < 2.6) {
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
      if (Math.hypot(pos.x - cp.x, pos.z - cp.z) < 4.8 && Math.abs(pos.y - cp.y) < 4) {
        cp.reached = true;
        this.respawnPos = { x: cp.x, y: cp.y + 2.2, z: cp.z };
        this.respawnYaw = cp.yaw;
        (cp.mesh.material as THREE.MeshStandardMaterial).color.setHex(0x2ed573);
        onCheckpoint();
      }
    }

    if (
      Math.hypot(pos.x - this.finishPos.x, pos.z - this.finishPos.z) < 5.6 &&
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
    this.movingBridges.length = 0;
    this.boostPads.length = 0;
    this.checkpoints.length = 0;
    this.group.clear();
  }
}
