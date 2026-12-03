import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Motion } from "@motionflow/core";
import { FakeClock } from "../../../tests/support/fake-clock";
import { SeededRandom } from "../../../tests/support/seeded-random";
import type { Sfx } from "./audio";
import { HAPTIC_PATTERNS } from "./feedback";
import { wrapDegrees } from "./game/logic";
import { PLAY_LOOK } from "./layouts";
import { GameSession } from "./session";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "./settings";

type Listener = (e: never) => void;

function makeHost(clock: FakeClock) {
  const listeners = new Map<string, Listener[]>();
  const host = {
    pairing: null as { url: string; expiresAt: number } | null,
    on: vi.fn((name: string, fn: Listener) => {
      listeners.set(name, [...(listeners.get(name) ?? []), fn]);
      return () => {};
    }),
    registerMode: vi.fn(),
    setMode: vi.fn(),
    setLayout: vi.fn(),
    feedback: vi.fn(),
    stop: vi.fn(async () => {}),
    refreshPairing: vi.fn(async () => {
      host.pairing = { url: "https://x.test/#t", expiresAt: clock.now() + 60_000 };
    }),
    start: vi.fn(async () => {
      host.pairing = { url: "https://x.test/#t", expiresAt: clock.now() + 60_000 };
      return host.pairing.url;
    }),
  };
  const emit = (name: string, event: unknown): void => {
    for (const fn of listeners.get(name) ?? []) (fn as (e: unknown) => void)(event);
  };
  return { host, emit };
}

function makeSfx() {
  const calls: string[] = [];
  const rec = (name: string) => () => void calls.push(name);
  const sfx: Sfx = {
    unlock: rec("unlock"),
    unlocked: false,
    shot: rec("shot"),
    dry: rec("dry"),
    reload: rec("reload"),
    hit: rec("hit"),
    kill: rec("kill"),
    hurt: rec("hurt"),
    wave: rec("wave"),
    over: rec("over"),
  };
  return { sfx, calls };
}

function makeStorage(initial: Partial<Settings> = {}) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
  if (Object.keys(initial).length > 0) saveSettings({ ...DEFAULT_SETTINGS, ...initial }, storage);
  return storage;
}

function setup(opts: { settings?: Partial<Settings>; storage?: Pick<Storage, "getItem" | "setItem"> } = {}) {
  const clock = new FakeClock();
  const h = makeHost(clock);
  const s = makeSfx();
  const storage = opts.storage ?? makeStorage(opts.settings);
  const rng = new SeededRandom(42);
  const session = new GameSession({
    createHost: () => h.host as unknown as Motion,
    qrSvg: () => "<svg/>",
    random: () => rng.bytes(1)[0]! / 256,
    now: () => clock.now(),
    sfx: s.sfx,
    storage,
  });
  return { clock, session, storage, ...h, ...s };
}

async function connected(opts: Parameters<typeof setup>[0] = {}) {
  const t = setup(opts);
  t.session.start();
  await vi.advanceTimersByTimeAsync(0);
  t.emit("device.connected", { deviceId: "d1" });
  return t;
}

const event = (name: string, payload?: unknown, timestamp?: number) => ({
  name,
  deviceId: "d1",
  payload,
  timestamp,
});

/** Starts a run and ends it in the next frame with the given score. */
function endRun(t: ReturnType<typeof setup>, score: number): void {
  t.session.state.score = score;
  t.session.state.health = 0;
  t.session.update(0.016);
}

const feedbackOfKind = (t: ReturnType<typeof setup>, kind: string) =>
  t.host.feedback.mock.calls.map((c) => c[0] as { kind: string; pattern?: number[] }).filter((m) => m.kind === kind);

describe("session", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("waiting for the zombie models", () => {
    it("holds a START pressed while the models load, and runs it once they are in", async () => {
      const t = await connected();
      t.session.setAssetsReady(false);
      expect(t.session.snapshot().loading).toBe(true);
      t.session.startRun();
      expect(t.session.state.phase).toBe("lobby");
      t.session.setAssetsReady(true);
      expect(t.session.state.phase).toBe("playing");
      expect(t.session.snapshot().loading).toBe(false);
    });

    it("does not start a run by itself when nobody pressed START", async () => {
      const t = await connected();
      t.session.setAssetsReady(false);
      t.session.setAssetsReady(true);
      expect(t.session.state.phase).toBe("lobby");
    });
  });

  describe("restart delay (Req 14.8, 14.9)", () => {
    it("ignores Play again at 1199 ms and accepts it at 1200 ms", async () => {
      const t = await connected();
      t.session.startRun();
      endRun(t, 10);
      expect(t.session.state.phase).toBe("over");
      t.clock.advance(1199);
      t.session.playAgain();
      t.emit("again.down", event("again.down"));
      expect(t.session.state.phase).toBe("over");
      t.clock.advance(1);
      t.emit("again.down", event("again.down"));
      expect(t.session.state.phase).toBe("playing");
      expect(t.session.state.score).toBe(0);
    });
  });

  describe("phone disconnect (Req 14.2, 14.4)", () => {
    it("pauses on disconnect and resumes on reconnect with equal state", async () => {
      const t = await connected();
      t.session.startRun();
      for (let i = 0; i < 5; i++) t.session.update(0.05);
      const before = structuredClone(t.session.state);
      t.emit("device.disconnected", { deviceId: "d1" });
      expect(t.session.paused).toBe(true);
      expect(t.session.snapshot().pause.byPhone).toBe(true);
      for (let i = 0; i < 20; i++) t.session.update(0.05);
      expect(t.session.state).toEqual({ ...before, paused: true });
      t.emit("device.connected", { deviceId: "d1" });
      expect(t.session.paused).toBe(false);
      expect(t.session.state).toEqual(before);
      t.session.update(0.05);
      expect(t.session.state.time).toBeGreaterThan(before.time);
    });
  });

  describe("look fallback (Req 18.2, 18.3, 18.5, 18.6)", () => {
    it("switches to the Look_Joystick layout at exactly 5000 ms without motion", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.update(0.016);
      t.clock.advance(4999);
      t.session.update(0.016);
      expect(t.host.setLayout).not.toHaveBeenCalled();
      expect(t.session.snapshot().lookFallback).toBe(false);
      t.clock.advance(1);
      t.session.update(0.016);
      expect(t.host.setLayout).toHaveBeenCalledWith(PLAY_LOOK);
      expect(t.session.snapshot().lookFallback).toBe(true);
    });

    it("returns to the play mode on a gyroscope sample", async () => {
      const t = await connected();
      t.session.startRun();
      t.clock.advance(5000);
      t.session.update(0.016);
      expect(t.session.snapshot().lookFallback).toBe(true);
      t.session.setLookStick(1, 0);
      t.emit("look", event("look", { x: 0, y: 0 }, 1000));
      expect(t.host.setMode).toHaveBeenLastCalledWith("pistol");
      expect(t.session.snapshot().lookFallback).toBe(false);
      const yaw = t.session.state.yaw;
      t.session.update(0.05);
      expect(t.session.state.yaw).toBe(yaw);
    });

    it("restarts the 5000 ms timer on each motion sample", async () => {
      const t = await connected();
      t.session.startRun();
      t.clock.advance(4000);
      t.emit("look", event("look", { x: 0, y: 0 }, 1000));
      t.clock.advance(4999);
      t.session.update(0.016);
      expect(t.session.snapshot().lookFallback).toBe(false);
      t.clock.advance(1);
      t.session.update(0.016);
      expect(t.session.snapshot().lookFallback).toBe(true);
    });

    it("clears the fallback when the run ends", async () => {
      const t = await connected();
      t.session.startRun();
      t.clock.advance(5000);
      t.session.update(0.016);
      expect(t.session.snapshot().lookFallback).toBe(true);
      endRun(t, 0);
      expect(t.session.snapshot().lookFallback).toBe(false);
    });
  });

  describe("stick (Req 4.1, 4.4, 4.5)", () => {
    it("turns at 90 deg/s times sensitivity and stops on release", async () => {
      const t = await connected({ settings: { sensitivity: 2 } });
      t.session.startRun();
      t.session.setLookStick(1, 0.5);
      t.session.update(0.05);
      expect(t.session.state.yaw).toBeCloseTo(9, 9);
      expect(t.session.state.pitch).toBeCloseTo(4.5, 9);
      t.session.setLookStick(0, 0);
      t.session.update(0.05);
      expect(t.session.state.yaw).toBeCloseTo(9, 9);
      expect(t.session.state.pitch).toBeCloseTo(4.5, 9);
    });

    it("clamps stick values to [-1, 1] and ignores non-finite ones", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.setLookStick(9, Number.NaN);
      t.session.update(0.05);
      expect(t.session.state.yaw).toBeCloseTo(4.5, 9);
      expect(t.session.state.pitch).toBe(0);
    });
  });

  describe("gyroscope (Req 3.2, 3.3, 3.4, 3.9)", () => {
    it.each([
      { invertYaw: false, yaw: -30 },
      { invertYaw: true, yaw: 30 },
    ])("turns from the palm rotation rate, sign table %j", async ({ invertYaw, yaw }) => {
      const t = await connected({ settings: { invertYaw } });
      t.session.startRun();
      t.session.lookRate({ beta: 0, gamma: 0, alpha: 20 }, 0.5);
      expect(t.session.state.yaw).toBeCloseTo(wrapDegrees(yaw), 9);
      expect(t.session.state.pitch).toBe(0);
    });
    it("follows the beta angle for up and down, measured from the last Recenter", async () => {
      const t = await connected();
      t.session.startRun();
      t.emit("tilt", event("tilt", { pitch: 20, roll: 0 }));
      expect(t.session.state.pitch).toBeCloseTo(20, 9);
      t.session.lookRate({ beta: 50, gamma: 0, alpha: 0 }, 1);
      expect(t.session.state.pitch).toBeCloseTo(20, 9);
      t.session.recenter();
      t.emit("tilt", event("tilt", { pitch: 15, roll: 0 }));
      expect(t.session.state.pitch).toBeCloseTo(-5, 9);
      t.emit("tilt", event("tilt", { pitch: 80, roll: 0 }));
      expect(t.session.state.pitch).toBeCloseTo(35, 9);
    });
    it("without tilt samples, moves up and down from the beta rate and ignores gamma", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.lookRate({ beta: 10, gamma: -30, alpha: 0 }, 1);
      expect(t.session.state.yaw).toBe(0);
      expect(t.session.state.pitch).toBeCloseTo(10, 9);
      t.session.lookRate({ beta: -10, gamma: 0, alpha: 0 }, 1);
      expect(t.session.state.pitch).toBeCloseTo(0, 9);
    });
    it("follows three times the alpha angle for left and right, and then ignores the alpha rate", async () => {
      const t = await connected();
      t.session.startRun();
      t.emit("tilt", event("tilt", { pitch: 0, roll: 0, heading: 10 }));
      expect(t.session.state.yaw).toBe(0);
      t.emit("tilt", event("tilt", { pitch: 0, roll: 0, heading: 355 }));
      expect(t.session.state.yaw).toBeCloseTo(45, 9);
      t.emit("tilt", event("tilt", { pitch: 0, roll: 0, heading: 25 }));
      expect(t.session.state.yaw).toBeCloseTo(wrapDegrees(-45), 9);
      t.session.lookRate({ beta: 0, gamma: 0, alpha: 50 }, 1);
      expect(t.session.state.yaw).toBeCloseTo(wrapDegrees(-45), 9);
    });
    it("ignores rates below 0.25 deg/s and applies exactly 0.25 (yaw has a gain of 3)", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.lookRate({ beta: 0, gamma: 0, alpha: -0.24 }, 1);
      expect(t.session.state.yaw).toBe(0);
      t.session.lookRate({ beta: 0, gamma: 0, alpha: -0.25 }, 1);
      expect(t.session.state.yaw).toBeCloseTo(0.75, 9);
    });
    it("scales by sensitivity and does nothing outside play or while paused", async () => {
      const t = await connected({ settings: { sensitivity: 3 } });
      t.session.lookRate({ beta: 0, gamma: 0, alpha: -10 }, 1);
      expect(t.session.state.yaw).toBe(0);
      t.session.startRun();
      t.session.lookRate({ beta: 0, gamma: 0, alpha: -10 }, 1);
      expect(t.session.state.yaw).toBeCloseTo(90, 9);
      t.session.togglePause();
      t.session.lookRate({ beta: 0, gamma: 0, alpha: -10 }, 1);
      expect(t.session.state.yaw).toBeCloseTo(90, 9);
    });
  });
  describe("bow", () => {
    it("switches screens with the weapon dial and looses an arrow when the pull is let go", async () => {
      const t = await connected();
      t.session.startRun();
      t.emit("weapon", event("weapon", { value: 3 }));
      expect(t.session.weapon).toBe("bow");
      expect(t.host.setMode).toHaveBeenLastCalledWith("bow");
      t.emit("draw", event("draw", { x: 0, y: -0.5 }));
      t.emit("draw", event("draw", { x: 0, y: -0.9 }));
      expect(t.session.draw).toBeCloseTo(0.9, 9);
      expect(t.session.state.arrows).toHaveLength(0);
      t.emit("draw", event("draw", { x: 0, y: 0 }));
      expect(t.session.draw).toBe(0);
      expect(t.session.state.arrows).toHaveLength(1);
      t.emit("weapon", event("weapon", { value: 2 }));
      expect(t.session.weapon).toBe("rifle");
      expect(t.session.state.gun).toBe("rifle");
      expect(t.host.setMode).toHaveBeenLastCalledWith("rifle");
      t.emit("weapon", event("weapon", { value: 0 }));
      expect(t.session.weapon).toBe("pistol");
      expect(t.host.setMode).toHaveBeenLastCalledWith("pistol");
    });
    it("lets the player walk as far as they like in one direction", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.setWeapon("rifle");
      t.session.setMove(0, 1);
      // 25 s at walking speed is about 100 m, far beyond the old 9 m limit.
      for (let i = 0; i < 500; i++) t.session.update(0.05);
      expect(Math.hypot(t.session.player.x, t.session.player.y)).toBeGreaterThan(60);
    });
    it("walks when the bow pad is pushed forward, without drawing or shooting", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.setWeapon("bow");
      t.emit("draw", event("draw", { x: 0, y: 0.9 }));
      expect(t.session.draw).toBe(0);
      t.session.update(0.05);
      t.session.update(0.05);
      expect(Math.hypot(t.session.player.x, t.session.player.y)).toBeGreaterThan(0.2);
      t.emit("draw", event("draw", { x: 0, y: 0 }));
      expect(t.session.state.arrows).toHaveLength(0);
    });
    it("aims the bow sideways with the angle of the pull", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.setWeapon("bow");
      // Pulled down and to the left: the arrow points up and to the right.
      t.emit("draw", event("draw", { x: -0.5, y: -0.5 }));
      expect(t.session.aimOffset).toBeGreaterThan(20);
      t.emit("draw", event("draw", { x: 0, y: 0 }));
      expect(t.session.aimOffset).toBe(0);
      const a = t.session.state.arrows[0]!;
      // Heading of the arrow, clockwise from north.
      const heading = (Math.atan2(a.dx, a.dy) * 180) / Math.PI;
      expect(heading).toBeGreaterThan(20);
    });
    it("does not loose an arrow for a tiny pull", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.setWeapon("bow");
      t.emit("draw", event("draw", { x: 0.1, y: -0.1 }));
      t.emit("draw", event("draw", { x: 0, y: 0 }));
      expect(t.session.state.arrows).toHaveLength(0);
    });
  });
  describe("recenter (Req 5.1, 5.2, 5.3, 5.4)", () => {
    it("levels the view and shows one toast, restarted on repeat, from the phone button", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.lookPixels(0, -100);
      expect(t.session.state.pitch).toBeGreaterThan(0);
      t.emit("recenter.down", event("recenter.down"));
      expect(t.session.state.pitch).toBe(0);
      expect(t.session.fx.toast).toEqual({ text: "View recentered", left: 1 });
      t.session.update(0.05);
      t.session.update(0.05);
      expect(t.session.fx.toast!.left).toBeCloseTo(0.9, 9);
      t.emit("recenter.down", event("recenter.down"));
      expect(t.session.fx.toast).toEqual({ text: "View recentered", left: 1 });
    });

    it("works from the keyboard (recenter()) without a phone and expires after 1 s", () => {
      const t = setup();
      t.session.state.pitch = 12;
      t.session.recenter();
      expect(t.session.state.pitch).toBe(0);
      expect(t.session.fx.toast?.text).toBe("View recentered");
      for (let i = 0; i < 20; i++) t.session.update(0.05);
      expect(t.session.fx.toast).toBeNull();
    });

    it("ignores the phone button when no phone is connected", async () => {
      const t = setup();
      t.session.start();
      await vi.advanceTimersByTimeAsync(0);
      t.emit("recenter.down", event("recenter.down"));
      expect(t.session.fx.toast).toBeNull();
    });

    it("stores the tilt neutral from a sample at most 1000 ms old", async () => {
      const t = await connected();
      t.emit("tilt", event("tilt", { pitch: 50, roll: 10 }));
      t.clock.advance(1000);
      t.session.recenter();
      t.emit("tilt", event("tilt", { pitch: 55, roll: 8 }));
      expect(t.session.tiltOffset()).toEqual({ pitch: 5, roll: -2 });
    });

    it("keeps the old neutral when the tilt sample is older than 1000 ms", async () => {
      const t = await connected();
      t.emit("tilt", event("tilt", { pitch: 50, roll: 10 }));
      t.clock.advance(1001);
      t.session.recenter();
      expect(t.session.tiltOffset()).toEqual({ pitch: 50, roll: 10 });
    });
  });

  describe("pause (Req 14.2)", () => {
    it("toggles during play and freezes the game", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.update(0.05);
      const time = t.session.state.time;
      t.session.togglePause();
      expect(t.session.snapshot().pause).toEqual({ byPlayer: true, byPhone: false });
      t.session.update(0.05);
      t.session.pressFire();
      expect(t.session.state.time).toBe(time);
      expect(t.session.state.ammo).toBe(8);
      t.session.togglePause();
      expect(t.session.paused).toBe(false);
      t.session.update(0.05);
      expect(t.session.state.time).toBeGreaterThan(time);
    });

    it("does nothing in the lobby and clears when the run ends", async () => {
      const t = await connected();
      t.session.togglePause();
      expect(t.session.paused).toBe(false);
      t.session.startRun();
      t.session.togglePause();
      t.session.resume();
      expect(t.session.paused).toBe(false);
    });
  });

  describe("best score (Req 15.4, 15.6)", () => {
    it("flags a strictly higher score and stores it; an equal score is not a new best", async () => {
      const t = await connected({ settings: { best: 100 } });
      t.session.startRun();
      endRun(t, 150);
      expect(t.session.snapshot().newBest).toBe(true);
      expect(t.session.snapshot().best).toBe(150);
      expect(loadSettings(t.storage).best).toBe(150);
      t.clock.advance(1200);
      t.session.playAgain();
      expect(t.session.snapshot().newBest).toBe(false);
      endRun(t, 150);
      expect(t.session.snapshot().newBest).toBe(false);
      expect(t.session.snapshot().best).toBe(150);
    });

    it("does not flag a lower score", async () => {
      const t = await connected({ settings: { best: 100 } });
      t.session.startRun();
      endRun(t, 40);
      expect(t.session.snapshot().newBest).toBe(false);
      expect(loadSettings(t.storage).best).toBe(100);
    });
  });

  describe("sound and haptic gating (Req 9.7, 9.8, 12.6)", () => {
    it("plays desktop sounds only when sound is on", async () => {
      const on = await connected();
      on.session.startRun();
      on.session.pressFire();
      endRun(on, 0);
      expect(on.calls).toEqual(expect.arrayContaining(["wave", "shot", "over"]));

      const off = await connected({ settings: { sound: false } });
      off.session.startRun();
      off.session.pressFire();
      endRun(off, 0);
      expect(off.calls).toEqual([]);
    });

    it("sends phone haptics only when haptics is on", async () => {
      const on = await connected();
      on.session.startRun();
      on.session.update(0.016);
      expect(feedbackOfKind(on, "haptic")).toHaveLength(1);

      const off = await connected({ settings: { haptics: false } });
      off.session.startRun();
      off.session.pressFire();
      endRun(off, 0);
      expect(feedbackOfKind(off, "haptic")).toEqual([]);
    });

    it("sends at most one haptic per frame, the highest priority one", async () => {
      const t = await connected();
      t.session.startRun();
      t.session.pressFire();
      t.session.state.health = 0;
      t.session.update(0.016);
      const haptics = feedbackOfKind(t, "haptic");
      expect(haptics).toHaveLength(1);
      expect(haptics[0]!.pattern).toEqual(HAPTIC_PATTERNS.over);
      t.host.feedback.mockClear();
      t.session.update(0.016);
      expect(feedbackOfKind(t, "haptic")).toEqual([]);
    });
  });

  describe("sound hint (Req 15.8)", () => {
    it("shows the hint until the first interaction, then unlocks audio", () => {
      const t = setup();
      expect(t.session.snapshot().soundHint).toBe(true);
      t.session.noteInteraction();
      expect(t.session.snapshot().soundHint).toBe(false);
      expect(t.calls).toEqual(["unlock"]);
      t.session.noteInteraction();
      expect(t.session.snapshot().soundHint).toBe(false);
    });
  });

  describe("storage failure", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };

    it("starts with defaults and still applies settings and a new best", async () => {
      const t = await connected({ storage: broken });
      expect(t.session.settings).toEqual(DEFAULT_SETTINGS);
      expect(() => t.session.updateSettings({ sensitivity: 2, invertYaw: true })).not.toThrow();
      expect(t.session.settings.sensitivity).toBe(2);
      expect(t.session.settings.invertYaw).toBe(true);
      t.session.startRun();
      expect(() => endRun(t, 70)).not.toThrow();
      expect(t.session.snapshot().newBest).toBe(true);
      expect(t.session.snapshot().best).toBe(70);
    });
  });
});
