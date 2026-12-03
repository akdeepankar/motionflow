import type { Motion } from "@motionflow/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemo, type DemoState } from "./demo-logic";
import { MODE_NAMES } from "./modes";

class ModeHost {
  state: Motion["state"] = "idle";
  pairing: Motion["pairing"] = { url: "https://ctl/#s=a&t=1", expiresAt: Date.now() + 600_000 };
  activeMode: Motion["activeMode"] = null;
  handlers = new Map<string, ((e: any) => void)[]>();
  registered: string[] = [];
  setModeCalls: string[] = [];
  feedbackCalls: any[] = [];
  failSetMode = false;

  async start() {
    this.state = "waiting_for_device";
    return this.pairing!.url;
  }
  async refreshPairing() {
    return this.pairing!.url;
  }
  async stop() {
    this.state = "closed";
  }
  setLayout() {}
  registerMode(name: string) {
    this.registered.push(name);
  }
  setMode(name: string) {
    this.setModeCalls.push(name);
    if (this.failSetMode) throw new Error("rejected");
  }
  feedback(f: unknown) {
    this.feedbackCalls.push(f);
  }
  on(name: string, handler: (e: any) => void) {
    const list = this.handlers.get(name) ?? [];
    list.push(handler);
    this.handlers.set(name, list);
    return () => {};
  }
  emit(name: string, e: unknown) {
    for (const h of this.handlers.get(name) ?? []) h(e);
  }
  radarCount() {
    return this.feedbackCalls.filter((f) => f.kind === "radar").length;
  }
}

let host: ModeHost;
let states: DemoState[];
const last = () => states[states.length - 1]!;

async function setup() {
  const demo = createDemo({
    createHost: () => host as unknown as Motion,
    qrSvg: (t) => `<svg>${t}</svg>`,
    onChange: (s) => states.push(s),
  });
  demo.start();
  await vi.advanceTimersByTimeAsync(0);
  return demo;
}

beforeEach(() => {
  vi.useFakeTimers();
  host = new ModeHost();
  states = [];
});
afterEach(() => vi.useRealTimers());

describe("demo modes", () => {
  it("registers the five Modes", async () => {
    const demo = await setup();
    expect([...host.registered].sort()).toEqual([...MODE_NAMES].sort());
    expect(host.registered).toHaveLength(5);
    demo.stop();
  });

  it('calls setMode("fire") once when a device connects', async () => {
    const demo = await setup();
    expect(host.setModeCalls).toEqual([]);
    host.emit("device.connected", { deviceId: "d1" });
    expect(host.setModeCalls).toEqual(["fire"]);
    demo.stop();
  });

  it("calls setMode exactly once per selection", async () => {
    const demo = await setup();
    demo.selectMode("joystick");
    expect(host.setModeCalls).toEqual(["joystick"]);
    demo.selectMode("slider");
    expect(host.setModeCalls).toEqual(["joystick", "slider"]);
    demo.stop();
  });

  it("keeps the indicator and reports an error when setMode fails", async () => {
    const demo = await setup();
    host.emit("mode.changed", { name: "joystick" });
    expect(last().activeMode).toBe("joystick");
    host.failSetMode = true;
    demo.selectMode("slider");
    expect(last().activeMode).toBe("joystick");
    expect(last().modeError).toContain("slider");
    demo.stop();
  });

  it("sends haptic and visual feedback to the sender only", async () => {
    const demo = await setup();
    host.emit("button.fire", { name: "button.fire", payload: {}, timestamp: 1, deviceId: "phone-7" });
    const haptic = host.feedbackCalls.filter((f) => f.kind === "haptic");
    const visual = host.feedbackCalls.filter((f) => f.kind === "visual");
    expect(haptic).toHaveLength(1);
    expect(visual).toHaveLength(1);
    expect(haptic[0].deviceId).toBe("phone-7");
    expect(visual[0].deviceId).toBe("phone-7");
    demo.stop();
  });

  it("caps Radar updates at 10 per second while in keypad-radar", async () => {
    const demo = await setup();
    host.emit("mode.changed", { name: "keypad-radar" });
    await vi.advanceTimersByTimeAsync(1000);
    const n = host.radarCount();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(10);
    host.feedbackCalls.forEach((f) => {
      if (f.kind === "radar") expect(f.componentId).toBe("radar");
    });
    demo.stop();
  });

  it("stops Radar updates within 100 ms of leaving keypad-radar", async () => {
    const demo = await setup();
    host.emit("mode.changed", { name: "keypad-radar" });
    await vi.advanceTimersByTimeAsync(500);
    host.emit("mode.changed", { name: "fire" });
    await vi.advanceTimersByTimeAsync(100);
    const after = host.radarCount();
    await vi.advanceTimersByTimeAsync(2000);
    expect(host.radarCount()).toBe(after);
    demo.stop();
  });
});
