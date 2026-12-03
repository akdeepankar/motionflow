import { describe, expect, it } from "vitest";
import { CONFIG, GUNS, createGame, equipGun, fire, shiftWorld, shootArrow, startGame, step, type GameState, type Zombie } from "./logic";

function playing(): GameState {
  const s = createGame();
  startGame(s);
  s.zombies = [];
  s.toSpawn = 0;
  return s;
}

function zombie(s: GameState, x: number, y: number, kind: Zombie["kind"] = "brute"): Zombie {
  const z: Zombie = {
    id: s.nextId++,
    kind,
    x,
    y,
    hp: kind === "brute" ? 5 : 2,
    maxHp: kind === "brute" ? 5 : 2,
    speed: 0,
    radius: kind === "brute" ? 0.85 : 0.55,
    height: kind === "brute" ? 2.4 : 1.9,
    attackIn: 1,
    flash: 0,
    dying: null,
    walk: 0,
  };
  s.zombies.push(z);
  return z;
}

const never = () => 0.5;

describe("arrows", () => {
  it("does nothing for a weak draw, during the cooldown, or when not playing", () => {
    const s = playing();
    expect(shootArrow(s, CONFIG.arrowMinDraw - 0.01)).toEqual([]);
    expect(shootArrow(s, 1)).toEqual([{ type: "arrow", power: 1 }]);
    expect(shootArrow(s, 1)).toEqual([]);
    const lobby = createGame();
    expect(shootArrow(lobby, 1)).toEqual([]);
  });

  it("kills a full-health brute with one arrow when it arrives, not before", () => {
    const s = playing();
    const z = zombie(s, 0, 20);
    shootArrow(s, 1);
    expect(z.dying).toBeNull();
    const events = [];
    for (let i = 0; i < 40 && z.dying === null; i++) events.push(...step(s, 0.02, never));
    expect(z.dying).not.toBeNull();
    expect(events.some((e) => e.type === "kill" && e.id === z.id)).toBe(true);
    expect(s.kills).toBe(1);
    expect(s.arrows).toHaveLength(0);
  });

  it("hits a zombie off to the side when the aim offset points at it", () => {
    const s = playing();
    const z = zombie(s, 10, 17.32);
    shootArrow(s, 1, 30);
    expect(s.arrows[0]!.targetId).toBe(z.id);
    const straight = playing();
    zombie(straight, 10, 17.32);
    shootArrow(straight, 1, 0);
    expect(straight.arrows[0]!.targetId).toBeNull();
  });

  it("flies on and disappears when loosed at nothing", () => {
    const s = playing();
    shootArrow(s, 1);
    expect(s.arrows).toHaveLength(1);
    for (let i = 0; i < 200; i++) step(s, 0.02, never);
    expect(s.arrows).toHaveLength(0);
    expect(s.kills).toBe(0);
  });

  it("moves with the world when the player walks", () => {
    const s = playing();
    shootArrow(s, 1);
    const a = s.arrows[0]!;
    const before = { x: a.x, y: a.y };
    shiftWorld(s, 2, -1);
    expect(a.x).toBeCloseTo(before.x - 2, 9);
    expect(a.y).toBeCloseTo(before.y + 1, 9);
  });
});

describe("guns", () => {
  it("keeps each gun's magazine when switching, and takes a moment to raise", () => {
    const s = playing();
    expect(s.gun).toBe("pistol");
    fire(s);
    const left = s.ammo;
    s.cooldown = 0;
    expect(equipGun(s, "shotgun")).toEqual([{ type: "equip", gun: "shotgun" }]);
    expect(s.ammo).toBe(GUNS.shotgun.magazine);
    expect(fire(s)).toEqual([]);
    equipGun(s, "pistol");
    expect(s.ammo).toBe(left);
  });

  it("the shotgun kills a walker in one shot up close", () => {
    const s = playing();
    equipGun(s, "shotgun");
    step(s, 1, never);
    // Slightly off the line of sight: the spread still catches it.
    const z = zombie(s, 0.9, 6, "walker");
    fire(s);
    expect(z.dying).not.toBeNull();
  });

  it("the rifle fires a three-round burst from one trigger pull", () => {
    const s = playing();
    equipGun(s, "rifle");
    step(s, 1, never);
    const shots = fire(s).filter((e) => e.type === "shot").length;
    let more = 0;
    for (let i = 0; i < 20; i++) more += step(s, 0.02, never).filter((e) => e.type === "shot").length;
    expect(shots + more).toBe(3);
    expect(s.ammo).toBe(GUNS.rifle.magazine - 3);
  });

  it("keeps the gun in hand for the next run", () => {
    const s = playing();
    equipGun(s, "rifle");
    s.phase = "over";
    startGame(s);
    expect(s.gun).toBe("rifle");
    expect(s.ammo).toBe(GUNS.rifle.magazine);
  });
});
