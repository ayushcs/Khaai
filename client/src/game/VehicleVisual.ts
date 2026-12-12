import * as THREE from 'three';
import type { VehicleConfig } from '@khaai/shared';
import type { AssetLoader } from '../assets/AssetLoader.js';

/**
 * Visual representation of a vehicle. Renders an instant procedural toy-like
 * mesh and swaps in a Kenney/custom GLB model when modelUrl is configured.
 */
export class VehicleVisual {
  public readonly root = new THREE.Group();
  private readonly bodyTiltGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly wheels: THREE.Object3D[] = [];
  private readonly frontSteerPivots: THREE.Object3D[] = [];
  private readonly nitroFlames: THREE.Mesh[] = [];
  private readonly driftPuffs: THREE.Mesh[] = [];
  private readonly shieldBubble: THREE.Mesh;
  private readonly auraRing: THREE.Mesh;
  private wheelSpinAngle = 0;
  private isGlbLoaded = false;
  public readonly ready: Promise<void>;

  constructor(
    private readonly config: VehicleConfig,
    assetLoader?: AssetLoader,
    label?: string,
    isPlayer = false
  ) {
    this.root.add(this.bodyTiltGroup);
    this.bodyTiltGroup.add(this.modelSlot);

    this.buildNitroFlames();
    this.buildDriftPuffs();

    // Power-up visual indicators
    const maxDim = Math.max(config.dimensions.width, config.dimensions.length) * 0.65;
    this.shieldBubble = new THREE.Mesh(
      new THREE.SphereGeometry(maxDim, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0x00d2d3,
        transparent: true,
        opacity: 0.28,
        wireframe: true,
      })
    );
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);

    const ringGeo = new THREE.RingGeometry(maxDim * 0.85, maxDim * 1.05, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.auraRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff6b81,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
      })
    );
    this.auraRing.position.y = -config.dimensions.height * 0.42;
    this.auraRing.visible = false;
    this.root.add(this.auraRing);

    if (label) {
      this.root.add(this.createNameplate(label, isPlayer));
    }

    if (config.modelUrl && assetLoader) {
      this.ready = assetLoader
        .loadModel(config.modelUrl)
        .then((gltfGroup) => {
          this.fitAndAttachGlb(gltfGroup);
        })
        .catch(() => {
          this.buildProceduralMesh();
        });
    } else {
      this.buildProceduralMesh();
      this.ready = Promise.resolve();
    }
  }

  private fitAndAttachGlb(gltfGroup: THREE.Group): void {
    const box = new THREE.Box3().setFromObject(gltfGroup);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    if (size.x > 0 && size.y > 0 && size.z > 0) {
      const target = this.config.dimensions;
      const scale = Math.min(
        target.width / size.x,
        target.length / size.z
      ) * 1.05;

      gltfGroup.scale.setScalar(scale);

      // Recompute bounds after scaling and align bottom to -target.height / 2
      const scaledBox = new THREE.Box3().setFromObject(gltfGroup);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);

      gltfGroup.position.x -= scaledCenter.x;
      gltfGroup.position.z -= scaledCenter.z;
      gltfGroup.position.y -= scaledBox.min.y + target.height * 0.5;
    }

    this.modelSlot.clear();
    this.wheels.length = 0;
    this.frontSteerPivots.length = 0;
    this.applyClassCustomization(gltfGroup);
    this.modelSlot.add(gltfGroup);
    this.isGlbLoaded = true;
  }

  private applyClassCustomization(gltfGroup: THREE.Group): void {
    const id = this.config.id;
    const isCustomRace = id === 'hyper_gt' || id === 'drift_coupe' || id === 'rally_turbo';
    if (!isCustomRace) return;

    const tintColor = new THREE.Color(this.config.primaryColor);
    gltfGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const name = obj.name.toLowerCase();
      if (name.includes('wheel') || name.includes('tire') || name.includes('glass') || name.includes('window')) {
        return;
      }
      const orig = obj.material;
      if (orig instanceof THREE.MeshStandardMaterial) {
        const mat = orig.clone();
        mat.color.lerp(tintColor, 0.72);
        mat.metalness = Math.max(mat.metalness, id === 'hyper_gt' ? 0.55 : 0.35);
        mat.roughness = Math.min(mat.roughness, 0.35);
        obj.material = mat;
      }
    });

    const accentMat = new THREE.MeshStandardMaterial({
      color: this.config.accentColor,
      roughness: 0.3,
      metalness: 0.4,
      emissive: new THREE.Color(this.config.accentColor),
      emissiveIntensity: 0.25,
    });
    const { width, height, length } = this.config.dimensions;

    if (id === 'hyper_gt') {
      // Wide GT rear wing + side skirts
      const wing = new THREE.Mesh(new THREE.BoxGeometry(width * 1.08, 0.1, 0.48), accentMat);
      wing.position.set(0, height * 0.56, -length * 0.45);
      const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.22), accentMat);
      strutL.position.set(-width * 0.28, height * 0.38, -length * 0.45);
      const strutR = strutL.clone();
      strutR.position.x = width * 0.28;
      this.modelSlot.add(wing, strutL, strutR);
    } else if (id === 'drift_coupe') {
      // High-angle drift wing + neon underglow bar
      const wing = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.08, 0.38), accentMat);
      wing.position.set(0, height * 0.62, -length * 0.44);
      wing.rotation.x = 0.22;
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(width * 0.85, 0.06, length * 0.75),
        new THREE.MeshBasicMaterial({ color: this.config.accentColor, transparent: true, opacity: 0.7 })
      );
      glow.position.set(0, -height * 0.45, 0);
      this.modelSlot.add(wing, glow);
    } else if (id === 'rally_turbo') {
      // Roof air scoop + rally spotlight pod
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.65), accentMat);
      scoop.position.set(0, height * 0.54, 0.1);
      const pod = new THREE.Mesh(new THREE.BoxGeometry(width * 0.55, 0.16, 0.22), accentMat);
      pod.position.set(0, height * 0.12, length * 0.46);
      this.modelSlot.add(scoop, pod);
    }
  }

  private createNameplate(label: string, isPlayer: boolean): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = isPlayer ? 'rgba(255, 211, 42, 0.92)' : 'rgba(15, 18, 30, 0.82)';
    ctx.beginPath();
    ctx.roundRect(12, 10, 232, 44, 16);
    ctx.fill();

    ctx.lineWidth = 3;
    ctx.strokeStyle = isPlayer ? '#ff4757' : 'rgba(255, 255, 255, 0.4)';
    ctx.stroke();

    ctx.font = 'bold 26px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isPlayer ? '#1e272e' : '#ffffff';
    ctx.fillText(label, 128, 33);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(0, this.config.dimensions.height + 1.15, 0);
    sprite.scale.set(3.2, 0.8, 1);
    sprite.renderOrder = 10;
    return sprite;
  }

  private buildNitroFlames(): void {
    const { length, height } = this.config.dimensions;
    const flameGeo = new THREE.ConeGeometry(0.18, 0.9, 6);
    flameGeo.rotateX(-Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9f1a });
    for (const side of [-0.35, 0.35]) {
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(side, -height * 0.12, -length / 2 - 0.38);
      flame.visible = false;
      this.bodyTiltGroup.add(flame);
      this.nitroFlames.push(flame);
    }
  }

  private buildDriftPuffs(): void {
    const { width, height, length } = this.config.dimensions;
    const puffGeo = new THREE.DodecahedronGeometry(0.24, 0);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xf1f2f6,
      transparent: true,
      opacity: 0.65,
    });
    for (const side of [-1, 1]) {
      const puff = new THREE.Mesh(puffGeo, puffMat);
      puff.position.set(side * (width * 0.42), -height * 0.36, -length * 0.36);
      puff.visible = false;
      this.bodyTiltGroup.add(puff);
      this.driftPuffs.push(puff);
    }
  }

  private buildProceduralMesh(): void {
    const { width, height, length } = this.config.dimensions;
    const primaryMat = new THREE.MeshStandardMaterial({
      color: this.config.primaryColor,
      roughness: 0.42,
      metalness: 0.15,
      flatShading: true,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: this.config.accentColor,
      roughness: 0.45,
      metalness: 0.2,
      flatShading: true,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e272e,
      roughness: 0.75,
      flatShading: true,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x9be2ff,
      roughness: 0.15,
      metalness: 0.4,
      flatShading: true,
    });

    const bodyHeight = height * 0.56;
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, bodyHeight, length), primaryMat);
    body.position.y = bodyHeight * 0.5 - 0.12;
    body.castShadow = true;
    body.receiveShadow = true;
    this.modelSlot.add(body);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.82, height * 0.46, length * 0.54),
      primaryMat
    );
    cabin.position.set(0, bodyHeight + height * 0.14, -length * 0.08);
    cabin.castShadow = true;
    this.modelSlot.add(cabin);

    const wind = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.74, height * 0.34, length * 0.56),
      glassMat
    );
    wind.position.set(0, bodyHeight + height * 0.14, -length * 0.08);
    this.modelSlot.add(wind);

    const wr = this.config.wheelRadius;
    const ww = this.config.wheelWidth;
    const wheelGeo = new THREE.CylinderGeometry(wr, wr, ww, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(wr * 0.5, wr * 0.5, ww + 0.02, 8);
    hubGeo.rotateZ(Math.PI / 2);

    const axleX = width * 0.5 + ww * 0.22;
    const axleY = -height * 0.28;
    const frontZ = length * 0.33;
    const rearZ = -length * 0.33;

    const wheelPositions: Array<[number, number, number, boolean]> = [
      [-axleX, axleY, frontZ, true],
      [axleX, axleY, frontZ, true],
      [-axleX, axleY, rearZ, false],
      [axleX, axleY, rearZ, false],
    ];

    for (const [wx, wy, wz, isFront] of wheelPositions) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, wy, wz);
      const wheelGroup = new THREE.Group();
      const tire = new THREE.Mesh(wheelGeo, darkMat);
      tire.castShadow = true;
      const hub = new THREE.Mesh(hubGeo, accentMat);
      wheelGroup.add(tire, hub);
      steerPivot.add(wheelGroup);
      this.modelSlot.add(steerPivot);
      this.wheels.push(wheelGroup);
      if (isFront) this.frontSteerPivots.push(steerPivot);
    }
  }

  update(
    dt: number,
    forwardSpeed: number,
    steerInput: number,
    nitroActive: boolean,
    isDrifting: boolean,
    isBraking: boolean,
    hasShield = false,
    auraColor: number | null = null
  ): void {
    this.shieldBubble.visible = hasShield;
    if (hasShield) {
      this.shieldBubble.rotation.y += dt * 1.5;
    }
    this.auraRing.visible = auraColor !== null;
    if (auraColor !== null) {
      (this.auraRing.material as THREE.MeshBasicMaterial).color.setHex(auraColor);
    }
    if (!this.isGlbLoaded) {
      this.wheelSpinAngle += (forwardSpeed / Math.max(0.2, this.config.wheelRadius)) * dt;
      for (const w of this.wheels) {
        w.rotation.x = this.wheelSpinAngle;
      }

      const targetSteer = steerInput * 0.42;
      for (const pivot of this.frontSteerPivots) {
        pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, targetSteer, Math.min(1, dt * 14));
      }
    }

    // Arcade body roll & pitch lean when steering, drifting, or braking
    const speedFactor = THREE.MathUtils.clamp(forwardSpeed / 20, 0, 1);
    const targetRoll = -steerInput * (isDrifting ? 0.14 : 0.08) * speedFactor;
    const targetPitch = isBraking ? 0.07 : nitroActive ? -0.06 : 0;
    this.bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(
      this.bodyTiltGroup.rotation.z,
      targetRoll,
      Math.min(1, dt * 10)
    );
    this.bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(
      this.bodyTiltGroup.rotation.x,
      targetPitch,
      Math.min(1, dt * 10)
    );

    // Nitro exhaust flames
    const pulse = 0.8 + Math.random() * 0.5;
    for (const flame of this.nitroFlames) {
      flame.visible = nitroActive;
      if (nitroActive) {
        flame.scale.set(1, 1, pulse);
      }
    }

    // Drift tire smoke puffs
    for (const puff of this.driftPuffs) {
      puff.visible = isDrifting;
      if (isDrifting) {
        const s = 0.7 + Math.random() * 0.8;
        puff.scale.set(s, s, s);
      }
    }
  }
}
