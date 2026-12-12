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
    this.buildTrackWallsPostersAndScenery();
    this.buildStartFinishArch();
    this.buildPowerUps();
  }

  getCenterlinePoints(): Array<{ x: number; z: number }> {
    return this.centerline.map((p) => ({ x: p.x, z: p.z }));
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
    const n = this.centerline.length;
    const hw = this.halfWidth;
    const grassOuter = hw + 8.5; // 8.5 units of grass on BOTH sides of the asphalt

    // Build grass shoulder ribbons on both sides of the track (not an open flat field!)
    const grassPositions: number[] = [];
    const grassColors: number[] = [];
    const grassIndices: number[] = [];

    for (let i = 0; i <= n; i++) {
      const pt = this.centerline[i % n];
      const rx = -pt.tz;
      const rz = pt.tx;

      // Left grass: [-grassOuter, -hw], Right grass: [+hw, +grassOuter]
      grassPositions.push(pt.x - rx * grassOuter, -0.02, pt.z - rz * grassOuter);
      grassPositions.push(pt.x - rx * hw, -0.02, pt.z - rz * hw);
      grassPositions.push(pt.x + rx * hw, -0.02, pt.z + rz * hw);
      grassPositions.push(pt.x + rx * grassOuter, -0.02, pt.z + rz * grassOuter);

      const stripe = Math.floor(i / 2) % 2 === 0;
      const gR = stripe ? 0.16 : 0.2;
      const gG = stripe ? 0.54 : 0.62;
      const gB = stripe ? 0.28 : 0.33;
      for (let k = 0; k < 4; k++) {
        grassColors.push(gR, gG, gB);
      }
    }

    for (let i = 0; i < n; i++) {
      const b = i * 4;
      const nb = (i + 1) * 4;
      // Left grass strip
      grassIndices.push(b + 0, nb + 0, b + 1, b + 1, nb + 0, nb + 1);
      // Right grass strip
      grassIndices.push(b + 2, nb + 2, b + 3, b + 3, nb + 2, nb + 3);
    }

    const grassGeo = new THREE.BufferGeometry();
    grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(grassPositions, 3));
    grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(grassColors, 3));
    grassGeo.setIndex(grassIndices);
    grassGeo.computeVertexNormals();
    const grassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const grassMesh = new THREE.Mesh(grassGeo, grassMat);
    grassMesh.receiveShadow = true;
    this.group.add(grassMesh);

    // Elevated deck underside slab beneath the track corridor
    const deckPositions: number[] = [];
    const deckIndices: number[] = [];
    for (let i = 0; i <= n; i++) {
      const pt = this.centerline[i % n];
      const rx = -pt.tz;
      const rz = pt.tx;
      deckPositions.push(pt.x - rx * (grassOuter + 0.6), -1.2, pt.z - rz * (grassOuter + 0.6));
      deckPositions.push(pt.x + rx * (grassOuter + 0.6), -1.2, pt.z + rz * (grassOuter + 0.6));
    }
    for (let i = 0; i < n; i++) {
      const b = i * 2;
      const nb = (i + 1) * 2;
      deckIndices.push(b, b + 1, nb, b + 1, nb + 1, nb);
    }
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPositions, 3));
    deckGeo.setIndex(deckIndices);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(
      deckGeo,
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8, side: THREE.DoubleSide })
    );
    this.group.add(deckMesh);

    // Single seamless flat ground collider so vehicles never snag on track seams
    const groundBody = this.physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1.0, 0)
    );
    const groundCol = this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(120, 1.0, 95)
        .setFriction(0.15)
        .setRestitution(0.2),
      groundBody
    );
    this.bodies.push(groundBody);
    this.colliders.push(groundCol);
  }

  private buildTrackWallsPostersAndScenery(): void {
    const n = this.centerline.length;
    const wallDist = this.halfWidth + 8.5;
    const wallHeight = 10.0;
    const pillarHeight = 14.5;

    const glassWallMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.2,
      roughness: 0.1,
      metalness: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.45,
      metalness: 0.6,
    });
    const capMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });

    // Creator poster material (createrBanner.jpeg)
    const posterTex = new THREE.TextureLoader().load(
      `${import.meta.env.BASE_URL}images/createrBanner.jpeg`,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
      }
    );
    const posterMat = new THREE.MeshStandardMaterial({
      map: posterTex,
      roughness: 0.5,
      emissive: new THREE.Color(0x222222),
      emissiveMap: posterTex,
      side: THREE.DoubleSide,
    });

    const pillarGeo = new THREE.BoxGeometry(1.1, pillarHeight, 1.1);
    const capGeo = new THREE.BoxGeometry(1.35, 0.6, 1.35);
    const posterGeo = new THREE.PlaneGeometry(9.5, 5.2);

    // Build inner & outer transparent walls + physics colliders + tall pillars + posters
    const step = 3;
    for (let i = 0; i < n; i += step) {
      const p1 = this.centerline[i];
      const p2 = this.centerline[(i + step) % n];

      for (const side of [-1, 1] as const) {
        const rx1 = -p1.tz;
        const rz1 = p1.tx;
        const rx2 = -p2.tz;
        const rz2 = p2.tx;

        const x1 = p1.x + rx1 * wallDist * side;
        const z1 = p1.z + rz1 * wallDist * side;
        const x2 = p2.x + rx2 * wallDist * side;
        const z2 = p2.z + rz2 * wallDist * side;

        const mx = (x1 + x2) * 0.5;
        const mz = (z1 + z2) * 0.5;
        const segLen = Math.hypot(x2 - x1, z2 - z1) + 0.6;
        const yaw = Math.atan2(x2 - x1, z2 - z1);

        // Physics wall collider
        const wallBody = this.physics.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(mx, wallHeight * 0.5 - 0.5, mz)
            .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) })
        );
        const wallCol = this.physics.world.createCollider(
          RAPIER.ColliderDesc.cuboid(0.45, wallHeight * 0.5, segLen * 0.5)
            .setRestitution(0.65)
            .setFriction(0.05),
          wallBody
        );
        this.bodies.push(wallBody);
        this.colliders.push(wallCol);

        // Mostly transparent glass barrier wall
        const wallMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(segLen, wallHeight),
          glassWallMat
        );
        wallMesh.position.set(mx, wallHeight * 0.5, mz);
        wallMesh.rotation.y = yaw + Math.PI * 0.5;
        this.group.add(wallMesh);

        // Low red/white safety rail at base
        const baseRail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, segLen), railMat);
        baseRail.position.set(mx, 0.45, mz);
        baseRail.rotation.y = yaw;
        this.group.add(baseRail);

        // Very high pillars every 2 steps (6 centerline samples)
        if ((i / step) % 2 === 0) {
          const pillar = new THREE.Mesh(pillarGeo, pillarMat);
          pillar.position.set(x1, pillarHeight * 0.5 - 0.8, z1);
          pillar.castShadow = true;
          this.group.add(pillar);

          const cap = new THREE.Mesh(capGeo, capMat);
          cap.position.set(x1, pillarHeight - 0.6, z1);
          this.group.add(cap);
        }

        // Creator poster mounted on outer wall every 12 samples
        if (side === 1 && i % 12 === 0) {
          const poster = new THREE.Mesh(posterGeo, posterMat);
          poster.position.set(mx - rx1 * 0.55, 4.6, mz - rz1 * 0.55);
          poster.rotation.y = yaw + Math.PI * 0.5;
          this.group.add(poster);
        }
      }

      // Trackside scenery every few segments so the circuit feels alive
      if (i % 18 === 6) {
        this.addGrandstand(p1, wallDist + 4.5);
      }
      if (i % 9 === 3) {
        this.addGrassTree(p1, this.halfWidth + 5.2, i % 2 === 0 ? 1 : -1);
      }
      if (i > 0 && i % 30 === 0) {
        this.addOverheadGantry(p1);
      }
    }
  }

  private addGrandstand(pt: { x: number; z: number; tx: number; tz: number }, dist: number): void {
    const rx = -pt.tz;
    const rz = pt.tx;
    const yaw = Math.atan2(pt.tx, pt.tz);
    const stand = new THREE.Group();
    const tierMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.4 });
    for (let t = 0; t < 3; t++) {
      const tier = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2 + t * 1.1, 14), tierMat);
      tier.position.set(t * 2.2, (1.2 + t * 1.1) * 0.5, 0);
      stand.add(tier);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.35, 14.8), roofMat);
    roof.position.set(2.2, 6.2, 0);
    stand.add(roof);
    stand.position.set(pt.x + rx * dist, 0, pt.z + rz * dist);
    stand.rotation.y = yaw;
    this.group.add(stand);
  }

  private addGrassTree(pt: { x: number; z: number; tx: number; tz: number }, dist: number, side: 1 | -1): void {
    const rx = -pt.tz;
    const rz = pt.tx;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.4, 2.2, 6),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 })
    );
    trunk.position.y = 1.1;
    const crown = new THREE.Mesh(
      new THREE.ConeGeometry(1.7, 3.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85, flatShading: true })
    );
    crown.position.y = 3.6;
    tree.add(trunk, crown);
    tree.position.set(pt.x + rx * dist * side, 0, pt.z + rz * dist * side);
    this.group.add(tree);
  }

  private addOverheadGantry(pt: { x: number; z: number; tx: number; tz: number }): void {
    const yaw = Math.atan2(pt.tx, pt.tz);
    const gantry = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.4 });
    const neonMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const span = this.halfWidth * 2 + 2;
    const postGeo = new THREE.BoxGeometry(0.7, 8.5, 0.7);
    const leftPost = new THREE.Mesh(postGeo, postMat);
    leftPost.position.set(-span * 0.5, 4.25, 0);
    const rightPost = new THREE.Mesh(postGeo, postMat);
    rightPost.position.set(span * 0.5, 4.25, 0);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 1.4, 1.1, 0.9), postMat);
    beam.position.set(0, 8.2, 0);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(span * 0.85, 0.35, 1.0), neonMat);
    strip.position.set(0, 8.2, 0);
    gantry.add(leftPost, rightPost, beam, strip);
    gantry.position.set(pt.x, 0, pt.z);
    gantry.rotation.y = yaw;
    this.group.add(gantry);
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

  private getNearestSampleIndex(x: number, z: number): number {
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < this.centerline.length; i++) {
      const dx = x - this.centerline[i].x;
      const dz = z - this.centerline[i].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    return bestIdx;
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

    const n = this.centerline.length;
    const nearestIdx = this.getNearestSampleIndex(x, z);
    const sector = Math.floor((nearestIdx / n) * NUM_CHECKPOINTS) % NUM_CHECKPOINTS;

    // Advance sequential checkpoint when racer enters the target sector (cannot miss even on grass)
    if (sector === state.nextCheckpoint) {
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

    // Smooth track fraction [0, 1) that handles start/finish wrap-around cleanly
    let lapFraction = nearestIdx / n;
    if (state.nextCheckpoint === 1 && lapFraction > 0.85) {
      lapFraction = 0;
    } else if (state.nextCheckpoint === 0 && lapFraction < 0.15) {
      lapFraction = 0.99;
    }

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
