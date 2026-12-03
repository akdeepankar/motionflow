/**
 * The shape of the land, as pure functions of position. Everything that stands on the ground
 * (terrain mesh, grass, trees, zombies, the camera) asks this one module, so they always agree.
 *
 * Coordinates are the scene's: `x` east and `z` south, in metres, heights up. The world has no
 * edge: the same functions work at any distance from the start.
 */

/** Y of the river's surface. The river bed is below it, the banks and hills above. */
export const WATER_LEVEL = -0.55;
/** Lowest ground: the river bed. */
export const BED_LEVEL = -1.1;
/** Half the width of the river's water, in metres. */
export const RIVER_HALF = 7;
/** Distance from the river centre where the bank has risen back to the hills. */
export const BANK_EDGE = 20;

function hash(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth value noise in [-1, 1]. */
function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return (a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz) * 2 - 1;
}

/** The river's centre line: a winding path that runs north to south for ever. */
export function riverCentre(z: number): number {
  return 34 * Math.sin(z * 0.011 + 0.6) + 13 * Math.sin(z * 0.029 + 1.9);
}

/** Distance from `x` to the river's centre line at `z`, in metres. */
export function riverDistance(x: number, z: number): number {
  return Math.abs(x - riverCentre(z));
}

/** Height of the hills alone, without the river. Never flat: rolling, with a few steep rises. */
function hills(x: number, z: number): number {
  const big = noise(x * 0.012, z * 0.012, 1) * 6.5;
  const mid = noise(x * 0.034 + 17, z * 0.034 - 9, 2) * 2.6;
  const small = noise(x * 0.09 - 5, z * 0.09 + 11, 3) * 0.7;
  const h = 3.8 + big + mid + small;
  // Valleys flatten out above the water, so only the river is ever wet.
  return h >= 1 ? h : 1 + (h - 1) * 0.15;
}

/** Ground height at (x, z). Hills everywhere, carved by the river into a shallow bed. */
export function groundHeight(x: number, z: number): number {
  const h = hills(x, z);
  const d = riverDistance(x, z);
  if (d >= BANK_EDGE) return h;
  // 1 in the channel, falling to 0 at the edge of the banks.
  const t = d <= RIVER_HALF ? 1 : 1 - smooth((d - RIVER_HALF) / (BANK_EDGE - RIVER_HALF));
  const bed = BED_LEVEL + 0.35 * noise(x * 0.2, z * 0.2, 4);
  return h + (bed - h) * t;
}

/** True when (x, z) is under the river's water. */
export function inWater(x: number, z: number): boolean {
  return groundHeight(x, z) < WATER_LEVEL;
}

/** Surface normal of the ground at (x, z), as a unit vector. */
export function groundNormal(x: number, z: number): [number, number, number] {
  const e = 0.6;
  const dx = groundHeight(x + e, z) - groundHeight(x - e, z);
  const dz = groundHeight(x, z + e) - groundHeight(x, z - e);
  const len = Math.hypot(dx, 2 * e, dz);
  return [-dx / len, (2 * e) / len, -dz / len];
}

/** Colour of the ground at (x, z) as linear RGB in 0..1: bright meadow on the hills, pale rock on steep ground, sandy banks by the water. */
export function groundColour(x: number, z: number, height: number, slope: number): [number, number, number] {
  const patch = noise(x * 0.05, z * 0.05, 7) * 0.5 + 0.5;
  // Grass, from fresh green to a warmer, sunnier green.
  let r = 0.12 + 0.09 * patch;
  let g = 0.4 + 0.1 * (1 - patch * 0.6);
  let b = 0.06 + 0.03 * patch;
  // Steep ground shows light grey rock.
  const rock = Math.min(1, Math.max(0, (slope - 0.32) / 0.3));
  r += (0.36 - r) * rock;
  g += (0.36 - g) * rock;
  b += (0.33 - b) * rock;
  // Sandy banks near and under the water.
  const wet = Math.min(1, Math.max(0, (WATER_LEVEL + 1.1 - height) / 1.6));
  r += (0.42 - r) * wet;
  g += (0.34 - g) * wet;
  b += (0.2 - b) * wet;
  return [r, g, b];
}

/** A small deterministic random source for one chunk of the world. */
export function chunkRandom(cx: number, cz: number, salt: number): () => number {
  let a = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ Math.imul(salt, 83492791)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
