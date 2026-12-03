import fc from "fast-check";
import {
  MAX_TIMESTAMP,
  MESSAGE_KINDS,
  type ErrorCode,
  type JsonValue,
  type Message,
  type MessageKind,
} from "../../packages/protocol/src/index";

/** Non-empty text of at most `max` characters, mixing ASCII and Unicode. */
const text = (min: number, max: number) =>
  fc.oneof(
    fc.string({ minLength: min, maxLength: max, unit: "grapheme-ascii" }),
    fc.string({ minLength: min, maxLength: Math.min(max, 16), unit: "grapheme" }),
  );

export const idArb = text(1, 64);
export const deviceIdArb = text(1, 64);

export const errorCodeArb: fc.Arbitrary<ErrorCode> = fc.constantFrom(
  "invalid_message",
  "unauthorized",
  "capacity_exceeded",
  "token_used",
  "token_expired",
  "invalid_pairing",
  "session_full",
  "device_mismatch",
  "session_closed",
  "rate_limited",
  "not_joined",
);

/** Names matching `^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$`, at most 64 chars. */
export const inputNameArb = fc
  .array(
    fc
      .tuple(
        fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz"),
        fc.string({ unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789"), maxLength: 6 }),
      )
      .map(([a, b]) => a + b),
    { minLength: 1, maxLength: 5 },
  )
  .map((segments) => segments.join("."));

const finiteDouble = fc
  .double({ noNaN: true, noDefaultInfinity: true })
  .map((n) => (Object.is(n, -0) ? 0 : n));

const safeKey = text(0, 8).filter((k) => k !== "__proto__");

/** Small JSON values (no -0, no `__proto__` keys) that survive a JSON round trip. */
export const jsonValueArb: fc.Arbitrary<JsonValue> = fc.letrec<{ v: JsonValue }>((tie) => ({
  v: fc.oneof(
    { depthSize: "small", maxDepth: 3 },
    text(0, 16),
    finiteDouble,
    fc.integer(),
    fc.boolean(),
    fc.constant(null),
    fc.array(tie("v"), { maxLength: 4 }),
    fc.dictionary(safeKey, tie("v"), { maxKeys: 4 }),
  ),
})).v;

export const inputPayloadArb: fc.Arbitrary<Record<string, JsonValue>> = fc.dictionary(
  safeKey,
  jsonValueArb,
  { maxKeys: 5 },
);

const timestampArb = fc.integer({ min: 0, max: MAX_TIMESTAMP });
const V = 1 as const;

/** Deferred so the Layout generators defined further down are initialized first. */
const lazyLayoutArb = fc.constant(null).chain(() => validLayoutArb);

const dbl = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true, noDefaultInfinity: true }).map((n) => (Object.is(n, -0) ? 0 : n));
const colorArb = fc
  .array(fc.constantFrom(..."0123456789abcdefABCDEF"), { minLength: 6, maxLength: 6 })
  .map((d) => `#${d.join("")}`);
const effectDurationArb = fc.integer({ min: 50, max: 5000 });
const optDeviceId = { deviceId: deviceIdArb };

const feedbackPayloadArb: fc.Arbitrary<Extract<Message, { type: "feedback" }>["payload"]> =
  fc.oneof(
    fc.record(
      {
        kind: fc.constant("haptic" as const),
        ...optDeviceId,
        pattern: fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 16 }),
      },
      { requiredKeys: ["kind", "pattern"] },
    ),
    fc.record(
      {
        kind: fc.constant("visual" as const),
        ...optDeviceId,
        componentId: idArb,
        effect: fc.oneof(
          fc.record({
            type: fc.constantFrom("flash" as const, "pulse" as const),
            color: colorArb,
            durationMs: effectDurationArb,
          }),
          fc.record({
            type: fc.constant("text" as const),
            color: colorArb,
            durationMs: effectDurationArb,
            text: text(1, 64),
          }),
        ),
      },
      { requiredKeys: ["kind", "effect"] },
    ),
    fc.record({
      kind: fc.constant("audio" as const),
      frequency: dbl(50, 5000),
      durationMs: fc.integer({ min: 20, max: 2000 }),
      volume: dbl(0, 1),
    }),
    fc.record({
      kind: fc.constant("radar" as const),
      componentId: idArb,
      points: fc.array(
        fc.record(
          {
            angle: dbl(0, 359.999),
            distance: dbl(0, 1),
            label: fc.string({ minLength: 1, maxLength: 16, unit: "grapheme-ascii" }),
          },
          { requiredKeys: ["angle", "distance"] },
        ),
        { maxLength: 64 },
      ),
    }),
  );

const arbitraryByKind: { [K in MessageKind]: fc.Arbitrary<Extract<Message, { type: K }>> } = {
  "session.create": fc.oneof(
    fc.constant({ v: V, type: "session.create" as const, payload: {} }),
    fc
      .record({ sessionId: idArb, hostCredential: idArb })
      .map((refresh) => ({ v: V, type: "session.create" as const, payload: { refresh } })),
  ),
  "session.created": fc
    .record({
      sessionId: idArb,
      hostCredential: idArb,
      pairingToken: idArb,
      pairingExpiresAt: timestampArb,
    })
    .map((payload) => ({ v: V, type: "session.created" as const, payload })),
  "session.join": fc
    .record({ sessionId: idArb, pairingToken: idArb, deviceId: deviceIdArb })
    .map((payload) => ({ v: V, type: "session.join" as const, payload })),
  "session.joined": fc
    .record(
      {
        sessionId: idArb,
        role: fc.constantFrom("controller" as const, "host" as const),
        deviceId: deviceIdArb,
        reconnectSecret: idArb,
        deviceIds: fc.array(deviceIdArb, { maxLength: 4 }),
      },
      { requiredKeys: ["sessionId", "role"] },
    )
    .map((payload) => ({ v: V, type: "session.joined" as const, payload })),
  "session.reconnect": fc
    .oneof(
      fc.record({
        role: fc.constant("controller" as const),
        sessionId: idArb,
        deviceId: deviceIdArb,
        reconnectSecret: idArb,
      }),
      fc.record({
        role: fc.constant("host" as const),
        sessionId: idArb,
        hostCredential: idArb,
      }),
    )
    .map((payload) => ({ v: V, type: "session.reconnect" as const, payload })),
  "session.error": fc
    .record(
      { code: errorCodeArb, message: text(0, 64), path: text(0, 32) },
      { requiredKeys: ["code"] },
    )
    .map((payload) => ({ v: V, type: "session.error" as const, payload })),
  "device.connected": deviceIdArb.map((deviceId) => ({
    v: V,
    type: "device.connected" as const,
    payload: { deviceId },
  })),
  "device.disconnected": deviceIdArb.map((deviceId) => ({
    v: V,
    type: "device.disconnected" as const,
    payload: { deviceId },
  })),
  "input.event": fc
    .record({
      name: inputNameArb,
      payload: inputPayloadArb,
      timestamp: timestampArb,
      deviceId: deviceIdArb,
      mode: text(1, 64),
    }, { requiredKeys: ["name", "payload", "timestamp", "deviceId"] })
    .map((payload) => ({ v: V, type: "input.event" as const, payload })),
  "layout.set": fc
    .record(
      { deviceId: deviceIdArb, layout: lazyLayoutArb },
      { requiredKeys: ["layout"] },
    )
    .map((payload) => ({ v: V, type: "layout.set" as const, payload })) as fc.Arbitrary<
    Extract<Message, { type: "layout.set" }>
  >,
  "mode.set": fc
    .record(
      { deviceId: deviceIdArb, name: text(1, 64), layout: lazyLayoutArb },
      { requiredKeys: ["name", "layout"] },
    )
    .map((payload) => ({ v: V, type: "mode.set" as const, payload })) as fc.Arbitrary<
    Extract<Message, { type: "mode.set" }>
  >,
  feedback: feedbackPayloadArb.map((payload) => ({ v: V, type: "feedback" as const, payload })),
  "layout.rejected": fc
    .record({ deviceId: deviceIdArb, path: text(0, 64), message: text(0, 64) })
    .map((payload) => ({ v: V, type: "layout.rejected" as const, payload })),
  ping: finiteDouble.map((ts) => ({ v: V, type: "ping" as const, payload: { ts } })),
  pong: finiteDouble.map((ts) => ({ v: V, type: "pong" as const, payload: { ts } })),
};

/** Generator for a valid message of the given kind. */
export function messageOfKindArb<K extends MessageKind>(
  kind: K,
): fc.Arbitrary<Extract<Message, { type: K }>> {
  return arbitraryByKind[kind];
}

/** Generator for a valid message of any of the eleven kinds. */
export const messageArb: fc.Arbitrary<Message> = fc.oneof(
  ...MESSAGE_KINDS.map((k) => arbitraryByKind[k] as fc.Arbitrary<Message>),
);

// ---------------------------------------------------------------------------
// Layout generators (controller-input-modes)
//
// These use local structural types so the support file does not depend on the
// Layout schema, which is built later. Shapes follow the design's Component
// definitions.
// ---------------------------------------------------------------------------

type Box = { x: number; y: number; width: number; height: number };
export type TestKey = { id: string; label: string };
export type TestComponent =
  | ({ type: "button"; id: string; label?: string } & Box)
  | ({ type: "joystick"; id: string; deadZone?: number } & Box)
  | ({ type: "slider"; id: string; min: number; max: number; step?: number; label?: string } & Box)
  | ({ type: "keypad"; id: string; keys: TestKey[] } & Box)
  | ({ type: "radar"; id: string } & Box)
  | { type: "motion"; id: string; source: "tilt" | "gyroscope"; rate?: number };
export type TestLayout = { components: TestComponent[] };

/** Finite double with `-0` mapped to `0`, since JSON cannot carry `-0`. */
export const numberArb: fc.Arbitrary<number> = fc
  .double({ noNaN: true, noDefaultInfinity: true })
  .map((n) => (Object.is(n, -0) ? 0 : n));

/** Finite double in [min, max] with `-0` mapped to `0`. */
export const numberInArb = (min: number, max: number): fc.Arbitrary<number> =>
  fc
    .double({ min, max, noNaN: true, noDefaultInfinity: true })
    .map((n) => (Object.is(n, -0) ? 0 : n));

const lower = "abcdefghijklmnopqrstuvwxyz";

/** Hundredths in [0, 100] as a fraction; sums stay within the 1e-9 tolerance. */
const hundredths = (min: number, max: number) =>
  fc.integer({ min, max }).map((n) => n / 100);

/** A box with x, y in [0, 1], width, height in (0, 1] and x + width, y + height <= 1. */
export const boxArb: fc.Arbitrary<Box> = fc
  .tuple(fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 }))
  .chain(([x, y]) =>
    fc.tuple(
      fc.integer({ min: 1, max: 100 - x }),
      fc.integer({ min: 1, max: 100 - y }),
    ).map(([w, h]) => ({ x: x / 100, y: y / 100, width: w / 100, height: h / 100 })),
  );

const labelArb = (max: number) => fc.string({ minLength: 1, maxLength: max, unit: "grapheme-ascii" });

export const keypadKeysArb: fc.Arbitrary<TestKey[]> = fc
  .integer({ min: 1, max: 20 })
  .chain((n) =>
    fc.array(labelArb(8), { minLength: n, maxLength: n }).map((labels) =>
      labels.map((label, i) => ({ id: `k${i}`, label })),
    ),
  );

const sliderBoundsArb = fc
  .tuple(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: 1, max: 1000 }))
  .chain(([min, span]) =>
    fc
      .option(fc.integer({ min: 1, max: span }), { nil: undefined })
      .map((step) => ({ min, max: min + span, ...(step === undefined ? {} : { step }) })),
  );

/** One valid component of the given type with the given id. */
function componentArb(type: TestComponent["type"], id: string): fc.Arbitrary<TestComponent> {
  switch (type) {
    case "button":
      return fc
        .tuple(boxArb, fc.option(labelArb(32), { nil: undefined }))
        .map(([b, label]) => ({ type, id, ...b, ...(label === undefined ? {} : { label }) }));
    case "joystick":
      return fc
        .tuple(boxArb, fc.option(hundredths(0, 90), { nil: undefined }))
        .map(([b, deadZone]) => ({ type, id, ...b, ...(deadZone === undefined ? {} : { deadZone }) }));
    case "slider":
      return fc
        .tuple(boxArb, sliderBoundsArb, fc.option(labelArb(32), { nil: undefined }))
        .map(([b, s, label]) => ({ type, id, ...b, ...s, ...(label === undefined ? {} : { label }) }));
    case "keypad":
      return fc.tuple(boxArb, keypadKeysArb).map(([b, keys]) => ({ type, id, ...b, keys }));
    case "radar":
      return boxArb.map((b) => ({ type, id, ...b }));
    case "motion":
      return fc
        .tuple(
          fc.constantFrom("tilt" as const, "gyroscope" as const),
          fc.option(fc.integer({ min: 1, max: 30 }), { nil: undefined }),
        )
        .map(([source, rate]) => ({ type, id, source, ...(rate === undefined ? {} : { rate }) }));
  }
}

export const componentTypeArb = fc.constantFrom(
  "button" as const,
  "joystick" as const,
  "slider" as const,
  "keypad" as const,
  "radar" as const,
  "motion" as const,
);

/**
 * A valid component with the given id, or of a given type when `type` is set.
 * Ids made by `validLayoutArb` contain no dots, so derived names such as
 * `<id>.down` never collide with another id.
 */
export function validComponentArb(
  id = "c0",
  type?: TestComponent["type"],
): fc.Arbitrary<TestComponent> {
  return (type ? fc.constant(type) : componentTypeArb).chain((t) => componentArb(t, id));
}

/** A valid Layout of 1 to 16 components with unique, dot-free ids. */
export const validLayoutArb: fc.Arbitrary<TestLayout> = fc
  .tuple(
    fc.string({ unit: fc.constantFrom(...lower), minLength: 1, maxLength: 8 }),
    fc.array(componentTypeArb, { minLength: 1, maxLength: 16 }),
  )
  .chain(([prefix, types]) =>
    fc.tuple(...types.map((t, i) => componentArb(t, `${prefix}${i}`))).map((components) => ({
      components,
    })),
  );

export type LayoutFault =
  | "count-zero"
  | "count-17"
  | "duplicate-id"
  | "empty-id"
  | "id-65-chars"
  | "unknown-type"
  | "x-plus-width-over-1"
  | "y-plus-height-over-1"
  | "zero-width"
  | "slider-min-equals-max"
  | "slider-step-zero"
  | "slider-step-over-range"
  | "keypad-21-keys"
  | "keypad-0-keys"
  | "keypad-duplicate-key-id"
  | "keypad-label-9-chars"
  | "joystick-dead-zone-0.91"
  | "motion-rate-0"
  | "motion-rate-31"
  | "motion-rate-fractional"
  | "button-id-60-chars";

const faultTypes: Record<LayoutFault, TestComponent["type"] | null> = {
  "count-zero": null,
  "count-17": null,
  "duplicate-id": null,
  "empty-id": null,
  "id-65-chars": null,
  "unknown-type": null,
  "x-plus-width-over-1": "button",
  "y-plus-height-over-1": "radar",
  "zero-width": "joystick",
  "slider-min-equals-max": "slider",
  "slider-step-zero": "slider",
  "slider-step-over-range": "slider",
  "keypad-21-keys": "keypad",
  "keypad-0-keys": "keypad",
  "keypad-duplicate-key-id": "keypad",
  "keypad-label-9-chars": "keypad",
  "joystick-dead-zone-0.91": "joystick",
  "motion-rate-0": "motion",
  "motion-rate-31": "motion",
  "motion-rate-fractional": "motion",
  "button-id-60-chars": "button",
};

export const layoutFaultArb: fc.Arbitrary<LayoutFault> = fc.constantFrom(
  ...(Object.keys(faultTypes) as LayoutFault[]),
);

export type MutatedLayout = { fault: LayoutFault; layout: unknown };

/** Applies one fault to a deep copy of `layout`. Every fault makes the Layout invalid. */
export function applyLayoutFault(layout: TestLayout, fault: LayoutFault): unknown {
  const copy = structuredClone(layout) as { components: Record<string, unknown>[] };
  const wanted = faultTypes[fault];
  const target = wanted ? copy.components.find((c) => c["type"] === wanted) : copy.components[0];
  if (!target) return { components: [] }; // fault not applicable: fall back to count-zero
  switch (fault) {
    case "count-zero":
      return { components: [] };
    case "count-17": {
      const extra = Array.from({ length: Math.max(0, 17 - copy.components.length) }, (_, i) => ({
        type: "radar",
        id: `extra${i}`,
        x: 0,
        y: 0,
        width: 0.1,
        height: 0.1,
      }));
      return { components: [...copy.components, ...extra] };
    }
    case "duplicate-id":
      return {
        components: [...copy.components, { ...target, x: 0, y: 0, width: 0.1, height: 0.1 }],
      };
    case "empty-id":
      target["id"] = "";
      return copy;
    case "id-65-chars":
      target["id"] = "a".repeat(65);
      return copy;
    case "unknown-type":
      target["type"] = "dial";
      return copy;
    case "x-plus-width-over-1":
      target["x"] = 0.9;
      target["width"] = 0.11;
      return copy;
    case "y-plus-height-over-1":
      target["y"] = 0.9;
      target["height"] = 0.11;
      return copy;
    case "zero-width":
      target["width"] = 0;
      return copy;
    case "slider-min-equals-max":
      target["max"] = target["min"];
      delete target["step"];
      return copy;
    case "slider-step-zero":
      target["step"] = 0;
      return copy;
    case "slider-step-over-range":
      target["step"] = (target["max"] as number) - (target["min"] as number) + 1;
      return copy;
    case "keypad-21-keys":
      target["keys"] = Array.from({ length: 21 }, (_, i) => ({ id: `k${i}`, label: "a" }));
      return copy;
    case "keypad-0-keys":
      target["keys"] = [];
      return copy;
    case "keypad-duplicate-key-id":
      target["keys"] = [
        { id: "k", label: "a" },
        { id: "k", label: "b" },
      ];
      return copy;
    case "keypad-label-9-chars":
      target["keys"] = [{ id: "k", label: "abcdefghi" }];
      return copy;
    case "joystick-dead-zone-0.91":
      target["deadZone"] = 0.91;
      return copy;
    case "motion-rate-0":
      target["rate"] = 0;
      return copy;
    case "motion-rate-31":
      target["rate"] = 31;
      return copy;
    case "motion-rate-fractional":
      target["rate"] = 1.5;
      return copy;
    case "button-id-60-chars":
      target["id"] = "a".repeat(60); // `<id>.down` would exceed 64 characters
      return copy;
  }
}

/**
 * Takes a valid Layout and applies one boundary fault. The result is always
 * invalid. When the Layout has no component of the type a fault needs, the
 * fault becomes `count-zero`.
 */
export function mutate(base: fc.Arbitrary<TestLayout> = validLayoutArb): fc.Arbitrary<MutatedLayout> {
  return fc.tuple(base, layoutFaultArb).map(([layout, requested]) => {
    const wanted = faultTypes[requested];
    const applicable = !wanted || layout.components.some((c) => c.type === wanted);
    const fault: LayoutFault = applicable ? requested : "count-zero";
    return { fault, layout: applyLayoutFault(layout, fault) };
  });
}
