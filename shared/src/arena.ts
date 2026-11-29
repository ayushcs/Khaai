import type { Vec3 } from './types.js';

export const ARENA_CONFIG = {
  /** Initial square platform size (60 x 60 world units). */
  size: 60,
  /** Platform slab thickness. */
  thickness: 3,
  /** Top surface Y coordinate. */
  surfaceY: 0,
  /** Y coordinate below which a vehicle is eliminated into the void. */
  eliminationY: -22,
  /** Fixed physics timestep in seconds (60 Hz). */
  fixedTimestep: 1 / 60,
  /** Gravity acceleration. */
  gravity: -28,
} as const;

/** 8 evenly distributed spawn positions around the arena facing inward. */
export function getSpawnPoints(radius = 21, count = 8): Array<{ position: Vec3; yaw: number }> {
  const spawns: Array<{ position: Vec3; yaw: number }> = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    // Face toward origin (0, 0, 0)
    const yaw = Math.atan2(-x, -z);
    spawns.push({
      position: { x, y: 1.5, z },
      yaw,
    });
  }
  return spawns;
}
