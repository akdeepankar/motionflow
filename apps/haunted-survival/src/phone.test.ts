import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InputEvent, Motion } from "@motionflow/core";
import { FakeClock } from "../../../tests/support/fake-clock";
import { createPhoneLink, type LinkState, type PhoneHandlers } from "./phone";

const SECRET = "SECRET-TOKEN-123";
const TTL = 60_000;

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
      host.pairing = { url: `https://x.test/#${SECRET}`, expiresAt: clock.now() + TTL };
    }),
    start: vi.fn(async () => {
      host.pairing = { url: `https://x.test/#${SECRET}`, expiresAt: clock.now() + TTL };
      return host.pairing.url;
    }),
  };
  const emit = (name: string, event: unknown): void => {
    for (const fn of listeners.get(name) ?? []) (fn as (e: unknown) => void)(event);
  };
  return { host, emit };
}

function makeHandlers() {
  const states: LinkState[] = [];
  const handlers = {
    onChange: vi.fn((s: LinkState) => void states.push(s)),
    onLook: vi.fn(),
    onTilt: vi.fn(),
    onStick: vi.fn(),
    onMove: vi.fn(),
    onDraw: vi.fn(),
    onWeapon: vi.fn(),
    onFire: vi.fn(),
    onStart: vi.fn(),
    onAgain: vi.fn(),
    onReload: vi.fn(),
    onRecenter: vi.fn(),
  } satisfies PhoneHandlers;
  return { handlers, states };
}

const input = (name: string, deviceId: string, payload?: unknown, timestamp?: number): InputEvent =>
  ({ name, deviceId, payload, timestamp }) as unknown as InputEvent;

async function setup() {
  const clock = new FakeClock();
  const h = makeHost(clock);
  const { handlers, states } = makeHandlers();
  const createHost = vi.fn(() => h.host as unknown as Motion);
  const link = createPhoneLink(
    { createHost, qrSvg: (t) => `<svg data-len="${t.length}"/>`, now: () => clock.now() },
    handlers,
  );
  const tickSeconds = async (s: number): Promise<void> => {
    for (let i = 0; i < s; i++) {
      clock.advance(1000);
      await vi.advanceTimersByTimeAsync(1000);
    }
  };
  return { clock, ...h, handlers, states, createHost, link, tickSeconds };
}

async function connected(deviceId = "d1") {
  const s = await setup();
  s.link.start();
  await vi.advanceTimersByTimeAsync(0);
  s.emit("device.connected", { deviceId });
  return s;
}

const last = <T>(xs: T[]): T => xs[xs.length - 1]!;

describe("phone link", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("calls start() once and shows the QR after it resolves", async () => {
    const s = await setup();
    s.link.start();
    expect(s.host.start).toHaveBeenCalledTimes(1);
    expect(last(s.states).status).toBe("starting");
    expect(last(s.states).qrSvg).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.host.start).toHaveBeenCalledTimes(1);
    expect(last(s.states).status).toBe("waiting");
    expect(last(s.states).qrSvg).toContain("<svg");
    expect(last(s.states).secondsLeft).toBe(60);
  });

  it("counts down each second and refreshes at expiry", async () => {
    const s = await setup();
    s.link.start();
    await vi.advanceTimersByTimeAsync(0);
    await s.tickSeconds(10);
    expect(last(s.states).secondsLeft).toBe(50);
    expect(s.host.refreshPairing).not.toHaveBeenCalled();
    await s.tickSeconds(50);
    expect(s.host.refreshPairing).toHaveBeenCalledTimes(1);
    expect(last(s.states).secondsLeft).toBe(60);
  });

  it("connects, then disconnects back to waiting with a refreshed code", async () => {
    const s = await connected();
    expect(last(s.states).status).toBe("connected");
    expect(last(s.states).everConnected).toBe(true);
    expect(s.link.connected).toBe(true);
    s.emit("device.disconnected", { deviceId: "d1" });
    await vi.advanceTimersByTimeAsync(0);
    expect(last(s.states).status).toBe("waiting");
    expect(last(s.states).everConnected).toBe(true);
    expect(s.link.connected).toBe(false);
    expect(s.host.refreshPairing).toHaveBeenCalledTimes(1);
  });

  it("ignores a second device", async () => {
    const s = await connected("d1");
    s.emit("device.connected", { deviceId: "d2" });
    s.emit("button.fire", input("button.fire", "d2"));
    expect(s.handlers.onFire).not.toHaveBeenCalled();
    s.emit("device.disconnected", { deviceId: "d2" });
    expect(s.link.connected).toBe(true);
    expect(last(s.states).status).toBe("connected");
    s.emit("button.fire", input("button.fire", "d1"));
    expect(s.handlers.onFire).toHaveBeenCalledTimes(1);
  });

  it("drops input when no phone is connected", async () => {
    const s = await setup();
    s.link.start();
    await vi.advanceTimersByTimeAsync(0);
    s.emit("button.fire", input("button.fire", "d1"));
    s.emit("start.down", input("start.down", "d1"));
    expect(s.handlers.onFire).not.toHaveBeenCalled();
    expect(s.handlers.onStart).not.toHaveBeenCalled();
  });

  it("routes button inputs to their handlers", async () => {
    const s = await connected();
    for (const n of ["start.down", "reload.down", "recenter.down", "again.down"]) {
      s.emit(n, input(n, "d1"));
    }
    expect(s.handlers.onStart).toHaveBeenCalledTimes(1);
    expect(s.handlers.onReload).toHaveBeenCalledTimes(1);
    expect(s.handlers.onRecenter).toHaveBeenCalledTimes(1);
    expect(s.handlers.onAgain).toHaveBeenCalledTimes(1);
  });

  describe("payload sanitizing", () => {
    const bad: [string, unknown, { x: number; y: number }][] = [
      ["missing", undefined, { x: 0, y: 0 }],
      ["NaN", { x: Number.NaN, y: 2 }, { x: 0, y: 2 }],
      ["Infinity", { x: Number.POSITIVE_INFINITY, y: Number.NEGATIVE_INFINITY }, { x: 0, y: 0 }],
      ["wrong type", { x: "1", y: null }, { x: 0, y: 0 }],
      ["not an object", 7, { x: 0, y: 0 }],
      ["extra fields", { x: 3, y: 4, z: 5, evil: "x" }, { x: 3, y: 4 }],
    ];

    it.each(bad)("look: %s", async (_n, payload, want) => {
      const s = await connected();
      s.emit("look", input("look", "d1", payload, 1000));
      expect(s.handlers.onLook).toHaveBeenCalledTimes(1);
      const [rate] = s.handlers.onLook.mock.calls[0]!;
      expect(rate).toEqual({ beta: want.x, gamma: want.y, alpha: want.x === 3 ? 5 : 0 });
    });

    it.each(bad)("tilt: %s", async (_n, payload, want) => {
      const s = await connected();
      s.emit("tilt", input("tilt", "d1", payload && typeof payload === "object" ? { pitch: (payload as { x?: unknown }).x, roll: (payload as { y?: unknown }).y } : payload));
      expect(s.handlers.onTilt).toHaveBeenCalledWith({ pitch: want.x, roll: want.y });
    });

    it("stick: out of range, bad values and extra fields", async () => {
      const s = await connected();
      s.emit("stick", input("stick", "d1", { x: 0.5, y: -0.5, extra: 1 }));
      s.emit("stick", input("stick", "d1", { x: 5, y: Number.NaN }));
      s.emit("stick", input("stick", "d1", undefined));
      expect(s.handlers.onStick.mock.calls.map((c) => c[0])).toEqual([
        { x: 0.5, y: -0.5 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ]);
    });

    it("marks motion live on the first sample only", async () => {
      const s = await connected();
      expect(last(s.states).motionLive).toBe(false);
      s.emit("look", input("look", "d1", { x: 1, y: 1 }, 1000));
      const count = s.states.length;
      expect(last(s.states).motionLive).toBe(true);
      s.emit("look", input("look", "d1", { x: 1, y: 1 }, 1040));
      expect(s.states.length).toBe(count);
    });
  });

  it("caps the gyroscope gap at 0.15 s and treats a bad timestamp as gap 0", async () => {
    const s = await connected();
    const seconds = (): number[] => s.handlers.onLook.mock.calls.map((c) => c[1] as number);
    s.emit("look", input("look", "d1", { x: 1, y: 1 }, 1000));
    s.emit("look", input("look", "d1", { x: 1, y: 1 }, 1040));
    s.emit("look", input("look", "d1", { x: 1, y: 1 }, 6040));
    s.emit("look", input("look", "d1", { x: 1, y: 1 }, 6000)); // backwards
    s.emit("look", input("look", "d1", { x: 1, y: 1 }, Number.NaN));
    s.emit("look", input("look", "d1", { x: 1, y: 1 }, 7000));
    const [a, b, c, d, e, f] = seconds();
    expect(a).toBe(0);
    expect(b).toBeCloseTo(0.04);
    expect(c).toBe(0.15);
    expect(d).toBe(0);
    expect(e).toBe(0);
    expect(f).toBe(0);
  });

  it("shows an error, then starts again on retry", async () => {
    const s = await setup();
    s.host.start.mockRejectedValueOnce(new Error("relay down"));
    s.link.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(last(s.states).status).toBe("error");
    expect(last(s.states).error).toContain("relay down");
    expect(last(s.states).qrSvg).toBeNull();

    s.link.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.host.stop).toHaveBeenCalledTimes(1);
    expect(s.createHost).toHaveBeenCalledTimes(2);
    expect(last(s.states).status).toBe("waiting");
    expect(last(s.states).error).toBeNull();
    expect(last(s.states).qrSvg).not.toBeNull();
  });

  it("shows an error when the host reports one, and when createHost throws", async () => {
    const s = await setup();
    s.link.start();
    await vi.advanceTimersByTimeAsync(0);
    s.emit("error", new Error("socket closed"));
    expect(last(s.states).status).toBe("error");
    expect(last(s.states).error).toContain("socket closed");

    const t = await setup();
    t.createHost.mockImplementationOnce(() => {
      throw new Error("no sdk");
    });
    t.link.start();
    expect(last(t.states).status).toBe("error");
    expect(last(t.states).error).toContain("no sdk");
  });

  describe("feedback", () => {
    it("carries the deviceId of the connected phone", async () => {
      const s = await connected("phone-9");
      s.link.send([
        { kind: "haptic", pattern: [10] },
        { kind: "text", text: "hi" },
      ] as never);
      s.link.haptic([5]);
      s.link.flash("#f00", 250);
      s.link.sendRadar([{ x: 1, y: 1, label: "B" }] as never, 0);
      expect(s.host.feedback).toHaveBeenCalledTimes(5);
      for (const call of s.host.feedback.mock.calls) {
        expect((call[0] as { deviceId: string }).deviceId).toBe("phone-9");
      }
    });

    it("sends nothing without a connected phone", async () => {
      const s = await setup();
      s.link.start();
      await vi.advanceTimersByTimeAsync(0);
      s.link.haptic([5]);
      s.link.send([{ kind: "haptic", pattern: [10] }] as never);
      expect(s.host.feedback).not.toHaveBeenCalled();
    });

    it("a throwing send does not stop the next message", async () => {
      const s = await connected();
      s.host.feedback.mockImplementationOnce(() => {
        throw new Error("boom");
      });
      expect(() =>
        s.link.send([
          { kind: "haptic", pattern: [1] },
          { kind: "haptic", pattern: [2] },
        ] as never),
      ).not.toThrow();
      expect(s.host.feedback).toHaveBeenCalledTimes(2);
    });
  });

  describe("views", () => {
    it("registers the modes and applies the wanted view when a phone connects", async () => {
      const s = await setup();
      s.link.setView({ mode: "pistol" });
      s.link.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(s.host.registerMode).toHaveBeenCalledTimes(6);
      s.emit("device.connected", { deviceId: "d1" });
      expect(s.host.setMode).toHaveBeenLastCalledWith("pistol");
    });

    it("keeps the previous view when setMode throws", async () => {
      const s = await setup();
      s.link.start();
      await vi.advanceTimersByTimeAsync(0);
      s.link.setMode("over");
      expect(s.host.setMode).toHaveBeenLastCalledWith("over");
      s.host.setMode.mockImplementation(() => {
        throw new Error("rejected");
      });
      expect(() => s.link.setMode("pistol")).not.toThrow();
      s.emit("device.connected", { deviceId: "d1" });
      expect(s.host.setMode).toHaveBeenLastCalledWith("over");
    });
  });

  it("leaks no secrets to the console or LinkState", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const s = await connected();
    s.host.start.mockRejectedValueOnce(new Error("later"));
    await s.tickSeconds(61);
    s.emit("look", input("look", "d1", { x: 1, y: 1 }, 1));
    s.emit("device.disconnected", { deviceId: "d1" });
    await vi.advanceTimersByTimeAsync(0);
    expect(JSON.stringify(s.states)).not.toContain(SECRET);
    expect(JSON.stringify(s.states)).not.toContain("https://");
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
    for (const state of s.states) expect(Object.keys(state)).not.toContain("pairingUrl");
  });
});
