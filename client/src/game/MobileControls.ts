import type { InputState } from '@khaai/shared';

/**
 * Two-thumb touch controls with independent multi-touch pointer tracking,
 * slide-to-steer support across Left/Right, and smooth steering ramping.
 */
export class MobileControls {
  private readonly container = document.getElementById('mobile-controls')!;
  private readonly steerZone = document.getElementById('mobile-steer-zone')!;
  private readonly btnLeft = document.getElementById('btn-left')!;
  private readonly btnRight = document.getElementById('btn-right')!;

  private steerPointerId: number | null = null;
  private targetSteer = 0;
  private smoothSteer = 0;

  private gas = false;
  private brake = false;
  private drift = false;
  private nitro = false;
  private horn = false;
  private jump = false;

  public onRespawn?: () => void;
  public readonly isMobileDevice: boolean;

  constructor() {
    this.isMobileDevice =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;

    document.body.classList.toggle('is-mobile-device', this.isMobileDevice);
    this.setVisible(this.isMobileDevice);

    this.bindSteerZone();
    this.bindHold('btn-gas', (v) => (this.gas = v));
    this.bindHold('btn-brake', (v) => (this.brake = v));
    this.bindHold('btn-drift', (v) => (this.drift = v));
    this.bindHold('btn-nitro', (v) => (this.nitro = v));
    this.bindHold('btn-horn', (v) => (this.horn = v));
    this.bindHold('btn-jump', (v) => (this.jump = v));
    document.getElementById('btn-respawn')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onRespawn?.();
    });
  }

  setStuntMode(enabled: boolean): void {
    document.getElementById('btn-jump')?.classList.toggle('hidden', !enabled);
    document.getElementById('btn-respawn')?.classList.toggle('hidden', !enabled);
  }

  setVisible(visible: boolean): void {
    this.container.classList.toggle('hidden', !visible);
    document.body.classList.toggle('mobile-controls-on', visible);
    const touchCheck = document.getElementById('setting-touch') as HTMLInputElement | null;
    if (touchCheck) touchCheck.checked = visible;
  }

  private bindSteerZone(): void {
    const updateSteerFromX = (clientX: number) => {
      const rect = this.steerZone.getBoundingClientRect();
      const rel = (clientX - rect.left) / Math.max(1, rect.width);
      // Center deadzone [0.43, 0.57], smooth analog [-1..+1] outside
      if (rel < 0.45) {
        const t = Math.min(1, (0.45 - rel) / 0.35);
        this.targetSteer = t;
        this.btnLeft.classList.add('active');
        this.btnRight.classList.remove('active');
      } else if (rel > 0.55) {
        const t = Math.min(1, (rel - 0.55) / 0.35);
        this.targetSteer = -t;
        this.btnRight.classList.add('active');
        this.btnLeft.classList.remove('active');
      } else {
        this.targetSteer = 0;
        this.btnLeft.classList.remove('active');
        this.btnRight.classList.remove('active');
      }
    };

    this.steerZone.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      this.steerPointerId = e.pointerId;
      this.steerZone.setPointerCapture(e.pointerId);
      updateSteerFromX(e.clientX);
    });

    this.steerZone.addEventListener('pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.steerPointerId) return;
      e.preventDefault();
      updateSteerFromX(e.clientX);
    });

    const release = (e: PointerEvent) => {
      if (e.pointerId !== this.steerPointerId) return;
      this.steerPointerId = null;
      this.targetSteer = 0;
      this.btnLeft.classList.remove('active');
      this.btnRight.classList.remove('active');
    };

    this.steerZone.addEventListener('pointerup', release);
    this.steerZone.addEventListener('pointercancel', release);
  }

  private bindHold(id: string, setter: (active: boolean) => void): void {
    const el = document.getElementById(id);
    if (!el) return;

    let activePointer: number | null = null;
    el.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      activePointer = e.pointerId;
      el.setPointerCapture(e.pointerId);
      el.classList.add('active');
      setter(true);
    });

    const up = (e: PointerEvent) => {
      if (activePointer !== null && e.pointerId !== activePointer) return;
      e.preventDefault();
      activePointer = null;
      el.classList.remove('active');
      setter(false);
    };

    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  mergeInto(kb: InputState, dt = 1 / 60): InputState {
    const alpha = 1 - Math.exp(-14 * dt);
    this.smoothSteer += (this.targetSteer - this.smoothSteer) * alpha;
    if (Math.abs(this.smoothSteer) < 0.02 && this.targetSteer === 0) {
      this.smoothSteer = 0;
    }

    const touchThrottle = (this.gas ? 1 : 0) - (this.brake ? 1 : 0);
    return {
      throttle: kb.throttle !== 0 ? kb.throttle : touchThrottle,
      steer: kb.steer !== 0 ? kb.steer : this.smoothSteer,
      drift: kb.drift || this.drift,
      nitro: kb.nitro || this.nitro,
      horn: kb.horn || this.horn,
      jump: kb.jump || this.jump,
    };
  }
}
