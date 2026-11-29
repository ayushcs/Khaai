import * as THREE from 'three';

/**
 * Smooth third-person arcade chase camera with speed-based pull-back,
 * impact shake, falling observation, and spectator orbit mode.
 */
export class ChaseCamera {
  public readonly camera: THREE.PerspectiveCamera;
  private readonly currentPos = new THREE.Vector3(0, 8, -14);
  private readonly currentLookAt = new THREE.Vector3(0, 1, 0);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private sensitivity = 1.0;
  private shakeIntensity = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.3, 550);
    this.camera.position.copy(this.currentPos);
  }

  setSensitivity(value: number): void {
    this.sensitivity = THREE.MathUtils.clamp(value, 0.4, 2.0);
  }

  addShake(amount: number): void {
    this.shakeIntensity = Math.min(1.4, Math.max(this.shakeIntensity, amount));
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  snapTo(targetPos: THREE.Vector3, targetQuat: THREE.Quaternion): void {
    this.forward.set(0, 0, 1).applyQuaternion(targetQuat);
    this.forward.y = 0;
    if (this.forward.lengthSq() > 0.0001) this.forward.normalize();

    this.currentPos.copy(targetPos).addScaledVector(this.forward, -10.5);
    this.currentPos.y += 5.2;

    this.currentLookAt.copy(targetPos).addScaledVector(this.forward, 4.0);
    this.currentLookAt.y += 1.0;

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
  }

  update(
    dt: number,
    targetPos: THREE.Vector3,
    targetQuat: THREE.Quaternion,
    speed: number,
    isFalling: boolean
  ): void {
    this.forward.set(0, 0, 1).applyQuaternion(targetQuat);
    this.forward.y = 0;
    if (this.forward.lengthSq() > 0.0001) this.forward.normalize();

    const speedRatio = THREE.MathUtils.clamp(speed / 30, 0, 1.2);
    const backDist = 10.0 + speedRatio * 3.4;
    const heightOffset = isFalling ? 7.5 : 4.8 + speedRatio * 1.1;

    this.desiredPos.copy(targetPos).addScaledVector(this.forward, -backDist);
    this.desiredPos.y = Math.max(targetPos.y + heightOffset, -14);

    this.desiredLookAt.copy(targetPos).addScaledVector(this.forward, isFalling ? 0.5 : 4.2);
    this.desiredLookAt.y = targetPos.y + 0.9;

    const posAlpha = 1 - Math.exp(-7.5 * this.sensitivity * dt);
    const lookAlpha = 1 - Math.exp(-10.5 * this.sensitivity * dt);

    this.currentPos.lerp(this.desiredPos, posAlpha);
    this.currentLookAt.lerp(this.desiredLookAt, lookAlpha);

    const targetFov = 62 + speedRatio * 9;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPos);
    if (this.shakeIntensity > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.7;
      this.shakeIntensity *= Math.exp(-12 * dt);
    }
    this.camera.lookAt(this.currentLookAt);
  }

  updateSpectator(dt: number, orbitAngle: number): void {
    const radius = 44;
    this.desiredPos.set(Math.cos(orbitAngle) * radius, 26, Math.sin(orbitAngle) * radius);
    this.desiredLookAt.set(0, 0, 0);
    const alpha = 1 - Math.exp(-4 * dt);
    this.currentPos.lerp(this.desiredPos, alpha);
    this.currentLookAt.lerp(this.desiredLookAt, alpha);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
  }
}
