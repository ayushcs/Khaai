import * as THREE from 'three';
import { ARENA_CONFIG } from '@khaai/shared';

interface CloudData {
  angle: number;
  dist: number;
  y: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  angularSpeed: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

/**
 * Builds and animates the 3D floating arena, canyon void, distant mountains,
 * instanced clouds, warm-up edge barriers, and impact sparks.
 */
export class ArenaScene {
  public readonly scene: THREE.Scene;
  private readonly cloudsMesh: THREE.InstancedMesh;
  private readonly cloudData: CloudData[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly platformGroup = new THREE.Group();
  private surfaceMat!: THREE.MeshStandardMaterial;
  private readonly warmupBarriers = new THREE.Group();
  private readonly sparks: SparkParticle[] = [];
  private readonly sparkGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
  private readonly sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd32a });
  private blimpGroup!: THREE.Group;
  private blimpPropeller!: THREE.Group;
  private blimpBannerPivot!: THREE.Group;
  private blimpAngle = 0.4;
  private blimpTime = 0;

  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x6ec6ff);
    this.scene.fog = new THREE.FogExp2(0x9be2ff, 0.0038);

    this.setupLighting();
    this.buildSkyBackdrop();
    this.buildFloatingPlatform();
    this.buildWarmupBarriers();
    this.buildCanyonAndMountains();
    const { mesh, data } = this.buildInstancedClouds();
    this.cloudsMesh = mesh;
    this.cloudData = data;
    this.buildAirBlimp();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xfff5e4, 0x3b2d54, 1.05);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d0, 1.85);
    sun.position.set(38, 62, 28);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 160;
    const d = 42;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x70a1ff, 0.55);
    rim.position.set(-40, 20, -35);
    this.scene.add(rim);
  }

  private buildSkyBackdrop(): void {
    // Stylized gradient sky dome so horizon feels bright and playful
    const skyGeo = new THREE.SphereGeometry(320, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x2f80ed) },
        horizonColor: { value: new THREE.Color(0xa8e6ff) },
        bottomColor: { value: new THREE.Color(0x2b1d3d) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(h, 0.6))
            : mix(horizonColor, bottomColor, pow(-h, 0.45));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(sky);
  }

  private buildFloatingPlatform(): void {
    const size = ARENA_CONFIG.size;
    const thickness = ARENA_CONFIG.thickness;
    const group = this.platformGroup;

    // Main top deck
    const deckGeo = new THREE.BoxGeometry(size, thickness, size);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x3b445b,
      roughness: 0.78,
      metalness: 0.08,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.y = -thickness / 2;
    deck.receiveShadow = true;
    deck.castShadow = true;
    group.add(deck);

    // Canvas-painted arcade arena floor texture (clear hazard border, center ring, grid)
    const floorTex = this.createArenaFloorTexture();
    const surfaceGeo = new THREE.PlaneGeometry(size, size);
    this.surfaceMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.05,
    });
    const surface = new THREE.Mesh(surfaceGeo, this.surfaceMat);
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = 0.015;
    surface.receiveShadow = true;
    group.add(surface);

    // Rocky low-poly floating island underside
    const underGeo = new THREE.ConeGeometry(size * 0.68, 22, 8);
    const underMat = new THREE.MeshStandardMaterial({
      color: 0x5c4738,
      roughness: 0.95,
      flatShading: true,
    });
    const under = new THREE.Mesh(underGeo, underMat);
    under.rotation.x = Math.PI;
    under.rotation.y = Math.PI / 8;
    under.position.y = -thickness - 11;
    group.add(under);

    // Decorative corner beacons (placed slightly outside corners so they never block falling)
    const half = size / 2;
    const pylonGeo = new THREE.CylinderGeometry(0.45, 0.7, 3.8, 6);
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x2f3640,
      roughness: 0.6,
      flatShading: true,
    });
    const orbGeo = new THREE.OctahedronGeometry(0.65, 0);
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0xffd32a,
      emissive: 0xff9f1a,
      emissiveIntensity: 0.9,
      flatShading: true,
    });

    const corners = [
      [-half - 0.9, -half - 0.9],
      [half + 0.9, -half - 0.9],
      [-half - 0.9, half + 0.9],
      [half + 0.9, half + 0.9],
    ];

    for (const [cx, cz] of corners) {
      const pylon = new THREE.Mesh(pylonGeo, pylonMat);
      pylon.position.set(cx, 0.4, cz);
      pylon.castShadow = true;
      group.add(pylon);

      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(cx, 2.9, cz);
      group.add(orb);
    }

    this.scene.add(group);
  }

  private createArenaFloorTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;

    // Base asphalt/concrete tone
    ctx.fillStyle = '#47526d';
    ctx.fillRect(0, 0, 1024, 1024);

    // Subtle tile grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 3;
    const step = 1024 / 12;
    for (let i = 0; i <= 12; i++) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 1024);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(1024, p);
      ctx.stroke();
    }

    // Center battle ring
    ctx.strokeStyle = 'rgba(255, 211, 42, 0.55)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(512, 512, 165, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(512, 512, 55, 0, Math.PI * 2);
    ctx.stroke();

    // Outer danger hazard border (visible warning near edge)
    const border = 44;
    ctx.save();
    ctx.strokeStyle = '#ff4757';
    ctx.lineWidth = border;
    ctx.strokeRect(border / 2, border / 2, 1024 - border, 1024 - border);

    // Yellow diagonal hazard stripes along the border
    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 18;
    ctx.setLineDash([28, 28]);
    ctx.strokeRect(border / 2, border / 2, 1024 - border, 1024 - border);
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  private buildWarmupBarriers(): void {
    const half = ARENA_CONFIG.size / 2;
    const h = 8.5;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x00d2d3,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    });

    const sides: Array<[number, number, number, number]> = [
      [0, -half, ARENA_CONFIG.size, 0],
      [0, half, ARENA_CONFIG.size, 0],
      [-half, 0, ARENA_CONFIG.size, Math.PI / 2],
      [half, 0, ARENA_CONFIG.size, Math.PI / 2],
    ];

    for (const [x, z, len, rotY] of sides) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, h), mat);
      mesh.position.set(x, h * 0.5, z);
      mesh.rotation.y = rotY;
      this.warmupBarriers.add(mesh);
    }
    this.scene.add(this.warmupBarriers);
  }

  setPlatformVisible(visible: boolean): void {
    this.platformGroup.visible = visible;
  }

  setWarmupBarriersVisible(visible: boolean): void {
    this.warmupBarriers.visible = visible;
  }

  setArenaScale(scale: number): void {
    this.platformGroup.scale.set(scale, 1, scale);
  }

  setFloorTint(hex: number): void {
    this.surfaceMat.color.setHex(hex);
  }

  spawnImpactSparks(x: number, y: number, z: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 10;
      this.sparks.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 4 + Math.random() * 7,
        vz: Math.sin(angle) * spd,
        life: 0.35 + Math.random() * 0.2,
      });
    }
  }

  private buildCanyonAndMountains(): void {
    // Deep canyon floor far below the platform
    const abyssGeo = new THREE.CircleGeometry(280, 32);
    const abyssMat = new THREE.MeshStandardMaterial({
      color: 0x261a36,
      roughness: 1,
    });
    const abyss = new THREE.Mesh(abyssGeo, abyssMat);
    abyss.rotation.x = -Math.PI / 2;
    abyss.position.y = -95;
    this.scene.add(abyss);

    // Instanced distant mountains & canyon spires around the void
    const peakCount = 36;
    const peakGeo = new THREE.ConeGeometry(1, 1, 6);
    const peakMat = new THREE.MeshStandardMaterial({
      color: 0xd97b59,
      roughness: 0.9,
      flatShading: true,
    });
    const peaks = new THREE.InstancedMesh(peakGeo, peakMat, peakCount);
    const color = new THREE.Color();

    for (let i = 0; i < peakCount; i++) {
      const angle = (i / peakCount) * Math.PI * 2 + (i % 3) * 0.08;
      // Keep canyon walls well clear of both the 60x60 arena and long Stunt Rush courses
      const dist = 195 + (i % 4) * 32;
      const height = 75 + (i % 5) * 26;
      const radius = 26 + (i % 3) * 10;

      this.dummy.position.set(
        Math.cos(angle) * dist,
        -95 + height / 2,
        Math.sin(angle) * dist
      );
      this.dummy.rotation.set(0, angle * 2, 0);
      this.dummy.scale.set(radius, height, radius);
      this.dummy.updateMatrix();
      peaks.setMatrixAt(i, this.dummy.matrix);

      // Vary terracotta / warm canyon / purple-shadow hues
      color.setHSL(0.04 + (i % 4) * 0.02, 0.52, 0.42 + (i % 3) * 0.07);
      peaks.setColorAt(i, color);
    }
    peaks.instanceMatrix.needsUpdate = true;
    if (peaks.instanceColor) peaks.instanceColor.needsUpdate = true;
    this.scene.add(peaks);
  }

  private buildInstancedClouds(): { mesh: THREE.InstancedMesh; data: CloudData[] } {
    const count = 40;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      flatShading: true,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const data: CloudData[] = [];

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      // Keep clouds strictly outside the 60x60 arena (half-diagonal ~42.4)
      const dist = 75 + Math.random() * 135;
      const item: CloudData = {
        angle,
        dist,
        y: -26 + Math.random() * 68,
        scaleX: 10 + Math.random() * 14,
        scaleY: 2.8 + Math.random() * 3.5,
        scaleZ: 7 + Math.random() * 10,
        angularSpeed: (0.6 + Math.random() * 1.1) / dist,
      };
      data.push(item);

      this.dummy.position.set(
        Math.cos(item.angle) * item.dist,
        item.y,
        Math.sin(item.angle) * item.dist
      );
      this.dummy.rotation.set(0, -item.angle, 0);
      this.dummy.scale.set(item.scaleX, item.scaleY, item.scaleZ);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(mesh);

    return { mesh, data };
  }

  private buildAirBlimp(): void {
    const group = new THREE.Group();

    // Main airship hull (elongated along local +Z)
    const hullGeo = new THREE.SphereGeometry(1, 24, 16);
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.45,
      metalness: 0.08,
    });
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.scale.set(4.2, 4.2, 11.5);
    hull.castShadow = true;
    group.add(hull);

    // Accent racing stripe ring around the hull
    const stripeGeo = new THREE.CylinderGeometry(4.26, 4.26, 2.2, 24, 1, true);
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xff6b35,
      roughness: 0.5,
      side: THREE.DoubleSide,
    });
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.rotation.x = Math.PI / 2;
    stripe.position.z = 1.8;
    group.add(stripe);

    // Nose cone accent
    const noseGeo = new THREE.ConeGeometry(1.4, 2.4, 16);
    const nose = new THREE.Mesh(noseGeo, stripeMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 11.2;
    group.add(nose);

    // Tail fins (vertical & horizontal)
    const finMat = new THREE.MeshStandardMaterial({ color: 0xff6b35, roughness: 0.55 });
    const vFinGeo = new THREE.BoxGeometry(0.28, 5.8, 3.6);
    const vFin = new THREE.Mesh(vFinGeo, finMat);
    vFin.position.set(0, 0, -9.2);
    group.add(vFin);

    const hFinGeo = new THREE.BoxGeometry(6.2, 0.28, 3.4);
    const hFin = new THREE.Mesh(hFinGeo, finMat);
    hFin.position.set(0, 0, -9.2);
    group.add(hFin);

    // Gondola cabin underneath the hull
    const gondolaGeo = new THREE.BoxGeometry(2.2, 1.5, 5.2);
    const gondolaMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.2 });
    const gondola = new THREE.Mesh(gondolaGeo, gondolaMat);
    gondola.position.set(0, -4.4, 0.5);
    group.add(gondola);

    // Rear propeller
    const propGroup = new THREE.Group();
    propGroup.position.set(0, 0, -11.6);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.4, metalness: 0.3 });
    const bladeGeo = new THREE.BoxGeometry(3.4, 0.36, 0.14);
    const blade1 = new THREE.Mesh(bladeGeo, bladeMat);
    const blade2 = new THREE.Mesh(bladeGeo, bladeMat);
    blade2.rotation.z = Math.PI / 2;
    propGroup.add(blade1, blade2);
    group.add(propGroup);
    this.blimpPropeller = propGroup;

    // Dropped banner hanging underneath the blimp, facing inward toward the arena
    const bannerPivot = new THREE.Group();
    bannerPivot.position.set(0, -5.2, 0);

    const ropeMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const ropeGeo = new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6);
    const frontRope = new THREE.Mesh(ropeGeo, ropeMat);
    frontRope.position.set(0, -1.7, 6.2);
    const backRope = new THREE.Mesh(ropeGeo, ropeMat);
    backRope.position.set(0, -1.7, -6.2);
    bannerPivot.add(frontRope, backRope);

    const crossbarGeo = new THREE.CylinderGeometry(0.14, 0.14, 16.6, 8);
    const crossbarMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
    const crossbar = new THREE.Mesh(crossbarGeo, crossbarMat);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(0, -3.4, 0);
    bannerPivot.add(crossbar);

    const bannerWidth = 16;
    const bannerHeight = 8.5;
    const bannerGeo = new THREE.PlaneGeometry(bannerWidth, bannerHeight);
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      roughness: 0.65,
      metalness: 0.04,
      emissive: new THREE.Color(0x222222),
    });

    const texLoader = new THREE.TextureLoader();
    texLoader.load(`${import.meta.env.BASE_URL}images/createrBanner.jpeg`, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      bannerMat.map = tex;
      bannerMat.emissiveMap = tex;
      bannerMat.emissive.setHex(0x3a3a3a);
      bannerMat.needsUpdate = true;
      const img = tex.image as { width?: number; height?: number } | undefined;
      if (img?.width && img?.height) {
        const aspect = img.width / img.height;
        bannerMesh.scale.set(1, (bannerWidth / aspect) / bannerHeight, 1);
      }
    });

    const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
    // Rotate -90 deg so the front face (+Z) points inward (-X) toward the arena (not mirrored)
    bannerMesh.rotation.y = -Math.PI / 2;
    bannerMesh.position.set(0, -3.4 - bannerHeight / 2, 0);
    bannerPivot.add(bannerMesh);

    group.add(bannerPivot);
    this.blimpBannerPivot = bannerPivot;

    this.blimpGroup = group;
    this.scene.add(group);
  }

  update(dt: number): void {
    // Gently orbit clouds around the canyon, never intersecting the arena
    for (let i = 0; i < this.cloudData.length; i++) {
      const c = this.cloudData[i];
      c.angle += c.angularSpeed * dt;

      this.dummy.position.set(
        Math.cos(c.angle) * c.dist,
        c.y,
        Math.sin(c.angle) * c.dist
      );
      this.dummy.rotation.set(0, -c.angle, 0);
      this.dummy.scale.set(c.scaleX, c.scaleY, c.scaleZ);
      this.dummy.updateMatrix();
      this.cloudsMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.cloudsMesh.instanceMatrix.needsUpdate = true;

    // Orbit the sky air blimp and sway its dropped creator banner
    this.blimpTime += dt;
    this.blimpAngle += 0.11 * dt;
    const blimpRadius = 56;
    const bx = Math.cos(this.blimpAngle) * blimpRadius;
    const bz = Math.sin(this.blimpAngle) * blimpRadius;
    const by = 32 + Math.sin(this.blimpTime * 0.9) * 1.1;
    this.blimpGroup.position.set(bx, by, bz);
    // Orient local +Z along the orbit tangent (-sin, cos)
    this.blimpGroup.rotation.y = Math.atan2(-Math.sin(this.blimpAngle), Math.cos(this.blimpAngle));
    this.blimpPropeller.rotation.z += dt * 16;
    this.blimpBannerPivot.rotation.z = Math.sin(this.blimpTime * 2.1) * 0.06;
    this.blimpBannerPivot.rotation.x = Math.cos(this.blimpTime * 1.5) * 0.03;

    // Update impact sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy -= 24 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.scale.setScalar(Math.max(0.1, s.life * 2.5));
    }
  }
}
