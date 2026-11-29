import { Howl, Howler } from 'howler';

export type SoundId =
  | 'idle'
  | 'engine'
  | 'otherEngine'
  | 'drift'
  | 'brake'
  | 'nitro'
  | 'horn'
  | 'truckHorn'
  | 'fall'
  | 'collision'
  | 'countdown'
  | 'slammed'
  | 'gonnaCry';

function createWavDataUrl(
  durationSec: number,
  sampleRate: number,
  generator: (t: number, progress: number) => number
): string {
  const numSamples = Math.floor(durationSec * sampleRate);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const progress = i / numSamples;
    const sample = Math.max(-1, Math.min(1, generator(t, progress)));
    view.setInt16(44 + i * 2, sample * 32767, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

export class AudioManager {
  private readonly sounds: Record<SoundId, Howl>;
  private idlePlaying = false;
  private enginePlaying = false;
  private otherEnginePlaying = false;
  private driftPlaying = false;
  private brakePlaying = false;
  private nitroPlaying = false;
  private hornCooldown = 0;
  private muted = false;
  private unlocked = false;

  constructor() {
    const sr = 22050;

    const nitroUrl = createWavDataUrl(0.5, sr, (t) => {
      const rumble = Math.sin(2 * Math.PI * 110 * t) * 0.25;
      const jet = (Math.random() * 2 - 1) * 0.35;
      return rumble + jet;
    });

    const collisionUrl = createWavDataUrl(0.22, sr, (t, p) => {
      const env = Math.exp(-p * 10);
      return env * 0.6 * (Math.sin(2 * Math.PI * 95 * t) + (Math.random() * 2 - 1) * 0.4);
    });

    const base = import.meta.env.BASE_URL;
    this.sounds = {
      idle: new Howl({ src: [`${base}audio/car_idle_sound.ogg`], loop: true, volume: 0.2 }),
      engine: new Howl({ src: [`${base}audio/car_running.mp3`], loop: true, volume: 0.24 }),
      otherEngine: new Howl({ src: [`${base}audio/car_running.mp3`], loop: true, volume: 0.12 }),
      drift: new Howl({ src: [`${base}audio/car_drift.ogg`], loop: true, volume: 0.36 }),
      brake: new Howl({ src: [`${base}audio/car_brake.ogg`], loop: true, volume: 0.38 }),
      nitro: new Howl({ src: [nitroUrl], loop: true, volume: 0.28 }),
      horn: new Howl({ src: [`${base}audio/mixkit-classic-car-horn-1565.wav`], volume: 0.55 }),
      truckHorn: new Howl({ src: [`${base}audio/mixkit-truck-horn-720.wav`], volume: 0.65 }),
      fall: new Howl({ src: [`${base}audio/car_falled.ogg`], volume: 0.5 }),
      collision: new Howl({ src: [collisionUrl], volume: 0.45 }),
      countdown: new Howl({ src: [`${base}audio/game_beginning_sound.ogg`], volume: 0.78 }),
      slammed: new Howl({ src: [`${base}audio/you_lose.ogg`], volume: 0.8 }),
      gonnaCry: new Howl({ src: [`${base}audio/gonna_cry.ogg`], volume: 0.8 }),
    };

    const unlock = () => {
      this.unlocked = true;
      if (Howler.ctx && Howler.ctx.state === 'suspended') {
        Howler.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  updateVehicleAudio(
    dt: number,
    speed: number,
    maxSpeed: number,
    isThrottling: boolean,
    isDrifting: boolean,
    isBraking: boolean,
    isNitroActive: boolean,
    hornPressed: boolean,
    hornType: 'car' | 'truck',
    nearestOtherDriveStrength: number
  ): void {
    if (this.hornCooldown > 0) this.hornCooldown -= dt;
    if (!this.unlocked) return;

    const isDriving = speed > 1.5 || isThrottling;

    // Player engine vs idle audio
    if (isDriving) {
      if (this.idlePlaying) {
        this.sounds.idle.stop();
        this.idlePlaying = false;
      }
      if (!this.enginePlaying) {
        this.sounds.engine.play();
        this.enginePlaying = true;
      }
      const speedRatio = Math.min(1.4, speed / Math.max(1, maxSpeed));
      this.sounds.engine.rate(0.75 + speedRatio * 0.65);
      this.sounds.engine.volume(0.16 + speedRatio * 0.25);
    } else {
      if (this.enginePlaying) {
        this.sounds.engine.stop();
        this.enginePlaying = false;
      }
      if (!this.idlePlaying) {
        this.sounds.idle.play();
        this.idlePlaying = true;
      }
    }

    // Proximity audio when other cars are driving nearby
    if (nearestOtherDriveStrength > 0.04) {
      if (!this.otherEnginePlaying) {
        this.sounds.otherEngine.play();
        this.otherEnginePlaying = true;
      }
      this.sounds.otherEngine.volume(Math.min(0.22, nearestOtherDriveStrength * 0.22));
      this.sounds.otherEngine.rate(0.85 + nearestOtherDriveStrength * 0.35);
    } else if (this.otherEnginePlaying) {
      this.sounds.otherEngine.stop();
      this.otherEnginePlaying = false;
    }

    // Drift tire screech
    if (isDrifting && !this.driftPlaying) {
      this.sounds.drift.play();
      this.driftPlaying = true;
    } else if (!isDrifting && this.driftPlaying) {
      this.sounds.drift.stop();
      this.driftPlaying = false;
    }

    // Hard brake screech
    const shouldBrake = isBraking && speed > 5 && !isDrifting;
    if (shouldBrake && !this.brakePlaying) {
      this.sounds.brake.play();
      this.brakePlaying = true;
    } else if (!shouldBrake && this.brakePlaying) {
      this.sounds.brake.stop();
      this.brakePlaying = false;
    }

    // Nitro boost
    if (isNitroActive && !this.nitroPlaying) {
      this.sounds.nitro.play();
      this.nitroPlaying = true;
    } else if (!isNitroActive && this.nitroPlaying) {
      this.sounds.nitro.stop();
      this.nitroPlaying = false;
    }

    // Horn
    if (hornPressed && this.hornCooldown <= 0) {
      (hornType === 'truck' ? this.sounds.truckHorn : this.sounds.horn).play();
      this.hornCooldown = 0.4;
    }
  }

  playFall(): void {
    if (this.unlocked) this.sounds.fall.play();
  }

  playCollision(intensity = 1): void {
    if (!this.unlocked) return;
    this.sounds.collision.volume(Math.min(0.75, 0.25 + intensity * 0.45));
    this.sounds.collision.play();
  }

  playCountdown(): void {
    if (this.unlocked) {
      this.sounds.countdown.stop();
      this.sounds.countdown.play();
    }
  }

  playSlammed(): void {
    if (this.unlocked) {
      this.sounds.slammed.stop();
      this.sounds.slammed.play();
    }
  }

  playGonnaCry(): void {
    if (this.unlocked) {
      this.sounds.gonnaCry.stop();
      this.sounds.gonnaCry.play();
    }
  }

  stopVehicleLoops(): void {
    for (const [flag, sound] of [
      ['idlePlaying', this.sounds.idle],
      ['enginePlaying', this.sounds.engine],
      ['otherEnginePlaying', this.sounds.otherEngine],
      ['driftPlaying', this.sounds.drift],
      ['brakePlaying', this.sounds.brake],
      ['nitroPlaying', this.sounds.nitro],
    ] as const) {
      if (this[flag]) {
        sound.stop();
        this[flag] = false;
      }
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    Howler.mute(this.muted);
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  dispose(): void {
    Object.values(this.sounds).forEach((s) => s.unload());
  }
}
