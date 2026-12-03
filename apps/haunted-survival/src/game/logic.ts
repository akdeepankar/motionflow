/**
 * Pure game rules. No DOM, no three.js, no timers: the caller passes the time step and a
 * random source, and gets back the events that happened.
 *
 * World: the player stands at the origin. `x` is east and `y` is north. Yaw is in degrees,
 * clockwise from north, which is the same convention `radarPoints` uses.
 */

export type Phase = "lobby" | "playing" | "over";
/**
 * The kinds of zombie. The walker, the armoured soldier and the brute are grey. The red kinds are a fast, fragile
 * runner, a tall stalker and a huge, slow bloater, and they walk with the grey ones from wave 1.
 */
export type ZombieKind = "walker" | "brute" | "soldier" | "runner" | "stalker" | "bloater";
export const ZOMBIE_KINDS: readonly ZombieKind[] = ["walker", "brute", "soldier", "runner", "stalker", "bloater"];
/** The red kinds. */
export type RedKind = "runner" | "stalker" | "bloater";
/** The guns the player can carry. The pistol keeps the original handling. */
export type GunKind = "pistol" | "shotgun" | "rifle";
export const GUN_KINDS: readonly GunKind[] = ["pistol", "shotgun", "rifle"];

export interface Zombie {
  id: number;
  kind: ZombieKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  height: number;
  /** Seconds until this zombie can hit the player again. */
  attackIn: number;
  /** Seconds of hit flash left. */
  flash: number;
  /** Seconds left of the death animation, or null while alive. */
  dying: number | null;
  /** Walk cycle phase, advanced while moving. */
  walk: number;
}

/** An arrow in flight. Height `h` is metres above the ground; `(dx, dy, dh)` is its unit direction. */
export interface Arrow {
  id: number;
  x: number;
  y: number;
  h: number;
  dx: number;
  dy: number;
  dh: number;
  speed: number;
  travelled: number;
  /** Zombie the arrow homes in on, or null when it was loosed at nothing. */
  targetId: number | null;
  headshot: boolean;
}
export interface GameState {
  phase: Phase;
  time: number;
  yaw: number;
  pitch: number;
  health: number;
  ammo: number;
  /** Seconds of reload left; 0 when not reloading. */
  reloadLeft: number;
  /** Seconds until the next shot is allowed. */
  cooldown: number;
  score: number;
  kills: number;
  headshots: number;
  wave: number;
  toSpawn: number;
  spawnIn: number;
  /** Seconds of break left between waves; 0 during a wave. */
  intermission: number;
  zombies: Zombie[];
  /** The gun in hand. */
  gun: GunKind;
  /** Rounds left in each gun's magazine; `ammo` mirrors the gun in hand. */
  stash: Record<GunKind, number>;
  /** Rifle burst: rounds still to fire, and seconds until the next one. */
  burstLeft: number;
  burstIn: number;
  /** Arrows in flight. */
  arrows: Arrow[];
  /** Seconds until the bow can be loosed again. */
  arrowCooldown: number;
  nextId: number;
  /** True while the game is paused; all gameplay functions are no-ops. */
  paused: boolean;
}

export type GameEvent =
  | { type: "start" }
  | { type: "shot"; gun: GunKind }
  | { type: "equip"; gun: GunKind }
  | { type: "arrow"; power: number }
  | { type: "dry" }
  | { type: "reload" }
  | { type: "reloaded" }
  | { type: "hit"; id: number; headshot: boolean }
  | { type: "kill"; id: number; headshot: boolean; points: number }
  | { type: "hurt"; damage: number }
  | { type: "wave"; wave: number }
  | { type: "cleared"; wave: number }
  | { type: "over"; score: number; wave: number };

export const CONFIG = {
  magazine: 8,
  fireCooldown: 0.28,
  reloadTime: 1.3,
  maxPitch: 35,
  eyeHeight: 1.2,
  walkSpeed: 4.2,
  maxHealth: 100,
  spawnRing: { min: 30, max: 34 },
  firstAttackDelay: 0.5,
  attackInterval: 1,
  attackEpsilon: 1e-6,
  maxWalkerSpeed: 3.2,
  attackRange: 1.6,
  radarRange: 26,
  maxAlive: 12,
  intermission: 3.5,
  clearHeal: 15,
  deathTime: 0.9,
  headFraction: 0.78,
  /** Arrow speed at full draw, in metres per second. */
  arrowSpeed: 55,
  /** Weakest draw that still looses an arrow, from 0 to 1. */
  arrowMinDraw: 0.3,
  arrowCooldown: 0.45,
  arrowRange: 70,
  /** Largest sideways aim the bow pad can add, in degrees either way. */
  maxAimOffset: 30,
} as const;

const KINDS: Record<ZombieKind, { hp: number; radius: number; height: number; damage: number; points: number }> = {
  walker: { hp: 2, radius: 0.55, height: 1.9, damage: 10, points: 100 },
  brute: { hp: 5, radius: 0.85, height: 2.4, damage: 20, points: 300 },
  // The soldier is a tougher, steady grey zombie in a helmet and vest.
  soldier: { hp: 4, radius: 0.6, height: 2.0, damage: 15, points: 220 },
  // Red kinds: the runner dies to any hit but is quick, the stalker is a taller middle weight,
  // and the bloater is slow, huge and hits hard.
  runner: { hp: 1, radius: 0.5, height: 1.78, damage: 8, points: 120 },
  stalker: { hp: 3, radius: 0.6, height: 2.1, damage: 14, points: 180 },
  bloater: { hp: 8, radius: 1.0, height: 2.75, damage: 25, points: 450 },
};
/** How each kind moves: speed from the wave, a random extra on top, and the top speed. */
const SPEED: Record<ZombieKind, { base: (wave: number) => number; jitter: number; cap: number }> = {
  walker: { base: (w) => Math.min(CONFIG.maxWalkerSpeed, 1.1 + 0.12 * w), jitter: 0.5, cap: CONFIG.maxWalkerSpeed },
  brute: { base: (w) => Math.min(2, 0.8 + 0.08 * w), jitter: 0.2, cap: 2 },
  soldier: { base: (w) => Math.min(2.4, 0.95 + 0.08 * w), jitter: 0.25, cap: 2.4 },
  runner: { base: (w) => Math.min(3.8, 1.9 + 0.12 * w), jitter: 0.5, cap: 3.8 },
  stalker: { base: (w) => Math.min(2.6, 1.0 + 0.1 * w), jitter: 0.3, cap: 2.6 },
  bloater: { base: (w) => Math.min(1.4, 0.55 + 0.05 * w), jitter: 0.1, cap: 1.4 },
};
/** Top speed of a kind, in metres per second. */
export function speedCap(kind: ZombieKind): number {
  return SPEED[kind].cap;
}
/** The letter a kind shows as on the radar. The walker has none. */
export const RADAR_LABEL: Partial<Record<ZombieKind, string>> = { brute: "B", soldier: "A", runner: "R", stalker: "S", bloater: "G" };

export interface GunSpec {
  magazine: number;
  /** Seconds between trigger pulls. */
  cooldown: number;
  reloadTime: number;
  /** Rounds per trigger pull, spaced `burstGap` seconds apart. */
  burst: number;
  burstGap: number;
  /** Extra hit width in metres either side of a zombie, for spread. */
  spread: number;
  /** Damage of a body hit at a distance in metres; a headshot adds 1. */
  damage: (distance: number) => number;
}

export const GUNS: Record<GunKind, GunSpec> = {
  pistol: {
    magazine: CONFIG.magazine,
    cooldown: CONFIG.fireCooldown,
    reloadTime: CONFIG.reloadTime,
    burst: 1,
    burstGap: 0,
    spread: 0,
    damage: () => 1,
  },
  shotgun: {
    magazine: 5,
    cooldown: 0.8,
    reloadTime: 1.8,
    burst: 1,
    burstGap: 0,
    spread: 0.6,
    // Devastating up close, weak far away.
    damage: (d) => (d <= 10 ? 4 : d <= 20 ? 2 : 1),
  },
  rifle: {
    magazine: 24,
    cooldown: 0.42,
    reloadTime: 2.1,
    burst: 3,
    burstGap: 0.08,
    spread: 0,
    damage: () => 1,
  },
};

/** Seconds to raise a gun after switching to it. */
const EQUIP_TIME = 0.35;

const fullStash = (): Record<GunKind, number> => ({
  pistol: GUNS.pistol.magazine,
  shotgun: GUNS.shotgun.magazine,
  rifle: GUNS.rifle.magazine,
});

export function createGame(): GameState {
  return {
    phase: "lobby",
    time: 0,
    yaw: 0,
    pitch: 0,
    health: CONFIG.maxHealth,
    ammo: CONFIG.magazine,
    reloadLeft: 0,
    cooldown: 0,
    score: 0,
    kills: 0,
    headshots: 0,
    wave: 0,
    toSpawn: 0,
    spawnIn: 0,
    intermission: 0,
    zombies: [],
    gun: "pistol",
    stash: fullStash(),
    burstLeft: 0,
    burstIn: 0,
    arrows: [],
    arrowCooldown: 0,
    nextId: 1,
    paused: false,
  };
}

/** Normalizes degrees into [0, 360). */
export function wrapDegrees(deg: number): number {
  const r = ((deg % 360) + 360) % 360;
  return r < 360 ? r : 0;
}

/** Signed smallest difference `a - b` in degrees, in (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  let d = wrapDegrees(a - b);
  if (d > 180) d -= 360;
  return d;
}

export function waveSize(wave: number): number {
  return 4 + 2 * wave;
}

function startWave(state: GameState, wave: number): GameEvent {
  state.wave = wave;
  state.toSpawn = waveSize(wave);
  state.spawnIn = 1.5;
  state.intermission = 0;
  return { type: "wave", wave };
}

/** Begins a fresh run from the lobby or the game-over screen. */
export function startGame(state: GameState): GameEvent[] {
  const fresh = createGame();
  // The gun in hand stays across runs, with a full magazine.
  Object.assign(state, fresh, { phase: "playing" as Phase, yaw: state.yaw, gun: state.gun ?? "pistol" });
  state.ammo = GUNS[state.gun].magazine;
  state.pitch = 0;
  return [{ type: "start" }, startWave(state, 1)];
}

/** Turns the view. `dyaw` is clockwise degrees, `dpitch` is degrees upward. */
export function look(state: GameState, dyaw: number, dpitch: number): void {
  if (state.paused) return;
  if (Number.isFinite(dyaw)) state.yaw = wrapDegrees(state.yaw + dyaw);
  if (Number.isFinite(dpitch)) {
    state.pitch = Math.max(-CONFIG.maxPitch, Math.min(CONFIG.maxPitch, state.pitch + dpitch));
  }
}

/** Pauses or resumes the game. */
export function setPaused(state: GameState, paused: boolean): void {
  state.paused = paused;
}

/** Levels the view: pitch to 0, yaw unchanged. */
export function recenter(state: GameState): void {
  state.pitch = 0;
}

/** Chance that a spawned zombie is a brute. */
export function bruteChance(wave: number): number {
  return wave < 3 ? 0 : Math.min(0.4, 0.15 + 0.03 * (wave - 3));
}

/** Base speed before jitter, capped per kind. */
export function baseSpeed(kind: ZombieKind, wave: number): number {
  return SPEED[kind].base(wave);
}
/** Chance that a spawned grey zombie is a soldier. They first show up in wave 2. */
export function soldierChance(wave: number): number {
  return wave < 2 ? 0 : Math.min(0.3, 0.1 + 0.04 * (wave - 2));
}
/** Chance that a spawned zombie is one of the red kinds rather than a grey walker. */
export function redChance(wave: number): number {
  return Math.min(0.6, 0.38 + 0.02 * (wave - 1));
}
/** How likely each red kind is, relative to the others. The bloater joins from wave 2. */
export function redWeights(wave: number): Record<RedKind, number> {
  return { runner: 1, stalker: 0.7, bloater: wave >= 2 ? 0.45 : 0 };
}
/** Picks one red kind in proportion to its weight. */
function pickRed(wave: number, random: () => number): RedKind {
  const w = redWeights(wave);
  const kinds: RedKind[] = ["runner", "stalker", "bloater"];
  const total = kinds.reduce((sum, k) => sum + w[k], 0);
  let at = random() * total;
  for (const k of kinds) {
    if (w[k] <= 0) continue;
    if (at < w[k]) return k;
    at -= w[k];
  }
  return "runner";
}
/**
 * Picks the kind of the next zombie. Every wave opens with a grey walker and then a red zombie,
 * so there is always more than one kind on the field. After that it is random: brutes from wave
 * 3, and red kinds in the mix from the start.
 */
function pickKind(state: GameState, random: () => number): ZombieKind {
  const index = waveSize(state.wave) - state.toSpawn;
  if (index === 0) return "walker";
  if (index === 1) return pickRed(state.wave, random);
  if (random() < bruteChance(state.wave)) return "brute";
  if (random() < redChance(state.wave)) return pickRed(state.wave, random);
  if (random() < soldierChance(state.wave)) return "soldier";
  return "walker";
}

/** Base seconds between spawns. */
export function spawnDelay(wave: number): number {
  return Math.max(0.35, 1.6 - 0.1 * wave);
}

function alive(z: Zombie): boolean {
  return z.dying === null;
}

function spawnZombie(state: GameState, random: () => number): void {
  const kind = pickKind(state, random);
  const spec = KINDS[kind];
  const bearing = random() * 2 * Math.PI;
  const r = CONFIG.spawnRing.min + random() * (CONFIG.spawnRing.max - CONFIG.spawnRing.min);
  const speed = Math.min(SPEED[kind].cap, baseSpeed(kind, state.wave) + random() * SPEED[kind].jitter);
  state.zombies.push({
    id: state.nextId++,
    kind,
    x: Math.sin(bearing) * r,
    y: Math.cos(bearing) * r,
    hp: spec.hp,
    maxHp: spec.hp,
    speed,
    radius: spec.radius,
    height: spec.height,
    attackIn: CONFIG.firstAttackDelay,
    flash: 0,
    dying: null,
    walk: random() * Math.PI * 2,
  });
}

function startReload(state: GameState, events: GameEvent[]): void {
  const gun = GUNS[state.gun];
  if (state.reloadLeft > 0 || state.ammo >= gun.magazine) return;
  state.burstLeft = 0;
  state.reloadLeft = gun.reloadTime;
  events.push({ type: "reload" });
}

/**
 * Fires one shot along the current view. Returns the events, which is empty when the
 * weapon is busy or the game is not running.
 */
export function fire(state: GameState): GameEvent[] {
  if (state.paused || state.phase !== "playing") return [];
  if (state.cooldown > 0 || state.reloadLeft > 0) return [];
  const events: GameEvent[] = [];
  if (state.ammo <= 0) {
    events.push({ type: "dry" });
    startReload(state, events);
    return events;
  }
  const gun = GUNS[state.gun];
  state.cooldown = gun.cooldown;
  fireRound(state, events);
  if (gun.burst > 1 && state.ammo > 0) {
    state.burstLeft = gun.burst - 1;
    state.burstIn = gun.burstGap;
  }
  if (state.ammo === 0) startReload(state, events);
  return events;
}

/** Fires one round of the gun in hand: spends it, and hits the nearest zombie in the sights. */
function fireRound(state: GameState, events: GameEvent[]): void {
  const gun = GUNS[state.gun];
  state.ammo -= 1;
  state.stash[state.gun] = state.ammo;
  events.push({ type: "shot", gun: state.gun });
  const best = aimedZombie(state, state.yaw, gun.spread);
  if (best) {
    const z = best.z;
    const headshot = best.height >= z.height * CONFIG.headFraction;
    z.hp -= gun.damage(best.forward) + (headshot ? 1 : 0);
    z.flash = 0.18;
    if (z.hp <= 0) {
      z.dying = CONFIG.deathTime;
      const points = KINDS[z.kind].points + (headshot ? 50 : 0);
      state.score += points;
      state.kills += 1;
      if (headshot) state.headshots += 1;
      events.push({ type: "kill", id: z.id, headshot, points });
    } else {
      state.score += 10;
      events.push({ type: "hit", id: z.id, headshot });
    }
  }
}

/**
 * Switches to another gun. Its magazine is kept from when it was last held, and it takes a
 * moment to raise. An empty magazine starts reloading.
 */
export function equipGun(state: GameState, gun: GunKind): GameEvent[] {
  if (!GUN_KINDS.includes(gun) || gun === state.gun) return [];
  state.stash[state.gun] = state.ammo;
  state.gun = gun;
  state.ammo = state.stash[gun];
  state.reloadLeft = 0;
  state.burstLeft = 0;
  const events: GameEvent[] = [{ type: "equip", gun }];
  if (state.phase === "playing") {
    state.cooldown = Math.max(state.cooldown, EQUIP_TIME);
    if (state.ammo <= 0) startReload(state, events);
  }
  return events;
}

/** The nearest living zombie on the line of sight, and the height the line meets it at. */
function aimedZombie(
  state: GameState,
  yaw = state.yaw,
  spread = 0,
): { z: Zombie; forward: number; height: number } | null {
  const pitchTan = Math.tan((state.pitch * Math.PI) / 180);
  let best: { z: Zombie; forward: number; height: number } | null = null;
  for (const z of state.zombies) {
    if (!alive(z)) continue;
    const dist = Math.hypot(z.x, z.y);
    const bearing = (Math.atan2(z.x, z.y) * 180) / Math.PI;
    const delta = Math.abs(angleDiff(bearing, yaw));
    if (delta >= 90) continue;
    const rad = (delta * Math.PI) / 180;
    const lateral = dist * Math.sin(rad);
    if (lateral > z.radius + spread) continue;
    const forward = dist * Math.cos(rad);
    const height = CONFIG.eyeHeight + forward * pitchTan;
    if (height < 0 || height > z.height) continue;
    if (!best || forward < best.forward) best = { z, forward, height };
  }
  return best;
}

/**
 * Looses an arrow with a draw strength from 0 to 1. A draw below `arrowMinDraw` does nothing.
 * The arrow flies along the view; if a zombie is on the line of sight it homes in on it and
 * kills it outright when it arrives, whatever its health. `aimOffset` turns the shot that many
 * degrees clockwise from the view, for aiming with the bow pad.
 */
export function shootArrow(state: GameState, draw: number, aimOffset = 0): GameEvent[] {
  if (state.paused || state.phase !== "playing") return [];
  if (!Number.isFinite(draw) || draw < CONFIG.arrowMinDraw || state.arrowCooldown > 0) return [];
  const power = Math.min(1, draw);
  state.arrowCooldown = CONFIG.arrowCooldown;
  const offset = Number.isFinite(aimOffset) ? Math.max(-CONFIG.maxAimOffset, Math.min(CONFIG.maxAimOffset, aimOffset)) : 0;
  const aimYaw = state.yaw + offset;
  const yaw = (aimYaw * Math.PI) / 180;
  const pitch = (state.pitch * Math.PI) / 180;
  const best = aimedZombie(state, aimYaw);
  state.arrows.push({
    id: state.nextId++,
    x: 0,
    y: 0,
    h: CONFIG.eyeHeight,
    dx: Math.sin(yaw) * Math.cos(pitch),
    dy: Math.cos(yaw) * Math.cos(pitch),
    dh: Math.sin(pitch),
    speed: CONFIG.arrowSpeed * (0.55 + 0.45 * power),
    travelled: 0,
    targetId: best ? best.z.id : null,
    headshot: best ? best.height >= best.z.height * CONFIG.headFraction : false,
  });
  return [{ type: "arrow", power }];
}

/** Moves every arrow. An arrow that reaches its zombie kills it. */
function stepArrows(state: GameState, dt: number, events: GameEvent[]): void {
  state.arrowCooldown = Math.max(0, state.arrowCooldown - dt);
  const keep: Arrow[] = [];
  for (const a of state.arrows) {
    const move = a.speed * dt;
    const target = a.targetId === null ? undefined : state.zombies.find((z) => z.id === a.targetId);
    if (target && alive(target)) {
      const th = target.height * (a.headshot ? 0.9 : 0.6);
      const vx = target.x - a.x;
      const vy = target.y - a.y;
      const vh = th - a.h;
      const d = Math.hypot(vx, vy, vh);
      if (d <= move + target.radius * 0.5) {
        target.hp = 0;
        target.flash = 0.18;
        target.dying = CONFIG.deathTime;
        const points = KINDS[target.kind].points + (a.headshot ? 50 : 0);
        state.score += points;
        state.kills += 1;
        if (a.headshot) state.headshots += 1;
        events.push({ type: "kill", id: target.id, headshot: a.headshot, points });
        continue;
      }
      a.dx = vx / d;
      a.dy = vy / d;
      a.dh = vh / d;
    } else {
      a.targetId = null;
    }
    a.x += a.dx * move;
    a.y += a.dy * move;
    a.h += a.dh * move;
    a.travelled += move;
    if (a.travelled < CONFIG.arrowRange && a.h > 0) keep.push(a);
  }
  state.arrows = keep;
}

/** Starts a reload on request, when it is allowed. */
export function reload(state: GameState): GameEvent[] {
  if (state.paused || state.phase !== "playing") return [];
  const events: GameEvent[] = [];
  startReload(state, events);
  return events;
}

/** Advances the game by `dt` seconds (callers should cap `dt` at about 0.05). */
export function step(state: GameState, dt: number, random: () => number): GameEvent[] {
  if (state.paused || state.phase !== "playing" || !(dt > 0)) return [];
  const events: GameEvent[] = [];
  state.time += dt;
  state.cooldown = Math.max(0, state.cooldown - dt);
  stepArrows(state, dt, events);
  if (state.burstLeft > 0 && state.reloadLeft === 0) {
    state.burstIn -= dt;
    if (state.burstIn <= 0) {
      if (state.ammo > 0) {
        fireRound(state, events);
        state.burstLeft -= 1;
        state.burstIn = GUNS[state.gun].burstGap;
      } else state.burstLeft = 0;
      if (state.ammo === 0) startReload(state, events);
    }
  }
  if (state.reloadLeft > 0) {
    state.reloadLeft = Math.max(0, state.reloadLeft - dt);
    if (state.reloadLeft === 0) {
      state.ammo = GUNS[state.gun].magazine;
      state.stash[state.gun] = state.ammo;
      events.push({ type: "reloaded" });
    }
  }

  // Waves: spawn gradually, then a short break once everything is dead.
  const living = state.zombies.filter(alive).length;
  if (state.intermission > 0) {
    state.intermission -= dt;
    if (state.intermission <= 0) events.push(startWave(state, state.wave + 1));
  } else if (state.toSpawn > 0) {
    state.spawnIn -= dt;
    if (state.spawnIn <= 0 && living < CONFIG.maxAlive) {
      spawnZombie(state, random);
      state.toSpawn -= 1;
      state.spawnIn = spawnDelay(state.wave) * (0.6 + random() * 0.8);
    }
  } else if (living === 0) {
    state.intermission = CONFIG.intermission;
    state.health = Math.min(CONFIG.maxHealth, state.health + CONFIG.clearHeal);
    state.stash = fullStash();
    state.ammo = GUNS[state.gun].magazine;
    state.reloadLeft = 0;
    events.push({ type: "cleared", wave: state.wave });
  }

  // Zombies walk toward the player and hit when close.
  const reach = CONFIG.attackRange + CONFIG.attackEpsilon;
  for (const z of state.zombies) {
    z.flash = Math.max(0, z.flash - dt);
    if (z.dying !== null) {
      z.dying -= dt;
      z.attackIn = CONFIG.firstAttackDelay;
      continue;
    }
    const dist = Math.hypot(z.x, z.y);
    if (dist > reach) {
      z.attackIn = CONFIG.firstAttackDelay;
      const move = Math.min(z.speed * dt, dist - CONFIG.attackRange);
      z.x -= (z.x / dist) * move;
      z.y -= (z.y / dist) * move;
      z.walk += z.speed * dt * 2.2;
    } else {
      z.attackIn -= dt;
      if (z.attackIn <= 0) {
        const damage = KINDS[z.kind].damage;
        z.attackIn += CONFIG.attackInterval;
        state.health = Math.max(0, state.health - damage);
        events.push({ type: "hurt", damage });
      }
    }
  }

  // Keep zombies from stacking, without pushing any of them inside the attack range.
  const list = state.zombies.filter(alive);
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = a.radius + b.radius;
        if (d > 0 && d < min) {
          const push = (min - d) / 2;
          a.x -= (dx / d) * push;
          a.y -= (dy / d) * push;
          b.x += (dx / d) * push;
          b.y += (dy / d) * push;
          moved = true;
        }
      }
    }
    for (const z of list) {
      const r = Math.hypot(z.x, z.y);
      if (r < CONFIG.attackRange) {
        if (r > 0) {
          z.x *= CONFIG.attackRange / r;
          z.y *= CONFIG.attackRange / r;
        } else {
          z.y = CONFIG.attackRange;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }

  state.zombies = state.zombies.filter((z) => z.dying === null || z.dying > 0);

  state.health = Math.max(0, Math.min(CONFIG.maxHealth, state.health));
  if (state.health <= 0) {
    state.phase = "over";
    events.push({ type: "over", score: state.score, wave: state.wave });
  }
  return events;
}

/** Living zombies as radar targets, with a label only for the heavy kind. */
export function radarTargets(state: GameState): { x: number; y: number; label?: string }[] {
  return state.zombies.filter(alive).map((z) => {
    const t: { x: number; y: number; label?: string } = { x: z.x, y: z.y };
    const label = RADAR_LABEL[z.kind];
    if (label) t.label = label;
    return t;
  });
}

/**
 * Moves the player by (dx, dy) metres in world coordinates. The player stays at the origin, so
 * the zombies move the opposite way. Returns nothing; positions are updated in place.
 */
export function shiftWorld(state: GameState, dx: number, dy: number): void {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  for (const z of state.zombies) {
    z.x -= dx;
    z.y -= dy;
  }
  for (const a of state.arrows) {
    a.x -= dx;
    a.y -= dy;
  }
}
