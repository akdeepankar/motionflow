import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createInputBridge, FIRE_BUTTON_ID } from "../../controller/src/input-bridge";

// Feature: controller-input-modes, Property 8: Input bridge naming, payloads and mode tags
// **Validates: Requirements 3.1, 3.2, 3.3, 4.5, 5.6, 6.4, 11.14**

const idArb = fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s !== FIRE_BUTTON_ID);
const modeArb = fc.option(fc.string({ minLength: 1, maxLength: 12 }), { nil: null });
const unit = fc.double({ min: -1, max: 1, noNaN: true });
const timeArb = fc.integer({ min: 0, max: 2 ** 40 });

function setup(mode: string | null, now: number) {
  return createInputBridge({ now: () => now, getMode: () => mode });
}

describe("Property 8: input bridge naming, payloads and mode tags", () => {
  it("button.fire emits exactly one button.fire on press and nothing on release", () => {
    fc.assert(
      fc.property(modeArb, timeArb, (mode, now) => {
        const b = setup(mode, now);
        const down = b.handle({ type: "button", id: FIRE_BUTTON_ID, phase: "down" });
        expect(down).toHaveLength(1);
        expect(down[0]).toMatchObject({ name: "button.fire", payload: {}, kind: "discrete", timestamp: now });
        expect(down[0]!.mode).toBe(mode ?? undefined);
        expect("mode" in down[0]! && mode === null).toBe(false);
        expect(b.handle({ type: "button", id: FIRE_BUTTON_ID, phase: "up" })).toEqual([]);
        expect(b.heldIds()).toEqual([]);
      }),
    );
  });

  it("other buttons emit <id>.down and <id>.up with empty payloads", () => {
    fc.assert(
      fc.property(idArb, modeArb, timeArb, (id, mode, now) => {
        const b = setup(mode, now);
        const down = b.handle({ type: "button", id, phase: "down" });
        const up = b.handle({ type: "button", id, phase: "up" });
        expect(down).toHaveLength(1);
        expect(up).toHaveLength(1);
        expect(down[0]).toMatchObject({ name: `${id}.down`, payload: {}, kind: "discrete" });
        expect(up[0]).toMatchObject({ name: `${id}.up`, payload: {}, kind: "discrete" });
        for (const s of [...down, ...up]) expect(s.mode).toBe(mode ?? undefined);
      }),
    );
  });

  it("joystick move is continuous with the vector; end is one discrete final zero vector", () => {
    fc.assert(
      fc.property(idArb, unit, unit, modeArb, timeArb, (id, x, y, mode, now) => {
        const b = setup(mode, now);
        const move = b.handle({ type: "joystick", id, phase: "move", x, y });
        expect(move).toHaveLength(1);
        expect(move[0]).toMatchObject({ name: id, payload: { x, y }, kind: "continuous" });
        const end = b.handle({ type: "joystick", id, phase: "end", x, y });
        expect(end).toHaveLength(1);
        expect(end[0]).toMatchObject({ name: id, payload: { x: 0, y: 0 }, kind: "discrete", final: true });
        for (const s of [...move, ...end]) expect(s.mode).toBe(mode ?? undefined);
        expect(b.heldIds()).toEqual([]);
      }),
    );
  });

  it("slider move is continuous; end is one discrete final submission with the value", () => {
    fc.assert(
      fc.property(idArb, fc.double({ min: -1e6, max: 1e6, noNaN: true }), modeArb, timeArb, (id, value, mode, now) => {
        const b = setup(mode, now);
        const move = b.handle({ type: "slider", id, phase: "move", value });
        expect(move).toHaveLength(1);
        expect(move[0]).toMatchObject({ name: id, payload: { value }, kind: "continuous" });
        const end = b.handle({ type: "slider", id, phase: "end", value });
        expect(end).toHaveLength(1);
        expect(end[0]).toMatchObject({ name: id, payload: { value }, kind: "discrete", final: true });
        for (const s of [...move, ...end]) expect(s.mode).toBe(mode ?? undefined);
      }),
    );
  });

  it("keypad press emits exactly one submission with component id and key id", () => {
    fc.assert(
      fc.property(idArb, fc.string({ minLength: 1, maxLength: 8 }), modeArb, timeArb, (id, keyId, mode, now) => {
        const b = setup(mode, now);
        const out = b.handle({ type: "keypad", id, keyId });
        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({
          name: id,
          payload: { componentId: id, keyId },
          kind: "discrete",
          timestamp: now,
        });
        expect(out[0]!.mode).toBe(mode ?? undefined);
      }),
    );
  });

  it("mode tag is the mode active at production time", () => {
    fc.assert(
      fc.property(idArb, modeArb, modeArb, (id, m1, m2) => {
        let mode = m1;
        const b = createInputBridge({ now: () => 1, getMode: () => mode });
        const a = b.handle({ type: "keypad", id, keyId: "k" })[0]!;
        mode = m2;
        const c = b.handle({ type: "keypad", id, keyId: "k" })[0]!;
        expect(a.mode).toBe(m1 ?? undefined);
        expect(c.mode).toBe(m2 ?? undefined);
      }),
    );
  });

  it("motion samples are continuous with source payload, sample timestamp and rate interval", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 8 }),
        fc.integer({ min: 1, max: 60 }),
        timeArb,
        unit,
        unit,
        unit,
        modeArb,
        (id, rate, ts, a, b2, c, mode) => {
          const br = setup(mode, 0);
          const tilt = br.motion({ id, source: "tilt", rate, timestamp: ts, payload: { pitch: a, roll: b2 } });
          expect(tilt).toMatchObject({
            name: id,
            payload: { pitch: a, roll: b2 },
            kind: "continuous",
            timestamp: ts,
            intervalMs: Math.round(1000 / rate),
          });
          const gyro = br.motion({ id, source: "gyroscope", rate, timestamp: ts, payload: { x: a, y: b2, z: c } });
          expect(gyro.payload).toEqual({ x: a, y: b2, z: c });
          expect(gyro.mode).toBe(mode ?? undefined);
          expect(tilt.mode).toBe(mode ?? undefined);
        },
      ),
    );
  });

  it("omits the mode field when no mode is active", () => {
    const b = setup(null, 5);
    expect("mode" in b.handle({ type: "keypad", id: "k", keyId: "1" })[0]!).toBe(false);
  });
});
