import * as THREE from 'three';
import { POWERUP_DEFS, POWERUP_TYPES, type PowerUpType } from '@khaai/shared';

interface SpawnedPickup {
  id: number;
  type: PowerUpType;
  x: number;
  z: number;
  mesh: THREE.Group;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

export interface ActivePowerUpEffects {
  shield: number;
  giant_bumper: number;
  heavyweight: number;
  slippery_tyres: number;
}

/**
 * Spawns, animates, and collects arcade power-ups on the arena platform.
 */
export class PowerUpManager {
  private readonly pickups: SpawnedPickup[] = [];
  private readonly serverPickups = new Map<string, THREE.Group>();
  private readonly shockwaves: ShockwaveRing[] = [];
  private nextId = 1;
  private spawnTimer = 3.0;
  private readonly maxPickups = 4;

  private readonly coreGeo = new THREE.OctahedronGeometry(0.85, 0);
  private readonly ringGeo = new THREE.TorusGeometry(1.15, 0.1, 8, 20);
  private readonly waveGeo = new THREE.RingGeometry(0.6, 1.35, 28);

  constructor(private readonly scene: THREE.Scene) {
    this.waveGeo.rotateX(-Math.PI / 2);
  }

  reset(): void {
    for (const p of this.pickups) {
      this.scene.remove(p.mesh);
    }
    this.pickups.length = 0;
    for (const m of this.serverPickups.values()) {
      this.scene.remove(m);
    }
    this.serverPickups.clear();
    for (const w of this.shockwaves) {
      this.scene.remove(w.mesh);
    }
    this.shockwaves.length = 0;
    this.spawnTimer = 2.5;
  }

  syncServerPowerUps(
    items: Array<{ id: string; type: PowerUpType; x: number; z: number }>,
    dt: number
  ): void {
    const activeIds = new Set(items.map((i) => i.id));
    for (const [id, mesh] of this.serverPickups.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.serverPickups.delete(id);
      }
    }
    const now = performance.now() * 0.001;
    for (const item of items) {
      let mesh = this.serverPickups.get(item.id);
      if (!mesh) {
        mesh = this.createPickupMesh(item.type, item.x, item.z);
        this.serverPickups.set(item.id, mesh);
      }
      mesh.rotation.y += dt * 2.1;
      mesh.position.y = 1.25 + Math.sin(now * 3) * 0.25;
    }
  }

  update(dt: number, activeArenaHalfSize: number, canSpawn: boolean): void {
    // Animate existing pickups
    const now = performance.now() * 0.001;
    for (const p of this.pickups) {
      p.mesh.rotation.y += dt * 2.1;
      p.mesh.position.y = 1.25 + Math.sin(now * 3 + p.id) * 0.25;
    }

    // Animate shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.age += dt;
      if (w.age >= w.maxAge) {
        this.scene.remove(w.mesh);
        this.shockwaves.splice(i, 1);
        continue;
      }
      const progress = w.age / w.maxAge;
      const scale = 1 + progress * 11;
      w.mesh.scale.set(scale, 1, scale);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - progress);
    }

    if (!canSpawn) return;

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.pickups.length < this.maxPickups) {
      this.spawnRandom(activeArenaHalfSize);
      this.spawnTimer = 6.5 + Math.random() * 3.0;
    }
  }

  private createPickupMesh(type: PowerUpType, x: number, z: number): THREE.Group {
    const def = POWERUP_DEFS[type];
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: def.color,
      emissive: def.color,
      emissiveIntensity: 0.6,
      flatShading: true,
    });
    const core = new THREE.Mesh(this.coreGeo, mat);
    core.castShadow = true;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.7,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;

    group.add(core, ring);
    group.position.set(x, 1.25, z);
    this.scene.add(group);
    return group;
  }

  private spawnRandom(activeArenaHalfSize: number): void {
    const safeRange = Math.max(6, activeArenaHalfSize - 6);
    const x = (Math.random() * 2 - 1) * safeRange;
    const z = (Math.random() * 2 - 1) * safeRange;
    const type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
    const group = this.createPickupMesh(type, x, z);

    this.pickups.push({
      id: this.nextId++,
      type,
      x,
      z,
      mesh: group,
    });
  }

  checkPickup(x: number, y: number, z: number): PowerUpType | null {
    if (y < -2 || y > 4) return null;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      const dist = Math.hypot(p.x - x, p.z - z);
      if (dist < 2.6) {
        this.scene.remove(p.mesh);
        this.pickups.splice(i, 1);
        return p.type;
      }
    }
    return null;
  }

  spawnShockwave(x: number, z: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xa55eea,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.waveGeo, mat);
    mesh.position.set(x, 0.25, z);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, age: 0, maxAge: 0.48 });
  }
}
