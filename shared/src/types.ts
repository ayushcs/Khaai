export type VehicleClassId =
  | 'hatchback'
  | 'monster_truck'
  | 'sports_car'
  | 'indian_truck'
  | 'hyper_gt'
  | 'rally_turbo'
  | 'drift_coupe';

export type MatchPhase = 'warmup' | 'countdown' | 'playing' | 'ended';

export interface InputState {
  throttle: number; // -1 (reverse/brake) to +1 (forward)
  steer: number;    // -1 (right) to +1 (left)
  drift: boolean;   // Handbrake / arcade drift (Shift)
  nitro: boolean;   // Boost (Space)
  horn: boolean;    // Horn (E)
  jump?: boolean;   // Jump (F / J in Stunt Rush)
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface VehicleTelemetry {
  speed: number;
  maxSpeed: number;
  nitroFuel: number;
  isGrounded: boolean;
  isDrifting: boolean;
  position: Vec3;
}
