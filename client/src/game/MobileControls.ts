import type { InputState } from '@khaai/shared';

/**
 * Provides large thumb-friendly touch controls for mobile/tablet landscape play
 * and exposes merged touch + keyboard input state.
 */
export class MobileControls {
  private readonly container = document.getElementById('mobile-controls')!;
  private left = false;
  private right = false;
  private gas = false;
  private brake = false;
  private drift = false;
  private nitro = false;
  private horn = false;

  constructor() {
    const isMobile =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;
    this.setVisible(isMobile);

    this.bindHold('btn-left', (v) => (this.left = v));
    this.bindHold('btn-right', (v) => (this.right = v));
    this.bindHold('btn-gas', (v) => (this.gas = v));
    this.bindHold('btn-brake', (v) => (this.brake = v));
    this.bindHold('btn-drift', (v) => (this.drift = v));
    this.bindHold('btn-nitro', (v) => (this.nitro = v));
    this.bindHold('btn-horn', (v) => (this.horn = v));
  }

  setVisible(visible: boolean): void {
    this.container.classList.toggle('hidden', !visible);
    document.body.classList.toggle('mobile-controls-on', visible);
    const touchCheck = document.getElementById('setting-touch') as HTMLInputElement | null;
    if (touchCheck) touchCheck.checked = visible;
  }

  private bindHold(id: string, setter: (active: boolean) => void): void {
    const el = document.getElementById(id);
    if (!el) return;

    const down = (e: Event) => {
      e.preventDefault();
      el.classList.add('active');
      setter(true);
    };
    const up = (e: Event) => {
      e.preventDefault();
      el.classList.remove('active');
      setter(false);
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }

  mergeInto(kb: InputState): InputState {
    const touchThrottle = (this.gas ? 1 : 0) - (this.brake ? 1 : 0);
    const touchSteer = (this.left ? 1 : 0) - (this.right ? 1 : 0);
    return {
      throttle: kb.throttle !== 0 ? kb.throttle : touchThrottle,
      steer: kb.steer !== 0 ? kb.steer : touchSteer,
      drift: kb.drift || this.drift,
      nitro: kb.nitro || this.nitro,
      horn: kb.horn || this.horn,
    };
  }
}
