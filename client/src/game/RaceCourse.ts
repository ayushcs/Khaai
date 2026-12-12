import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './PhysicsWorld.js';

export const TOTAL_LAPS = 3;

export type RacePowerUpType =
  | 'speed_boost'
  | 'nitro_refill'
  | 'shield'
  | 'giant_bumper'
  | 'shockwave';

export interface RacePowerUpDef {
  type: RacePowerUpType;
  label: string;
  icon: string;
  color: number;
  durationSec: number;
}

export const RACE_POWERUP_DEFS: Record<RacePowerUpType, RacePowerUpDef> = {
  speed_boost: {
    type: 'speed_boost',
    label: '2X SPEED!',
    icon: '⚡',
    color: 0xffd32a,
    durationSec: 4.5,
  },
  nitro_refill: {
    type: 'nitro_refill',
    label: 'FULL NITRO!',
    icon: '🔋',
    color: 0x2ed573,
    durationSec: 0,
  },
  shield: {
    type: 'shield',
    label: 'SHIELD!',
    icon: '🛡️',
    color: 0x00d2d3,
    durationSec: 7.0,
  },
  giant_bumper: {
    type: 'giant_bumper',
    label: 'GIANT BUMPER!',
    icon: '💥',
    color: 0xff6b81,
    durationSec: 8.0,
  },
  shockwave: {
    type: 'shockwave',
    label: 'SHOCKWAVE!',
    icon: '🌀',
    color: 0xa55eea,
    durationSec: 0,
  },
};

export interface RacePowerUp {
  id: string;
  type: RacePowerUpType;
  x: number;
  z: number;
  active: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
}

export interface StartGridSlot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface LapProgressResult {
  lap: number;
  finished: boolean;
  progress: number;
}

interface ActorLapState {
  lap: number;
  nextCheckpoint: number;
  finished: boolean;
}

interface TrackPoint {
  x: number;
  z: number;
  tx: number;
  tz: number;
}

const RESPAWN_SECONDS = 8.0;
const NUM_CHECKPOINTS = 8;
const CHECKPOINT_RADIUS = 15.0;

/**
 * Closed-loop asphalt race circuit (~160x120 world units) with lush grass,
 * red/white curbs, checkered start/finish arch, outer guardrail walls,
 * 3-lap sequential checkpoint tracking, and respawning track power-ups.
 */
export class RaceCourse {
  public static readonly TOTAL_LAPS = TOTAL_LAPS;

  public readonly group = new THREE.Group();
  public readonly trackWidth = 18;
  public readonly halfWidth = 9;
  public readonly powerUps: RacePowerUp[] = [];

  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly centerline: TrackPoint[] = [];
  private readonly waypoints: Array<{ x: number; z: number }> = [];
  private readonly checkpoints: Array<{ x: number; z: number }> = [];
  private readonly actorProgress = new Map<string, ActorLapState>();

  private startPos = { x: 0, z: 48 };
  private startDir = { x: 1, z: 0 };
  private startYaw = Math.PI * 0.5;
  private animTime = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld
  ) {
    this.scene.add(this.group);
    this.buildTrackData();
    this.buildGrassAndGuardrails();
    this.buildAsphaltAndCurbs();
    this.buildStartFinishArch();
    this.buildPowerUps();
  }

  private buildTrackData(): void {
    // Closed-loop kidney/chicane circuit (~156x104 units) with a long Start/Finish straight at z = 48
    const controlPoints = [
      new THREE.Vector3(0, 0, 48),
      new THREE.Vector3(38, 0, 48),
      new THREE.Vector3(68, 0, 34),
      new THREE.Vector3(76, 0, -2),
      new THREE.Vector3(62, 0, -38),
      new THREE.Vector3(28, 0, -52),
      new THREE.Vector3(0, 0, -24),
      new THREE.Vector3(-28, 0, -52),
      new THREE.Vector3(-64, 0, -40),
      new THREE.Vector3(-76, 0, -2),
      new THREE.Vector3(-64, 0, 36),
      new THREE.Vector3(-34, 0, 48),
    ];

    const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.5);
    const sampleCount = 120;
    const spaced = curve.getSpacedPoints(sampleCount);

    this.centerline.length = 0;
    for (let i = 0; i < sampleCount; i++) {
      const curr = spaced[i];
      const next = spaced[(i + 1) % sampleCount];
      const prev = spaced[(i - 1 + sampleCount) % sampleCount];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      this.centerline.push({ x: curr.x, z: curr.z, tx, tz });
    }

    this.startPos = { x: this.centerline[0].x, z: this.centerline[0].z };
    this.startDir = { x: this.centerline[0].tx, z: this.centerline[0].tz };
    this.startYaw = Math.atan2(this.startDir.x, this.startDir.z);

    // 40 evenly-spaced waypoints for Bot AI
    this.waypoints.length = 0;
    const wpCount = 40;
    for (let i = 0; i < wpCount; i++) {
      const idx = Math.floor((i / wpCount) * sampleCount) % sampleCount;
      this.waypoints.push({ x: this.centerline[idx].x, z: this.centerline[idx].z });
    }

    // 8 sequential checkpoints around the loop (index 0 = Start/Finish line)
    this.checkpoints.length = 0;
    for (let i = 0; i < NUM_CHECKPOINTS; i++) {
      const idx = Math.floor((i / NUM_CHECKPOINTS) * sampleCount) % sampleCount;
      this.checkpoints.push({ x: this.centerline[idx].x, z: this.centerline[idx].z });
    }
  }

  private buildGrassAndGuardrails(): void {
    // Lush green grass ground plane (visual at y = -0.04, flat physics surface at y = 0)
    const arenaHalfW = 104;
    const arenaHalfD = 82;

    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = 256;
    grassCanvas.height = 256;
    const ctx = grassCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#2d8a4e';
      ctx.fillRect(0, 0, 256, 256);
      // Subtle mowed grass stripes for speed perception
      ctx.fillStyle = '#339957';
      ctx.fillRect(0, 0, 128, 256);
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      for (let i = 0; i < 60; i++) {
        ctx.fillRect((i * 37) % 256, (i * 71) % 256, 4, 4);
      }
    }
    const grassTex = new THREE.CanvasTexture(grassCanvas);
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(16, 13);

    const grassGeo = new THREE.PlaneGeometry(arenaHalfW * 2, arenaHalfD * 2);
    grassGeo.rotateX(-Math.PI / 2);
    const grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.9,
      metalness: 0.02,
    });
    const grassMesh = new THREE.Mesh(grassGeo, grassMat);
    grassMesh.position.y = -0.04;
    grassMesh.receiveShadow = true;
    this.group.add(grassMesh);

    // Single seamless flat ground collider so vehicles never snag on track seams
    const groundBody = this.physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1.0, 0)
    );
    const groundCol = this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(arenaHalfW, 1.0, arenaHalfD)
        .setFriction(0.15)
        .setRestitution(0.2),
      groundBody
    );
    this.bodies.push(groundBody);
    this.colliders.push(groundCol);

    // Outer guardrail walls (Rapier fixed colliders with restitution = 0.65) + visual barriers
    const wallThick = 1.4;
    const wallHeight = 5.0;
    const wallSpecs: Array<{ x: number; z: number; hx: number; hz: number }> = [
      { x: 0, z: -arenaHalfD + wallThick * 0.5, hx: arenaHalfW, hz: wallThick * 0.5 },
      { x: 0, z: arenaHalfD - wallThick * 0.5, hx: arenaHalfW, hz: wallThick * 0.5 },
      { x: -arenaHalfW + wallThick * 0.5, z: 0, hx: wallThick * 0.5, hz: arenaHalfD },
      { x: arenaHalfW - wallThick * 0.5, z: 0, hx: wallThick * 0.5, hz: arenaHalfD },
    ];

    const railMat = new THREE.MeshStandardMaterial({
      color: 0xd63031,
      roughness: 0.45,
      metalness: 0.35,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xdcdde1,
      roughness: 0.4,
      metalness: 0.6,
    });

    for (const spec of wallSpecs) {
      const body = this.physics.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(spec.x, wallHeight * 0.5 - 0.1, spec.z)
      );
      const col = this.physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(spec.hx, wallHeight * 0.5, spec.hz)
          .setRestitution(0.65)
          .setFriction(0.05),
        body
      );
      this.bodies.push(body);
      this.colliders.push(col);

      // Visual guardrail beam
      const lowerBeam = new THREE.Mesh(
        new THREE.BoxGeometry(spec.hx * 2, 0.9, spec.hz * 2),
        railMat
      );
      lowerBeam.position.set(spec.x, 0.45, spec.z);
      lowerBeam.castShadow = true;
      lowerBeam.receiveShadow = true;
      this.group.add(lowerBeam);

      const upperBeam = new THREE.Mesh(
        new THREE.BoxGeometry(spec.hx * 2, 0.45, spec.hz * 2),
        steelMat
      );
      upperBeam.position.set(spec.x, 1.25, spec.z);
      upperBeam.castShadow = true;
      this.group.add(upperBeam);
    }
  }

  private buildAsphaltAndCurbs(): void {
    const n = this.centerline.length;
    const hw = this.halfWidth;
    const curbWidth = 1.25;

    // Continuous asphalt ribbon mesh
    const roadPositions: number[] = [];
    const roadIndices: number[] = [];

    // Continuous left & right curb ribbons with alternating red/white vertex colors
    const curbPositions: number[] = [];
    const curbColors: number[] = [];
    const curbIndices: number[] = [];

    for (let i = 0; i <= n; i++) {
      const pt = this.centerline[i % n];
      // Right normal in XZ plane
      const rx = -pt.tz;
      const rz = pt.tx;

      // Asphalt vertices: left (-hw), right (+hw)
      roadPositions.push(pt.x - rx * hw, 0.015, pt.z - rz * hw);
      roadPositions.push(pt.x + rx * hw, 0.015, pt.z + rz * hw);

      // Left curb: [-(hw + curbWidth), -hw], Right curb: [+hw, +(hw + curbWidth)]
      const isRed = Math.floor(i / 2) % 2 === 0;
      const cR = isRed ? 0.92 : 0.96;
      const cG = isRed ? 0.22 : 0.96;
      const cB = isRed ? 0.22 : 0.96;

      curbPositions.push(pt.x - rx * (hw + curbWidth), 0.02, pt.z - rz * (hw + curbWidth));
      curbPositions.push(pt.x - rx * hw, 0.02, pt.z - rz * hw);
      curbPositions.push(pt.x + rx * hw, 0.02, pt.z + rz * hw);
      curbPositions.push(pt.x + rx * (hw + curbWidth), 0.02, pt.z + rz * (hw + curbWidth));

      for (let k = 0; k < 4; k++) {
        curbColors.push(cR, cG, cB);
      }

      if (i < n) {
        const base = i * 2;
        roadIndices.push(base, base + 2, base + 1);
        roadIndices.push(base + 1, base + 2, base + 3);

        const cBase = i * 4;
        // Left curb quad
        curbIndices.push(cBase, cBase + 4, cBase + 1);
        curbIndices.push(cBase + 1, cBase + 4, cBase + 5);
        // Right curb quad
        curbIndices.push(cBase + 2, cBase + 6, cBase + 3);
        curbIndices.push(cBase + 3, cBase + 6, cBase + 7);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
    roadGeo.setIndex(roadIndices);
    roadGeo.computeVertexNormals();

    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x2f3542,
      roughness: 0.82,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPositions, 3));
    curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbColors, 3));
    curbGeo.setIndex(curbIndices);
    curbGeo.computeVertexNormals();

    const curbMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.receiveShadow = true;
    this.group.add(curbMesh);

    // Dashed center line along the track
    const dashGeo = new THREE.BoxGeometry(0.38, 0.02, 2.2);
    const dashMat = new THREE.MeshStandardMaterial({
      color: 0xf5f6fa,
      roughness: 0.6,
    });
    for (let i = 0; i < n; i += 2) {
      const pt = this.centerline[i];
      const dash = new THREE.Mesh(dashGeo, dashMat);
      dash.position.set(pt.x, 0.025, pt.z);
      dash.rotation.y = Math.atan2(pt.tx, pt.tz);
      dash.receiveShadow = true;
      this.group.add(dash);
    }
  }

  private buildStartFinishArch(): void {
    const archGroup = new THREE.Group();
    archGroup.position.set(this.startPos.x, 0, this.startPos.z);
    archGroup.rotation.y = this.startYaw;

    // Checkered road strip
    const checkerCanvas = document.createElement('canvas');
    checkerCanvas.width = 256;
    checkerCanvas.height = 64;
    const ctx = checkerCanvas.getContext('2d');
    if (ctx) {
      const cols = 16;
      const rows = 4;
      const cw = checkerCanvas.width / cols;
      const ch = checkerCanvas.height / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#1e272e';
          ctx.fillRect(c * cw, r * ch, cw, ch);
        }
      }
    }
    const checkerTex = new THREE.CanvasTexture(checkerCanvas);
    const stripGeo = new THREE.PlaneGeometry(this.trackWidth, 3.2);
    stripGeo.rotateX(-Math.PI / 2);
    const stripMesh = new THREE.Mesh(
      stripGeo,
      new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.5 })
    );
    stripMesh.position.y = 0.032;
    archGroup.add(stripMesh);

    // Overhead Start/Finish gantry pillars & banner
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0xff4757,
      roughness: 0.4,
      metalness: 0.3,
    });
    const pillarGeo = new THREE.BoxGeometry(1.1, 7.5, 1.1);
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-this.halfWidth - 0.9, 3.75, 0);
    leftPillar.castShadow = true;
    archGroup.add(leftPillar);

    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(this.halfWidth + 0.9, 3.75, 0);
    rightPillar.castShadow = true;
    archGroup.add(rightPillar);

    const bannerGeo = new THREE.BoxGeometry(this.trackWidth + 2.8, 1.9, 1.2);
    const bannerMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      emissive: 0x222222,
      roughness: 0.35,
    });
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.set(0, 7.2, 0);
    banner.castShadow = true;
    archGroup.add(banner);

    this.group.add(archGroup);
  }

  private buildPowerUps(): void {
    const types: RacePowerUpType[] = [
      'speed_boost',
      'nitro_refill',
      'shield',
      'giant_bumper',
      'shockwave',
      'speed_boost',
      'nitro_refill',
      'shield',
      'speed_boost',
      'shockwave',
    ];
    const coreGeo = new THREE.OctahedronGeometry(0.9, 0);
    const ringGeo = new THREE.TorusGeometry(1.2, 0.11, 8, 20);
    const n = this.centerline.length;

    for (let i = 0; i < types.length; i++) {
      const type = types[i];
      const def = RACE_POWERUP_DEFS[type];
      // Spread evenly around the track, skipping the immediate start grid zone
      const frac = 0.08 + (i / types.length) * 0.86;
      const idx = Math.floor(frac * n) % n;
      const pt = this.centerline[idx];
      const rx = -pt.tz;
      const rz = pt.tx;
      const lateral = i % 3 === 0 ? -3.2 : i % 3 === 1 ? 3.2 : 0;
      const x = pt.x + rx * lateral;
      const z = pt.z + rz * lateral;

      const mesh = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: def.color,
        emissive: def.color,
        emissiveIntensity: 0.6,
        roughness: 0.25,
        metalness: 0.2,
      });
      const core = new THREE.Mesh(coreGeo, mat);
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.rotation.x = Math.PI / 2;
      mesh.add(core, ring);
      mesh.position.set(x, 1.35, z);
      this.group.add(mesh);

      this.powerUps.push({
        id: `race_pu_${i}`,
        type,
        x,
        z,
        active: true,
        respawnTimer: 0,
        mesh,
      });
    }
  }

  isOnAsphalt(x: number, z: number): boolean {
    const n = this.centerline.length;
    const maxDistSq = this.halfWidth * this.halfWidth;
    let minDistSq = Infinity;

    for (let i = 0; i < n; i++) {
      const a = this.centerline[i];
      const b = this.centerline[(i + 1) % n];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / abLenSq));
      const cx = a.x + abx * t;
      const cz = a.z + abz * t;
      const distSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
      if (distSq < minDistSq) {
        minDistSq = distSq;
      }
    }

    return minDistSq <= maxDistSq;
  }

  getStartGrid(count: number): StartGridSlot[] {
    const slots: StartGridSlot[] = [];
    const rx = -this.startDir.z;
    const rz = this.startDir.x;

    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / 2);
      const col = i % 2;
      const backDist = 5.5 + row * 6.5 + (col === 1 ? 2.2 : 0);
      const sideOffset = col === 0 ? -3.4 : 3.4;

      slots.push({
        x: this.startPos.x - this.startDir.x * backDist + rx * sideOffset,
        y: 1.1,
        z: this.startPos.z - this.startDir.z * backDist + rz * sideOffset,
        yaw: this.startYaw,
      });
    }

    return slots;
  }

  getWaypoints(): Array<{ x: number; z: number }> {
    return this.waypoints;
  }

  updateLapProgress(actorId: string, x: number, z: number): LapProgressResult {
    let state = this.actorProgress.get(actorId);
    if (!state) {
      state = { lap: 1, nextCheckpoint: 1, finished: false };
      this.actorProgress.set(actorId, state);
    }

    if (state.finished) {
      return { lap: TOTAL_LAPS, finished: true, progress: TOTAL_LAPS };
    }

    const targetCp = this.checkpoints[state.nextCheckpoint];
    const distToNext = Math.hypot(x - targetCp.x, z - targetCp.z);

    if (distToNext <= CHECKPOINT_RADIUS) {
      if (state.nextCheckpoint === 0) {
        if (state.lap >= TOTAL_LAPS) {
          state.finished = true;
          return { lap: TOTAL_LAPS, finished: true, progress: TOTAL_LAPS };
        }
        state.lap += 1;
        state.nextCheckpoint = 1;
      } else {
        state.nextCheckpoint = (state.nextCheckpoint + 1) % NUM_CHECKPOINTS;
      }
    }

    const prevIdx = (state.nextCheckpoint - 1 + NUM_CHECKPOINTS) % NUM_CHECKPOINTS;
    const prevCp = this.checkpoints[prevIdx];
    const nextCp = this.checkpoints[state.nextCheckpoint];
    const segLen = Math.hypot(nextCp.x - prevCp.x, nextCp.z - prevCp.z) || 1;
    const curDist = Math.hypot(x - nextCp.x, z - nextCp.z);
    const subSector = Math.max(0, Math.min(0.99, 1 - curDist / segLen));
    const completedSectors = state.nextCheckpoint === 0 ? NUM_CHECKPOINTS - 1 : state.nextCheckpoint - 1;
    const lapFraction = (completedSectors + subSector) / NUM_CHECKPOINTS;

    return {
      lap: state.lap,
      finished: false,
      progress: state.lap - 1 + lapFraction,
    };
  }

  update(dt: number): void {
    this.animTime += dt;
    for (let i = 0; i < this.powerUps.length; i++) {
      const pu = this.powerUps[i];
      if (pu.active) {
        pu.mesh.rotation.y += dt * 2.2;
        pu.mesh.position.y = 1.35 + Math.sin(this.animTime * 3.2 + i) * 0.25;
      } else {
        pu.respawnTimer -= dt;
        if (pu.respawnTimer <= 0) {
          pu.active = true;
          pu.respawnTimer = 0;
          pu.mesh.visible = true;
        }
      }
    }
  }

  checkPowerUpCollection(x: number, z: number, radius = 2.6): RacePowerUpType | null {
    const rSq = radius * radius;
    for (const pu of this.powerUps) {
      if (!pu.active) continue;
      const dx = x - pu.x;
      const dz = z - pu.z;
      if (dx * dx + dz * dz <= rSq) {
        pu.active = false;
        pu.respawnTimer = RESPAWN_SECONDS;
        pu.mesh.visible = false;
        return pu.type;
      }
    }
    return null;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
    for (const col of this.colliders) {
      col.setEnabled(visible);
    }
  }

  reset(): void {
    this.actorProgress.clear();
    this.animTime = 0;
    for (const pu of this.powerUps) {
      pu.active = true;
      pu.respawnTimer = 0;
      pu.mesh.visible = true;
    }
  }

  destroy(): void {
    for (const body of this.bodies) {
      this.physics.removeVehicleBody(body);
    }
    this.bodies.length = 0;
    this.colliders.length = 0;
    this.powerUps.length = 0;
    this.actorProgress.clear();
    this.group.clear();
    this.scene.remove(this.group);
  }
}
