export type PowerUpType =
  | 'nitro_refill'
  | 'shield'
  | 'giant_bumper'
  | 'heavyweight'
  | 'slippery_tyres'
  | 'shockwave';

export interface PowerUpDef {
  type: PowerUpType;
  label: string;
  icon: string;
  color: number;
  durationSec: number;
}

export const POWERUP_DEFS: Record<PowerUpType, PowerUpDef> = {
  nitro_refill: {
    type: 'nitro_refill',
    label: 'NITRO REFILL!',
    icon: '⚡',
    color: 0xffd32a,
    durationSec: 0,
  },
  shield: {
    type: 'shield',
    label: 'BUBBLE SHIELD',
    icon: '🛡️',
    color: 0x00d2d3,
    durationSec: 7,
  },
  giant_bumper: {
    type: 'giant_bumper',
    label: 'GIANT BUMPER',
    icon: '💥',
    color: 0xff6b81,
    durationSec: 8,
  },
  heavyweight: {
    type: 'heavyweight',
    label: 'HEAVYWEIGHT',
    icon: '🪨',
    color: 0xa4b0be,
    durationSec: 8,
  },
  slippery_tyres: {
    type: 'slippery_tyres',
    label: 'SLIPPERY TYRES',
    icon: '🧊',
    color: 0x70a1ff,
    durationSec: 6,
  },
  shockwave: {
    type: 'shockwave',
    label: 'SHOCKWAVE BLAST!',
    icon: '🌀',
    color: 0xa55eea,
    durationSec: 0,
  },
};

export const POWERUP_TYPES = Object.keys(POWERUP_DEFS) as PowerUpType[];
