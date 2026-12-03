import type { Motion, MotionEventMap } from "@motionflow/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemo, type DemoState } from "./demo-logic";

class FakeHost implements Motion {
  state: Motion["state"] = "idle";
  pairing: Motion["pairing"] = null;
  handlers = new Map<string, ((e: any) => void)[]>();
  startImpl: () => Promise<string> = () => this.defaultStart();
  refreshImpl: () => Promise<string> = () => this.defaultRefresh();
  n = 0;

  constructor(private readonly clock: { now: number }, private readonly ttl = 10_000) {}

  private issue(): string {
    this.n += 1;
    const url = `https://ctl/#s=a&t=${this.n}`;
    this.pairing = { url, expiresAt: this.clock.now + this.ttl };
    return url;
  }
  defaultStart = async () => {
    this.state = "waiting_for_device";
    return this.issue();
  };
  defaultRefresh = async () => this.issue();
  start() {
    return this.startImpl();
  }
  refreshPairing() {
    return this.refreshImpl();
  }
  activeMode: Motion["activeMode"] = null;
  setLayout() {}
  registerMode() {}
  setMode() {}
  feedback() {}
  async stop() {
    this.state = "closed";
  }
  on<K extends keyof MotionEventMap>(name: K, handler: (e: MotionEventMap[K]) => void): () => void;
  on(name: string, handler: (e: any) => void): () => void;
  on(name: string, handler: (e: any) => void) {
    const list = this.handlers.get(name) ?? [];
    list.push(handler);
    this.handlers.set(name, list);
    return () => {};
  }
  emit(name: string, e: unknown) {
    for (const h of this.handlers.get(name) ?? []) h(e);
  }
}

const clock = { now: 1_000_000 };
let host: FakeHost;
let states: DemoState[];
const last = () => states[states.length - 1]!;

function make(createHost?: () => Motion) {
  return createDemo({
    createHost: createHost ?? (() => host),
    qrSvg: (t) => `<svg>${t}</svg>`,
    now: () => clock.now,
    onChange: (s) => states.push(s),
  });
}

/** Advances both fake timers and the injected clock. */
async function advance(ms: number) {
  for (let i = 0; i < ms / 100; i++) {
    clock.now += 100;
    await vi.advanceTimersByTimeAsync(100);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  clock.now = 1_000_000;
  host = new FakeHost(clock);
  states = [];
});
afterEach(() => vi.useRealTimers());

describe("demo page logic", () => {
  it("shows the QR code, URL and a countdown that updates every second", async () => {
    const demo = make();
    demo.start();
    await advance(0);
    expect(last().phase).toBe("showing");
    expect(last().qrSvg).toContain("https://ctl/#s=a&t=1");
    expect(last().pairingUrl).toBe("https://ctl/#s=a&t=1");
    expect(last().secondsLeft).toBe(10);
    await advance(1000);
    expect(last().secondsLeft).toBe(9);
    await advance(3000);
    expect(last().secondsLeft).toBe(6);
    demo.stop();
  });

  it("requests a new token and re-renders within 2 s of expiry", async () => {
    const demo = make();
    demo.start();
    await advance(0);
    await advance(10_000);
    await advance(1_900);
    expect(host.n).toBe(2);
    expect(last().pairingUrl).toBe("https://ctl/#s=a&t=2");
    expect(last().phase).toBe("showing");
    expect(last().secondsLeft).toBeGreaterThan(0);
    demo.stop();
  });

  it("replaces the QR with an error and a retry when the refresh fails or gets no reply in 5 s", async () => {
    const demo = make();
    demo.start();
    await advance(0);
    host.refreshImpl = () => new Promise<string>(() => {});
    await advance(10_000);
    await advance(5_100);
    expect(last().phase).toBe("refresh_error");
    expect(last().qrSvg).toBeNull();
    expect(last().error).toContain("could not be refreshed");

    host.state = "waiting_for_device";
    host.refreshImpl = () => host.defaultRefresh();
    demo.retry();
    await advance(100);
    expect(last().phase).toBe("showing");
    expect(last().qrSvg).not.toBeNull();
    demo.stop();
  });

  it("fails fast when refresh rejects", async () => {
    const demo = make();
    demo.start();
    await advance(0);
    host.refreshImpl = () => Promise.reject(new Error("boom"));
    await advance(11_000);
    expect(last().phase).toBe("refresh_error");
    expect(last().error).toContain("boom");
    demo.stop();
  });

  it("counts button.fire presses and flashes for 200 ms", async () => {
    const demo = make();
    demo.start();
    await advance(0);
    host.emit("button.fire", { name: "button.fire", payload: {}, timestamp: 1, deviceId: "d" });
    expect(last().count).toBe(1);
    expect(last().flash).toBe(true);
    await advance(100);
    expect(last().flash).toBe(true);
    await advance(100);
    expect(last().flash).toBe(false);
    host.emit("button.fire", { name: "button.fire", payload: {}, timestamp: 2, deviceId: "d" });
    expect(last().count).toBe(2);
    demo.stop();
  });

  it("keeps a device list from connect and disconnect events", async () => {
    const demo = make();
    demo.start();
    await advance(0);
    host.emit("device.connected", { deviceId: "a" });
    host.emit("device.connected", { deviceId: "b" });
    host.emit("device.connected", { deviceId: "a" });
    expect(last().devices).toEqual(["a", "b"]);
    host.emit("device.disconnected", { deviceId: "a" });
    expect(last().devices).toEqual(["b"]);
    demo.stop();
  });

  it("shows an error panel with counter 0 when start fails, and stays responsive", async () => {
    host.startImpl = () => Promise.reject(new Error("relay down"));
    const demo = make();
    demo.start();
    await advance(0);
    expect(last().phase).toBe("start_error");
    expect(last().error).toContain("relay down");
    expect(last().count).toBe(0);
    expect(last().qrSvg).toBeNull();

    host = new FakeHost(clock);
    demo.retry();
    await advance(100);
    expect(last().phase).toBe("showing");
    demo.stop();
  });

  it("shows an error panel when no QR appears within 3 s", async () => {
    host.startImpl = () => new Promise<string>(() => {});
    const demo = make();
    demo.start();
    await advance(2_900);
    expect(last().phase).toBe("starting");
    await advance(200);
    expect(last().phase).toBe("start_error");
    expect(last().error).toContain("3 seconds");
    expect(last().count).toBe(0);
    demo.stop();
  });

  it("shows an error panel when the controller URL is invalid", async () => {
    const demo = make(() => {
      throw new Error("Invalid option controllerUrl: not an absolute URL");
    });
    demo.start();
    await advance(0);
    expect(last().phase).toBe("start_error");
    expect(last().error).toContain("controllerUrl");
    expect(last().qrSvg).toBeNull();
    demo.stop();
  });
});
