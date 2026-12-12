import type { InputState } from '@khaai/shared';

export class InputManager {
  private readonly keys = new Set<string>();
  public onRespawn?: () => void;
  public onToggleMute?: () => void;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    if (code === 'KeyR' && !e.repeat) {
      this.onRespawn?.();
    }
    if (code === 'KeyM' && !e.repeat) {
      this.onToggleMute?.();
    }
    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };

  getState(): InputState {
    const forward = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const backward = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;

    return {
      throttle: forward - backward,
      steer: left - right,
      drift: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      nitro: this.keys.has('Space'),
      horn: this.keys.has('KeyE'),
      jump: this.keys.has('KeyF') || this.keys.has('KeyJ'),
    };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}
