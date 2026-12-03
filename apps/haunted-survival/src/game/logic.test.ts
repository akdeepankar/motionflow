import { describe, expect, it } from "vitest";
import {
  CONFIG,
  angleDiff,
  createGame,
  fire,
  bruteChance,
  look,
  radarTargets,
  reload,
  setPaused,
  startGame,
  step,
  waveSize,
  wrapDegrees,
  type GameState,
  type Zombie,
} from "./logic";

const rng = () => 0.5;

function playing(): GameState {
  const s = createGame();
  startGame(s);
  s.toSpawn = 0;
  s.intermission = 0;
  return s;
}

function zombie(s: GameState, x: number, y: number, over: Partial<Zombie> = {}): Zombie {
  const z: Zombie = {
    id: s.nextId++,
    kind: "walker",
    x,
    y,
    hp: 2,
    maxHp: 2,
    speed: 1,
    radius: 0.55,
    height: 1.9,
    attackIn: 0.5,
    flash: 0,
    dying: null,
    walk: 0,
    ...over,
  };
  s.zombies.push(z);
  return z;
}

describe("angles", () => {
  it("wraps into [0, 360)", () => {
    expect(wrapDegrees(-90)).toBe(270);
    expect(wrapDegrees(360)).toBe(0);
    expect(wrapDegrees(725)).toBe(5);
  });
  it("takes the short way round", () => {
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(350, 10)).toBe(-20);
  });
});

describe("look", () => {
  it("turns clockwise and clamps pitch", () => {
    const s = createGame();
    look(s, 90, 100);
    expect(s.yaw).toBe(90);
    expect(s.pitch).toBe(CONFIG.maxPitch);
    look(s, -100, -200);
    expect(s.yaw).toBe(350);
    expect(s.pitch).toBe(-CONFIG.maxPitch);
  });
  it("ignores non-finite input", () => {
    const s = createGame();
    look(s, NaN, Infinity);
    expect(s.yaw).toBe(0);
    expect(s.pitch).toBe(0);
  });
});

describe("fire", () => {
  it("does nothing outside a running game", () => {
    expect(fire(createGame())).toEqual([]);
  });

  it("kills a walker in front with two body shots", () => {
    const s = playing();
    const z = zombie(s, 0, 10);
    expect(fire(s).map((e) => e.type)).toContain("hit");
    s.cooldown = 0;
    const events = fire(s);
    expect(events.some((e) => e.type === "kill")).toBe(true);
    expect(z.dying).not.toBeNull();
    expect(s.kills).toBe(1);
    expect(s.score).toBeGreaterThanOrEqual(100);
  });

  it("misses a zombie off to the side or behind", () => {
    const s = playing();
    zombie(s, 6, 10);
    zombie(s, 0, -10);
    expect(fire(s).map((e) => e.type)).toEqual(["shot"]);
  });

  it("hits the nearest zombie on the line", () => {
    const s = playing();
    const far = zombie(s, 0, 20);
    const near = zombie(s, 0, 8);
    fire(s);
    expect(near.hp).toBe(1);
    expect(far.hp).toBe(2);
  });

  it("scores a headshot when aiming high enough", () => {
    const s = playing();
    const z = zombie(s, 0, 10);
    // Aim so the ray passes about 1.7 m up at 10 m (the head zone starts near 1.5 m).
    look(s, 0, (Math.atan(0.5 / 10) * 180) / Math.PI);
    const events = fire(s);
    expect(events.some((e) => e.type === "kill" && e.headshot)).toBe(true);
    expect(z.dying).not.toBeNull();
  });

  it("passes over a zombie when aiming too high", () => {
    const s = playing();
    zombie(s, 0, 10);
    look(s, 0, 20);
    expect(fire(s).map((e) => e.type)).toEqual(["shot"]);
  });

  it("respects the cooldown, empties the magazine and reloads", () => {
    const s = playing();
    expect(fire(s).length).toBeGreaterThan(0);
    expect(fire(s)).toEqual([]);
    for (let i = 0; i < CONFIG.magazine - 1; i++) {
      s.cooldown = 0;
      fire(s);
    }
    expect(s.ammo).toBe(0);
    expect(s.reloadLeft).toBeGreaterThan(0);
    s.cooldown = 0;
    expect(fire(s)).toEqual([]);
    const events = step(s, CONFIG.reloadTime + 0.01, rng);
    expect(events.some((e) => e.type === "reloaded")).toBe(true);
    expect(s.ammo).toBe(CONFIG.magazine);
  });
});

describe("step", () => {
  it("moves zombies toward the player and never past the attack range", () => {
    const s = playing();
    const z = zombie(s, 0, 10, { speed: 2 });
    step(s, 0.05, rng);
    expect(z.y).toBeLessThan(10);
    for (let i = 0; i < 400; i++) step(s, 0.05, rng);
    expect(Math.hypot(z.x, z.y)).toBeGreaterThanOrEqual(CONFIG.attackRange - 1e-9);
  });

  it("hurts the player in range once per second and ends the game at zero", () => {
    const s = playing();
    zombie(s, 0, 1, { kind: "brute", hp: 5, maxHp: 5, radius: 0.85, height: 2.4 });
    const hurts: number[] = [];
    let over = false;
    for (let i = 0; i < 400 && !over; i++) {
      for (const e of step(s, 0.05, rng)) {
        if (e.type === "hurt") hurts.push(e.damage);
        if (e.type === "over") over = true;
      }
    }
    expect(hurts.every((d) => d === 20)).toBe(true);
    expect(over).toBe(true);
    expect(s.phase).toBe("over");
    expect(s.health).toBe(0);
  });

  it("spawns a full wave, then rests, then starts the next wave", () => {
    const s = createGame();
    startGame(s);
    const waves: number[] = [];
    let spawned = 0;
    for (let i = 0; i < 4000 && s.wave < 2; i++) {
      for (const e of step(s, 0.05, rng)) if (e.type === "wave") waves.push(e.wave);
      spawned += s.zombies.length;
      // Remove zombies the instant they appear so the wave can clear.
      s.zombies = [];
    }
    expect(spawned).toBe(6);
    expect(s.wave).toBe(2);
    expect(waves).toEqual([2]);
  });

  it("removes zombies after the death animation", () => {
    const s = playing();
    zombie(s, 0, 10, { dying: 0.1 });
    step(s, 0.2, rng);
    expect(s.zombies).toHaveLength(0);
  });
});

describe("radarTargets", () => {
  it("lists living zombies and labels brutes", () => {
    const s = playing();
    zombie(s, 1, 2);
    zombie(s, 3, 4, { kind: "brute" });
    zombie(s, 5, 6, { dying: 0.5 });
    expect(radarTargets(s)).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4, label: "B" }]);
  });
});

/** Keeps the wave from counting as cleared, without being on the firing line. */
function anchor(s: GameState): void {
  zombie(s, 0, -100, { speed: 0 });
}

describe("firing examples", () => {
  it("kills a walker with two body shots (10 then 100 points)", () => {
    const s = playing();
    const z = zombie(s, 0, 10);
    expect(fire(s)).toEqual([{ type: "shot", gun: "pistol" }, { type: "hit", id: z.id, headshot: false }]);
    expect(z.hp).toBe(1);
    s.cooldown = 0;
    expect(fire(s)).toContainEqual({ type: "kill", id: z.id, headshot: false, points: 100 });
    expect(s.score).toBe(110);
    expect(s.headshots).toBe(0);
  });

  it("kills a walker with one headshot for 150 points", () => {
    const s = playing();
    const z = zombie(s, 0, 10);
    look(s, 0, 3);
    expect(fire(s)).toContainEqual({ type: "kill", id: z.id, headshot: true, points: 150 });
    expect(s.headshots).toBe(1);
    expect(s.score).toBe(150);
  });

  it("misses to the side with only a shot event and no score", () => {
    const s = playing();
    const z = zombie(s, 3, 10);
    expect(fire(s)).toEqual([{ type: "shot", gun: "pistol" }]);
    expect(z.hp).toBe(2);
    expect(s.score).toBe(0);
  });

  it("dry fire starts a reload without a Shot", () => {
    const s = playing();
    s.ammo = 0;
    expect(fire(s)).toEqual([{ type: "dry" }, { type: "reload" }]);
    expect(s.reloadLeft).toBe(CONFIG.reloadTime);
    expect(s.ammo).toBe(0);
    expect(s.cooldown).toBe(0);
  });
});

describe("timing examples", () => {
  it("allows the next shot after 0.28 s", () => {
    const s = playing();
    anchor(s);
    fire(s);
    step(s, 0.27, rng);
    expect(fire(s)).toEqual([]);
    step(s, 0.02, rng);
    expect(fire(s).map((e) => e.type)).toEqual(["shot"]);
  });

  it("completes a reload at 1.3 s", () => {
    const s = playing();
    anchor(s);
    s.ammo = 1;
    fire(s);
    expect(s.reloadLeft).toBe(1.3);
    expect(step(s, 1.29, rng).some((e) => e.type === "reloaded")).toBe(false);
    expect(s.ammo).toBe(0);
    expect(step(s, 0.02, rng)).toContainEqual({ type: "reloaded" });
    expect(s.ammo).toBe(CONFIG.magazine);
    expect(s.reloadLeft).toBe(0);
  });

  it("first attack at 0.5 s, then every 1.0 s", () => {
    const s = playing();
    zombie(s, 0, CONFIG.attackRange);
    const hurtTimes: number[] = [];
    for (let i = 0; i < 16; i++) {
      for (const e of step(s, 0.25, rng)) if (e.type === "hurt") hurtTimes.push(s.time);
    }
    expect(hurtTimes).toEqual([0.5, 1.5, 2.5, 3.5]);
    expect(s.health).toBe(60);
  });

  it("resets the attack timer when the zombie leaves range", () => {
    const s = playing();
    const z = zombie(s, 0, CONFIG.attackRange, { speed: 0 });
    step(s, 0.3, rng);
    expect(z.attackIn).toBeCloseTo(0.2);
    z.y = 5;
    step(s, 0.01, rng);
    expect(z.attackIn).toBe(CONFIG.firstAttackDelay);
    z.y = CONFIG.attackRange;
    expect(step(s, 0.45, rng).some((e) => e.type === "hurt")).toBe(false);
    expect(step(s, 0.1, rng).some((e) => e.type === "hurt")).toBe(true);
  });

  it("removes a dying zombie at 0.9 s", () => {
    const s = playing();
    anchor(s);
    const z = zombie(s, 0, 10, { speed: 0 });
    z.hp = 1;
    fire(s);
    expect(z.dying).toBe(CONFIG.deathTime);
    step(s, 0.85, rng);
    expect(s.zombies).toContain(z);
    step(s, 0.06, rng);
    expect(s.zombies).not.toContain(z);
  });

  it("separates overlapping zombies when a feasible arrangement exists", () => {
    const s = playing();
    const a = zombie(s, -0.5, 5, { speed: 0 });
    const b = zombie(s, 0.5, 5, { speed: 0 });
    step(s, 0.05, rng);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.radius + b.radius - 1e-9);
    expect(Math.hypot(a.x, a.y)).toBeGreaterThanOrEqual(CONFIG.attackRange);
    expect(Math.hypot(b.x, b.y)).toBeGreaterThanOrEqual(CONFIG.attackRange);
  });
});

describe("waves and health examples", () => {
  it("bruteChance for waves 1 to 12", () => {
    const expected = [0, 0, 0.15, 0.18, 0.21, 0.24, 0.27, 0.3, 0.33, 0.36, 0.39, 0.4];
    for (let w = 1; w <= 12; w++) expect(bruteChance(w)).toBeCloseTo(expected[w - 1]!, 10);
  });

  it("starts wave 1 with 6 zombies to spawn and a 1.5 s delay", () => {
    const s = createGame();
    const events = startGame(s);
    expect(events).toEqual([{ type: "start" }, { type: "wave", wave: 1 }]);
    expect([s.wave, s.toSpawn, s.spawnIn, s.intermission]).toEqual([1, waveSize(1), 1.5, 0]);
  });

  it("starts the next wave after the intermission", () => {
    const s = playing();
    anchor(s);
    s.intermission = 0.1;
    expect(step(s, 0.2, rng)).toContainEqual({ type: "wave", wave: 2 });
    expect([s.wave, s.toSpawn, s.spawnIn, s.intermission]).toEqual([2, 8, 1.5, 0]);
  });

  it("heals 15 on clear and caps health at 100", () => {
    const low = playing();
    low.health = 50;
    expect(step(low, 0.05, rng)).toContainEqual({ type: "cleared", wave: 1 });
    expect(low.health).toBe(65);
    expect(low.intermission).toBe(CONFIG.intermission);
    const high = playing();
    high.health = 95;
    step(high, 0.05, rng);
    expect(high.health).toBe(100);
  });
});

describe("paused guards", () => {
  it("fire, reload, look and step change nothing while paused", () => {
    const s = playing();
    zombie(s, 0, 10);
    s.ammo = 3;
    setPaused(s, true);
    const before = structuredClone(s);
    expect(fire(s)).toEqual([]);
    expect(reload(s)).toEqual([]);
    look(s, 40, 10);
    expect(step(s, 0.05, rng)).toEqual([]);
    expect(s).toEqual(before);
  });
});
