import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  getMotionAvailability,
  requestMotionPermission,
  type SensorEnv,
} from "../../packages/sensors/src/permission";

type Answer = "granted" | "denied" | "throw" | "reject";

interface Spec {
  isSecureContext: boolean;
  hasDeviceMotion: boolean;
  hasDeviceOrientation: boolean;
  motion: Answer | null;
  orientation: Answer | null;
}

const answer = fc.constantFrom<Answer>("granted", "denied", "throw", "reject");
const spec: fc.Arbitrary<Spec> = fc.record({
  isSecureContext: fc.boolean(),
  hasDeviceMotion: fc.boolean(),
  hasDeviceOrientation: fc.boolean(),
  motion: fc.option(answer, { nil: null }),
  orientation: fc.option(answer, { nil: null }),
});

const gesture = fc.record({
  type: fc.constantFrom("click", "touchstart", "touchend", "touchmove", "keydown", "pointerdown", "mousedown", "devicemotion"),
  isTrusted: fc.boolean(),
});

function build(s: Spec) {
  const calls = { motion: 0, orientation: 0 };
  const make = (kind: "motion" | "orientation", a: Answer) => (): Promise<"granted" | "denied"> => {
    calls[kind]++;
    if (a === "throw") throw new Error("boom");
    if (a === "reject") return Promise.reject(new Error("boom"));
    return Promise.resolve(a);
  };
  const env: SensorEnv = {
    isSecureContext: s.isSecureContext,
    hasDeviceMotion: s.hasDeviceMotion,
    hasDeviceOrientation: s.hasDeviceOrientation,
  };
  if (s.motion !== null) env.requestMotion = make("motion", s.motion);
  if (s.orientation !== null) env.requestOrientation = make("orientation", s.orientation);
  return { env, calls };
}

const asEvent = (g: { type: string; isTrusted: boolean }) => g as unknown as Event;
const isGesture = (g: { type: string; isTrusted: boolean }) =>
  g.isTrusted && (g.type === "click" || g.type === "touchstart" || g.type === "touchend");

// Feature: controller-input-modes, Property 19: Motion availability and permission gating
// **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8**
describe("Property 19: Motion availability and permission gating", () => {
  /** **Validates: Requirements 8.1, 8.2, 8.3, 8.4** */
  it("availability follows the precedence and never calls a request function", () => {
    fc.assert(
      fc.property(spec, (s) => {
        const { env, calls } = build(s);
        const expected = !s.isSecureContext
          ? "insecure"
          : !s.hasDeviceMotion || !s.hasDeviceOrientation
            ? "unsupported"
            : s.motion !== null || s.orientation !== null
              ? "needs_permission"
              : "granted";
        expect(getMotionAvailability(env)).toBe(expected);
        expect(calls).toEqual({ motion: 0, orientation: 0 });
      }),
    );
  });

  /** **Validates: Requirements 8.5, 8.6, 8.7, 8.8** */
  it("requests are made synchronously iff secure, supported, with request functions and a trusted click or touch", async () => {
    await fc.assert(
      fc.asyncProperty(spec, gesture, async (s, g) => {
        const { env, calls } = build(s);
        const availability = getMotionAvailability(env);
        const promise = requestMotionPermission(env, asEvent(g));
        // Observed before any await: both requests have already started.
        const shouldRequest = availability === "needs_permission" && isGesture(g);
        const syncCalls = { ...calls };
        if (shouldRequest) {
          expect(syncCalls).toEqual({
            motion: s.motion !== null ? 1 : 0,
            orientation: s.orientation !== null ? 1 : 0,
          });
        } else {
          expect(syncCalls).toEqual({ motion: 0, orientation: 0 });
        }
        const outcome = await promise;
        if (availability === "insecure" || availability === "unsupported") {
          expect(outcome).toBe(availability);
        } else if (!isGesture(g)) {
          expect(outcome).toBe("no_gesture");
        } else if (availability === "granted") {
          expect(outcome).toBe("granted");
        } else {
          const ok = (a: Answer | null) => a === null || a === "granted";
          expect(outcome).toBe(ok(s.motion) && ok(s.orientation) ? "granted" : "denied");
        }
        // No further requests happen after the call settles.
        expect(calls).toEqual(syncCalls);
      }),
    );
  });

  /** **Validates: Requirements 8.7, 8.8** */
  it("after a denied outcome, no request is made until another trusted gesture arrives", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<Answer>("denied", "throw", "reject"),
        fc.array(gesture.filter((g) => !isGesture(g)), { maxLength: 5 }),
        async (a, bad) => {
          const { env, calls } = build({
            isSecureContext: true,
            hasDeviceMotion: true,
            hasDeviceOrientation: true,
            motion: a,
            orientation: "granted",
          });
          const first = await requestMotionPermission(env, asEvent({ type: "click", isTrusted: true }));
          expect(first).toBe("denied");
          const before = { ...calls };
          for (const g of bad) {
            expect(await requestMotionPermission(env, asEvent(g))).toBe("no_gesture");
          }
          expect(calls).toEqual(before);
          void requestMotionPermission(env, asEvent({ type: "touchend", isTrusted: true }));
          expect(calls.motion).toBe(before.motion + 1);
        },
      ),
    );
  });
});
