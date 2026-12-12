import type { VehicleClassId } from './types.js';

export interface VehicleConfig {
  id: VehicleClassId;
  name: string;
  tagline: string;
  pros: string[];
  cons: string[];
  hornType: 'car' | 'truck';
  primaryColor: number;
  accentColor: number;
  dimensions: {
    width: number;
    height: number;
    length: number;
  };
  wheelRadius: number;
  wheelWidth: number;
  mass: number;
  maxSpeed: number;
  maxReverseSpeed: number;
  acceleration: number;
  reverseAcceleration: number;
  turnSpeed: number;
  /** Higher = snaps velocity to heading faster (less drift). Lower = more arcade slide. */
  lateralGrip: number;
  /** Air control multiplier when off the platform. */
  airControl: number;
  knockbackResistance: number;
  pushPower: number;
  nitroBonusSpeed: number;
  nitroAcceleration: number;
  nitroMaxFuel: number;
  nitroDrainPerSec: number;
  nitroRegenPerSec: number;
  modelUrl?: string;
}

export const VEHICLE_CONFIGS: Record<VehicleClassId, VehicleConfig> = {
  hatchback: {
    id: 'hatchback',
    name: 'Zippy Hatch',
    tagline: 'Nimble pocket rocket with razor-sharp turns',
    pros: ['Fast acceleration', 'Sharpest steering', 'Easy edge recovery'],
    cons: ['Light collision mass', 'Gets pushed farther by trucks'],
    hornType: 'car',
    primaryColor: 0xff4757,
    accentColor: 0xffd32a,
    dimensions: { width: 1.85, height: 1.15, length: 3.3 },
    wheelRadius: 0.42,
    wheelWidth: 0.3,
    mass: 1.0,
    maxSpeed: 28,
    maxReverseSpeed: 13,
    acceleration: 44,
    reverseAcceleration: 28,
    turnSpeed: 3.15,
    lateralGrip: 6.5,
    airControl: 0.25,
    knockbackResistance: 0.9,
    pushPower: 0.95,
    nitroBonusSpeed: 11,
    nitroAcceleration: 32,
    nitroMaxFuel: 100,
    nitroDrainPerSec: 36,
    nitroRegenPerSec: 16,
    modelUrl: '/models/hatchback-sports.glb',
  },
  monster_truck: {
    id: 'monster_truck',
    name: 'Crusher XL',
    tagline: 'Massive tires, heavy frame, brute-force brawler',
    pros: ['Hits ~4 tiles knockback', 'High knockback resistance', 'Dominates pile-ups'],
    cons: ['Slow off the line', 'Wider turning radius'],
    hornType: 'car',
    primaryColor: 0x2ed573,
    accentColor: 0x1e272e,
    dimensions: { width: 2.5, height: 1.65, length: 4.1 },
    wheelRadius: 0.72,
    wheelWidth: 0.5,
    mass: 2.3,
    maxSpeed: 22,
    maxReverseSpeed: 11,
    acceleration: 21,
    reverseAcceleration: 16,
    turnSpeed: 2.1,
    lateralGrip: 5.2,
    airControl: 0.18,
    knockbackResistance: 1.65,
    pushPower: 1.65,
    nitroBonusSpeed: 9,
    nitroAcceleration: 22,
    nitroMaxFuel: 100,
    nitroDrainPerSec: 40,
    nitroRegenPerSec: 14,
    modelUrl: '/models/tractor.glb',
  },
  sports_car: {
    id: 'sports_car',
    name: 'Apex Viper',
    tagline: 'Blistering top speed & wild drift angles',
    pros: ['Highest top speed', 'Strongest nitro boost', 'Long arcade drifts'],
    cons: ['Low stability in slides', 'Lighter defense'],
    hornType: 'car',
    primaryColor: 0x1e90ff,
    accentColor: 0xffffff,
    dimensions: { width: 1.95, height: 0.95, length: 3.7 },
    wheelRadius: 0.4,
    wheelWidth: 0.32,
    mass: 1.15,
    maxSpeed: 34,
    maxReverseSpeed: 15,
    acceleration: 50,
    reverseAcceleration: 30,
    turnSpeed: 2.85,
    lateralGrip: 4.1,
    airControl: 0.22,
    knockbackResistance: 0.95,
    pushPower: 1.15,
    nitroBonusSpeed: 15,
    nitroAcceleration: 42,
    nitroMaxFuel: 100,
    nitroDrainPerSec: 32,
    nitroRegenPerSec: 18,
    modelUrl: '/models/race.glb',
  },
  indian_truck: {
    id: 'indian_truck',
    name: 'Desi Hauler',
    tagline: 'Horn OK Please — unstoppable highway bulldozer',
    pros: ['Maximum ~4+ tile push', 'Tanky knockback defense', 'Iconic truck horn'],
    cons: ['Slowest acceleration', 'Slowest turning'],
    hornType: 'truck',
    primaryColor: 0xffa502,
    accentColor: 0xff3f34,
    dimensions: { width: 2.35, height: 1.95, length: 4.5 },
    wheelRadius: 0.55,
    wheelWidth: 0.4,
    mass: 2.6,
    maxSpeed: 21,
    maxReverseSpeed: 10,
    acceleration: 19,
    reverseAcceleration: 15,
    turnSpeed: 1.85,
    lateralGrip: 5.8,
    airControl: 0.15,
    knockbackResistance: 1.85,
    pushPower: 1.85,
    nitroBonusSpeed: 10,
    nitroAcceleration: 24,
    nitroMaxFuel: 100,
    nitroDrainPerSec: 38,
    nitroRegenPerSec: 14,
    modelUrl: '/models/truck.glb',
  },
  hyper_gt: {
    id: 'hyper_gt',
    name: 'Nebula GT',
    tagline: 'Track-bred hypercar with blistering top speed & aero grip',
    pros: ['Highest top speed', 'Razor-sharp aero cornering', 'Massive nitro surge'],
    cons: ['Lighter chassis in bumps', 'Needs clean racing lines'],
    hornType: 'car',
    primaryColor: 0xfeca57,
    accentColor: 0x00d2d3,
    dimensions: { width: 1.98, height: 0.9, length: 3.85 },
    wheelRadius: 0.4,
    wheelWidth: 0.34,
    mass: 1.1,
    maxSpeed: 39,
    maxReverseSpeed: 16,
    acceleration: 54,
    reverseAcceleration: 30,
    turnSpeed: 2.75,
    lateralGrip: 6.2,
    airControl: 0.22,
    knockbackResistance: 0.9,
    pushPower: 1.1,
    nitroBonusSpeed: 16,
    nitroAcceleration: 46,
    nitroMaxFuel: 100,
    nitroDrainPerSec: 32,
    nitroRegenPerSec: 18,
    modelUrl: '/models/race.glb',
  },
  rally_turbo: {
    id: 'rally_turbo',
    name: 'Apex Rally',
    tagline: 'AWD turbo rally coupe built to shred corners and grass shortcuts',
    pros: ['Fastest launch acceleration', 'Superb grip & stability', 'Quick steering'],
    cons: ['Lower top speed than hypercars', 'Shorter drift slides'],
    hornType: 'car',
    primaryColor: 0xff6b6b,
    accentColor: 0xffffff,
    dimensions: { width: 1.9, height: 1.1, length: 3.45 },
    wheelRadius: 0.43,
    wheelWidth: 0.32,
    mass: 1.08,
    maxSpeed: 33,
    maxReverseSpeed: 15,
    acceleration: 58,
    reverseAcceleration: 32,
    turnSpeed: 3.25,
    lateralGrip: 7.2,
    airControl: 0.25,
    knockbackResistance: 0.95,
    pushPower: 1.05,
    nitroBonusSpeed: 13,
    nitroAcceleration: 40,
    nitroMaxFuel: 100,
    nitroDrainPerSec: 34,
    nitroRegenPerSec: 19,
    modelUrl: '/models/hatchback-sports.glb',
  },
  drift_coupe: {
    id: 'drift_coupe',
    name: 'Drift King',
    tagline: 'Rear-drive drift machine with oversized nitro tank & fast regen',
    pros: ['Biggest nitro tank & fastest regen', 'Wide controlled drift angles', 'Agile turn-in'],
    cons: ['Slides wide if over-steered', 'Lighter collision defense'],
    hornType: 'car',
    primaryColor: 0xa55eea,
    accentColor: 0xffd32a,
    dimensions: { width: 1.94, height: 0.96, length: 3.65 },
    wheelRadius: 0.4,
    wheelWidth: 0.32,
    mass: 1.12,
    maxSpeed: 35,
    maxReverseSpeed: 15,
    acceleration: 52,
    reverseAcceleration: 30,
    turnSpeed: 3.1,
    lateralGrip: 3.7,
    airControl: 0.24,
    knockbackResistance: 0.92,
    pushPower: 1.1,
    nitroBonusSpeed: 15,
    nitroAcceleration: 44,
    nitroMaxFuel: 120,
    nitroDrainPerSec: 30,
    nitroRegenPerSec: 22,
    modelUrl: '/models/race.glb',
  },
};

export const ARENA_VEHICLE_IDS: readonly VehicleClassId[] = [
  'hatchback',
  'monster_truck',
  'sports_car',
  'indian_truck',
];

export type RaceVehicleClassId =
  | 'sports_car'
  | 'hatchback'
  | 'hyper_gt'
  | 'rally_turbo'
  | 'drift_coupe';

export const RACE_VEHICLE_IDS: readonly RaceVehicleClassId[] = [
  'sports_car',
  'hatchback',
  'hyper_gt',
  'rally_turbo',
  'drift_coupe',
];

export const RACE_VEHICLE_CONFIGS: Record<RaceVehicleClassId, VehicleConfig> = {
  sports_car: VEHICLE_CONFIGS.sports_car,
  hatchback: VEHICLE_CONFIGS.hatchback,
  hyper_gt: VEHICLE_CONFIGS.hyper_gt,
  rally_turbo: VEHICLE_CONFIGS.rally_turbo,
  drift_coupe: VEHICLE_CONFIGS.drift_coupe,
};

export const DEFAULT_VEHICLE_ID: VehicleClassId = 'hatchback';
