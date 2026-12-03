import { describe, expect, it, vi } from "vitest";
import { detectEnvironment, getMotionAvailability, requestMotionPermission } from "./index.js";
import type { SensorEnv } from "./index.js";

const base: SensorEnv = { isSecureContext: true, hasDeviceMotion: true, hasDeviceOrientation: true };
const gesture = (type: string, isTrusted = true): Event => ({ type, isTrusted }) as unknown as Event;

describe("getMotionAvailability", () => {
  it("applies precedence insecure, unsupported, needs_permission, granted", () => {
    const req = async () => "granted" as const;
    expect(getMotionAvailability({ ...base, isSecureContext: false, hasDeviceMotion: false })).toBe("insecure");
    expect(getMotionAvailability({ ...base, hasDeviceMotion: false, requestMotion: req })).toBe("unsupported");
    expect(getMotionAvailability({ ...base, hasDeviceOrientation: false })).toBe("unsupported");
    expect(getMotionAvailability({ ...base, requestMotion: req, requestOrientation: req })).toBe("needs_permission");
    expect(getMotionAvailability(base)).toBe("granted");
  });

  it("does not call any request", () => {
    const req = vi.fn(async () => "granted" as const);
    getMotionAvailability({ ...base, requestMotion: req, requestOrientation: req });
    expect(req).not.toHaveBeenCalled();
  });
});

describe("requestMotionPermission", () => {
  it("starts both requests synchronously", async () => {
    const calls: string[] = [];
    const env: SensorEnv = {
      ...base,
      requestMotion: async () => (calls.push("m"), "granted"),
      requestOrientation: async () => (calls.push("o"), "granted"),
    };
    const p = requestMotionPermission(env, gesture("click"));
    expect(calls).toEqual(["m", "o"]);
    expect(await p).toBe("granted");
  });

  it("returns denied when either request is denied or throws", async () => {
    const env: SensorEnv = {
      ...base,
      requestMotion: async () => "granted",
      requestOrientation: async () => "denied",
    };
    expect(await requestMotionPermission(env, gesture("touchend"))).toBe("denied");
    const throwing: SensorEnv = { ...env, requestOrientation: () => Promise.reject(new Error("x")) };
    expect(await requestMotionPermission(throwing, gesture("click"))).toBe("denied");
  });

  it("forwards nothing without a trusted click or touch", async () => {
    const req = vi.fn(async () => "granted" as const);
    const env: SensorEnv = { ...base, requestMotion: req, requestOrientation: req };
    expect(await requestMotionPermission(env, gesture("click", false))).toBe("no_gesture");
    expect(await requestMotionPermission(env, gesture("keydown"))).toBe("no_gesture");
    expect(req).not.toHaveBeenCalled();
  });

  it("reports insecure and unsupported without calling requests", async () => {
    const req = vi.fn(async () => "granted" as const);
    expect(await requestMotionPermission({ ...base, isSecureContext: false, requestMotion: req }, gesture("click"))).toBe("insecure");
    expect(await requestMotionPermission({ ...base, hasDeviceMotion: false, requestMotion: req }, gesture("click"))).toBe("unsupported");
    expect(req).not.toHaveBeenCalled();
  });

  it("treats a missing requestPermission with sensor events as granted", async () => {
    expect(await requestMotionPermission(base, gesture("click"))).toBe("granted");
  });
});

describe("detectEnvironment", () => {
  it("maps static requestPermission and does not call it", () => {
    const rp = vi.fn(async () => "granted");
    const win = {
      isSecureContext: true,
      DeviceMotionEvent: { requestPermission: rp },
      DeviceOrientationEvent: function () {},
    } as unknown as Window;
    const env = detectEnvironment(win);
    expect(env.hasDeviceMotion && env.hasDeviceOrientation).toBe(true);
    expect(env.requestMotion).toBeTypeOf("function");
    expect(env.requestOrientation).toBeUndefined();
    expect(rp).not.toHaveBeenCalled();
  });

  it("reports missing APIs", () => {
    const env = detectEnvironment({ isSecureContext: false } as unknown as Window);
    expect(env).toEqual({ isSecureContext: false, hasDeviceMotion: false, hasDeviceOrientation: false });
  });
});
