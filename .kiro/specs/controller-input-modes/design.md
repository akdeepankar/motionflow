# Design Document

## Overview

This feature extends MotionFlow from one Fire button to composable controllers (roadmap Phases 2 to 4). A host describes a Layout of Components, registers named Modes, switches between them at run time, and sends feedback (haptic, visual, audio, radar) back to the phone. The phone renders the Layout, normalizes touch and motion input, and sends it through a rate-limited Input_Engine.

The design adds to the existing structure and changes no Phase 1 behavior.

- **`@motionflow/protocol`** gains the Layout_Schema, four message kinds (`layout.set`, `mode.set`, `feedback`, `layout.rejected`), an optional `mode` tag on `input.event`, per-component input payload schemas and the feedback schemas.
- **`services/relay`** gains routing for the new kinds in the pure `SessionManager`. It stores no Layout, interprets no payload and adds no timers.
- **`@motionflow/core`** gains `setLayout`, `registerMode`, `setMode` and `feedback` on `Motion`, plus a rate-limited Input_Engine and Layout-rejection reporting in the Controller_Client.
- **`packages/controller-ui`** (empty today) gets the React components and pure gesture math.
- **`packages/sensors`** (empty today) gets the iOS permission flow, tilt and gyroscope normalization and a sampler.
- **`controller`** gets a state reducer, an input bridge and a Feedback_Renderer. **`demo`** gets five Modes.

No new dependencies are needed. Everything uses `zod`, `react`, `vitest` and `fast-check`, which are already allowed.

### Research findings that shape the design

- `DeviceMotionEvent.requestPermission()` and `DeviceOrientationEvent.requestPermission()` need transient user activation, such as a button tap ([MDN: requestPermission](https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/requestPermission_static), [MDN: Detecting device orientation](https://developer.mozilla.org/en-US/docs/Web/API/Device_orientation_events/Detecting_device_orientation)). iOS also declines the request when the page is not served over HTTPS ([source](https://yal.cc/js-device-motion/)). The design therefore checks `isSecureContext` before it ever calls the request.
- `navigator.userActivation` is not available in the minimum supported Safari (iOS 15.4, see `browser-compatibility.md`). The Sensors_Package therefore decides "user gesture" from the DOM event passed in: it must be trusted (`isTrusted`) and of a click or touch type. This also forces both requests to be started synchronously inside the handler.
- Safari on iPhone does not implement `navigator.vibrate` ([caniuse](https://caniuse.com/vibration), [summary](https://dev.to/wingo-ui/web-vibration-api-haptic-feedback-on-android-and-iphone-32bk)). On the target device, haptic feedback therefore always takes the 150 ms screen flash path of Requirement 13.4. Real vibration happens only on Android browsers.
- iOS requires audio to start after a user gesture, so the Feedback_Renderer unlocks one `AudioContext` on the first trusted tap.
- Android Chrome has no `requestPermission` function. The design treats that as "granted without a prompt".

Content was rephrased for compliance with licensing restrictions.

### Key design decisions

| Decision | Rationale |
| --- | --- |
| A Mode is a named Layout. A Motion_Source is a `motion` Component inside it. | Matches Requirement 1.2, where `motion` is a Component type, and Requirement 11, where a Mode "passes the Layout_Schema". |
| `layout.set` and `mode.set` carry an optional `deviceId`. Without it, the relay fans out to every connected device. | Requirement 2.3 and 11.12 need a send to one new device. Requirement 2.1 needs a send to all. One host frame counts once toward the rate limit. |
| New payload schemas are `.strict()` and have no Zod `.default()`. Defaults (dead zone 0.1, rate 20) are applied by consumers. | The relay forwards the validated message. Strictness and no defaults make "forwarded unchanged" (Requirements 4.9, 12.10) literally true, and keep the round trip exact. |
| `input.event` gets an optional `mode` field (1 to 64 characters). | Requirement 11.14 and 11.15. Optional keeps every Phase 1 message valid (Requirement 19.3). |
| Untagged `input.event` is accepted only while the host has no Active_Mode. | Keeps Phase 1 `button.fire` working and still discards stale events once a Mode is active. |
| `setLayout` clears the Active_Mode name. Controllers then send untagged events. | A bare Layout has no Mode name. No `mode.changed` is emitted for it. |
| The Fire button is the Button whose Component_Id is exactly `button.fire`. It sends `button.fire` on press and no `.down` or `.up`. | Requirement 3.3 and 19.2. No extra option is needed. |
| Component ids must be valid Input_Names. All derived names (`<id>.down`, `<id>.up` for Buttons, otherwise `<id>`) must be unique and must not be reserved host event names. | `HostSession` already blocks `error` and `device.*` from controllers. `mode.changed` and `layout.rejected` are new host events and must not be spoofable. Derived-name uniqueness stops `a` (Button) and `a.down` colliding. |
| Button ids are at most 59 characters. | `<id>.down` must still fit the 64-character Input_Name limit. Requirement 3.6 already rejects ids that do not form a valid name. |
| Geometry checks `x + width <= 1` with a tolerance of 1e-9. | `0.7 + 0.3` style sums are not exact in IEEE 754. Without tolerance, visibly valid layouts would be rejected. |
| `motion.on` gets a second overload `on(name: string, handler: (e: InputEvent) => void)`. | Requirement 4.10 requires `motion.on` for layout-defined names. Declaration merging cannot cover ids chosen at run time. Known names keep their strict first overload. |
| Pure logic is separated from React and the DOM in every package. | The allowed dependencies exclude jsdom and testing-library. Gesture and state logic must be testable in plain Vitest. |

### Points in the requirements that need a decision

1. **Layout size versus message size.** Requirement 1.6 caps the Layout JSON at 16384 bytes, and Requirement 17.4 caps the whole encoded message at 16384 bytes. A Layout of 16300 bytes passes the first and fails the second after the envelope is added. The design keeps both limits. The Host_SDK checks the encoded message size before sending and throws `MotionError("message_too_large")`. Raising `MAX_MESSAGE_BYTES` would change Phase 1 behavior, so it is not proposed.
2. **Release events at a Mode change versus stale-event discard.** Requirement 11.9 tags release events with the previous Mode name. Requirement 11.15 makes the host discard events whose tag differs from the Active_Mode, and `setMode` changes the host's Active_Mode immediately. So these release events are normally discarded by the host. The design follows the requirements as written. The release events still matter for `setMode` called with a name the phone has not yet switched away from, and they keep the phone's own state consistent.
3. **Color format.** "Six-digit hexadecimal value" is read as `#RRGGBB` with a leading `#`. The strict pattern also prevents CSS injection through the color.
4. **Reporting rejected Modes.** Only a rejected Layout (Requirement 2.6) is reported to the host. A rejected Mode is discarded silently (Requirement 11.8).
5. **Calibrate action.** Requirement 9.7 defines a calibrate action but no caller. The design adds a small Calibrate button to the Controller_App, shown only while a tilt Motion_Source is active.
6. **Android permission state.** Where `requestPermission` is missing and the sensor events exist, the state is `granted` and sampling starts without a button.

## Architecture

```mermaid
flowchart LR
  subgraph Desktop["Desktop page (demo)"]
    Host["Host SDK<br/>@motionflow/core<br/>setLayout / registerMode / setMode / feedback"]
  end
  subgraph Relay["services/relay"]
    SM["SessionManager (pure)<br/>validate, route, effects"]
    WS["ws adapter"]
  end
  subgraph Phone["Phone (controller)"]
    CC["Controller_Client<br/>@motionflow/core/controller<br/>+ Input_Engine"]
    App["Controller_App<br/>reducer, bridge, Feedback_Renderer"]
    UI["controller-ui<br/>LayoutRenderer + components"]
    Sens["sensors<br/>permission, sampler"]
  end
  Proto["@motionflow/protocol<br/>schemas, Layout_Schema, codec"]
  Host -- layout.set / mode.set / feedback --> WS
  WS <--> SM
  WS -- forwarded, unchanged --> CC
  CC -- input.event (mode-tagged), layout.rejected --> WS
  WS -- input.event, layout.rejected --> Host
  CC --> App
  App --> UI
  App --> Sens
  Sens -- samples --> App
  UI -- ComponentEvent --> App
  App -- submit --> CC
  Host -.uses.-> Proto
  SM -.uses.-> Proto
  CC -.uses.-> Proto
  UI -.types.-> Proto
```

### Package changes

| Workspace | Change |
| --- | --- |
| `packages/protocol` | New files `primitives.ts` (moved `InputNameSchema`, size constants, `utf8ByteLength`, to break an import cycle; re-exported from `schemas.ts`), `layout.ts`, `feedback.ts`, `inputs.ts`. `schemas.ts`, `routes.ts`, `codec.ts` and `index.ts` extended. |
| `services/relay/src/core` | `session-manager.ts` gains `handleHostBroadcast` and shares `forwardFromDevice` with `handleInput`. `RouteRule.auth` gains `"host-session"`. No change to `types.ts` state or `LogEvent`. |
| `packages/core` | `internal/host-session.ts` (Layout, Modes, input filtering), `internal/input-engine.ts` (new), `controller.ts` (`submit`, rejection reporting, rate-limited hook), `types.ts` and `motion.ts` (new `Motion` members). |
| `packages/controller-ui` | Components, `LayoutRenderer`, pure gesture helpers. Adds `@motionflow/protocol` dependency and `react` peer dependency. |
| `packages/sensors` | Permission, normalization and sampler. No dependencies. |
| `controller` | `controller-state.ts`, `input-bridge.ts`, `feedback/` (planner, executor, effects), settings, new `ControllerView`. |
| `demo` | `modes.ts`, extended `demo-logic.ts`, mode selector and value display. |
| `scripts/check-boundaries.mjs` | New check that `packages/*` never import `apps/*` (Requirement 16.9), and that each `packages/*` `exports` map contains only documented entries (Requirement 16.4). |

`packages/react` stays empty. `apps/haunted-survival` is untouched.

### Message flow: switching a Mode

```mermaid
sequenceDiagram
  participant D as Demo page
  participant H as Host SDK
  participant R as Relay
  participant C as Controller_Client
  participant A as Controller_App
  D->>H: setMode("joystick")
  H->>H: validate name, store Active_Mode, emit mode.changed
  H->>R: mode.set { name, layout } (no deviceId)
  R->>R: decode (Zod), check host binding
  R-->>C: mode.set forwarded to every connected device
  C->>A: message (already validated by decode)
  A->>A: reducer: releaseAll(prev mode), replace layout
  A->>C: submit release events (tagged with prev mode)
  A->>A: stop or start sampling, render new layout
  C->>R: input.event { name, payload, mode: "joystick" }
  R-->>H: input.event unchanged
  H->>H: drop if mode tag differs from Active_Mode
  H->>D: handlers in registration order
```

### Message flow: joining while a Mode is active

1. Relay sends `device.connected` to the host (this also happens on a controller reconnect).
2. `HostSession` sends the current view (Layout or Mode) as `layout.set` or `mode.set` with `deviceId` set, before it emits its own `device.connected` event. Requirement 2.3 and 11.12 allow 500 ms; this is one synchronous send.
3. If the device disconnected in between, the relay answers `device_mismatch`. The host surfaces it through the existing `error` event. This is a rare race and is accepted.

## Components and Interfaces

### `@motionflow/protocol`

#### Layout (`layout.ts`)

```ts
export const MAX_COMPONENTS = 16;
export const MAX_LAYOUT_BYTES = 16384;
export const RESERVED_INPUT_NAMES: readonly string[]; // error, device.connected, device.disconnected, mode.changed, layout.rejected

export const LayoutSchema: z.ZodType<Layout>;
export type Layout = { components: Component[] };
export type Component = ButtonComponent | JoystickComponent | SliderComponent
  | KeypadComponent | RadarComponent | MotionComponent;

export type LayoutParseResult =
  | { ok: true; layout: Layout }
  | { ok: false; issues: ValidationIssue[] }; // first issue = first failing field

/** Never throws. */
export function parseLayout(input: unknown): LayoutParseResult;
export function encodeLayout(layout: Layout): string;
export function decodeLayout(text: string): LayoutParseResult; // invalid JSON gives path ""

/** Input_Names a component can produce, for example ["fire.down", "fire.up"] or ["stick"]. */
export function inputNamesOf(component: Component): string[];
```

`LayoutSchema` is an object schema whose `components` array has 1 to 16 items. Each item is a `z.discriminatedUnion("type", [...])` of plain objects. Cross-field rules run in one layout-level `superRefine` so that `discriminatedUnion` keeps working (Zod 3 does not accept `ZodEffects` as an option). Issues use paths such as `components.2.min` and messages such as `slider "volume": min must be less than max`, so the Component_Id is always named (Requirements 3.6, 5.3 to 5.5, 6.2, 6.3).

Cross-field rules, in the order they are reported:

1. Component_Id unique within the Layout.
2. Derived Input_Names unique and not in `RESERVED_INPUT_NAMES`.
3. For `button`, `<id>.down` and `<id>.up` are valid Input_Names.
4. Geometry: `x + width <= 1 + 1e-9`, `y + height <= 1 + 1e-9`.
5. Slider: `min < max`, `0 < step <= max - min`.
6. Keypad: key ids unique (issue names Component_Id and the duplicated key id).
7. Encoded size of the Layout is at most `MAX_LAYOUT_BYTES` (computed with `utf8ByteLength(JSON.stringify(layout))`).

#### Component input payloads (`inputs.ts`)

```ts
export const JoystickPayloadSchema;  // { x: finite in [-1,1], y: finite in [-1,1] }
export const KeypadPayloadSchema;    // { componentId: string, keyId: string }
export const TiltPayloadSchema;      // { pitch: finite in [-90,90], roll: finite in [-180,180] }
export const GyroPayloadSchema;      // { x, y, z: finite }
export function sliderPayloadSchema(c: SliderComponent): ZodType; // { value: finite in [min,max] }

export type InputCheck = { ok: true } | { ok: false; reason: string };
/** Checks an input.event against the active Layout. Names the Layout does not define pass. */
export function checkInputAgainstLayout(layout: Layout, name: string, payload: Record<string, JsonValue>): InputCheck;
```

The Host_SDK and tests use `checkInputAgainstLayout` for Requirement 4.11. The relay never calls it (Requirement 4.9).

#### Feedback (`feedback.ts`)

```ts
export const HapticFeedbackSchema;  // { kind:"haptic", deviceId?, pattern: int[1..1000] x 1..16 }
export const VisualFeedbackSchema;  // { kind:"visual", deviceId?, componentId?, effect: VisualEffect }
export const AudioFeedbackSchema;   // { kind:"audio", deviceId?, frequency 50..5000, durationMs int 20..2000, volume 0..1 }
export const RadarFeedbackSchema;   // { kind:"radar", deviceId?, componentId, points: RadarPoint[0..64] }
export const FeedbackPayloadSchema = z.discriminatedUnion("kind", [...]);
export type FeedbackPayload = z.infer<typeof FeedbackPayloadSchema>;
```

`VisualEffect` is a `discriminatedUnion("type")` of `flash`, `pulse` (both `{ color, durationMs }`) and `text` (adds `text` of 1 to 64 characters). `color` matches `/^#[0-9a-fA-F]{6}$/`. `RadarPoint` is `{ angle: [0,360), distance: [0,1], label?: 1..16 }`, all finite.

#### Messages (`schemas.ts`)

| Kind | Payload | `from` | `to` | `auth` |
| --- | --- | --- | --- | --- |
| `layout.set` | `{ deviceId?, layout }` | host | controllers (or one device) | `host-session` |
| `mode.set` | `{ deviceId?, name (1..64), layout }` | host | controllers (or one device) | `host-session` |
| `feedback` | `FeedbackPayload` | host | controllers (or one device) | `host-session` |
| `layout.rejected` | `{ deviceId, path (<=256), message (<=256) }` | controller | host | `registered` |
| `input.event` | existing fields plus `mode?` | controller | host | `registered` |

`MESSAGE_KINDS`, `MessageSchema` and `MESSAGE_ROUTES` gain the four entries. `MESSAGE_ROUTES` is typed `Record<MessageKind, RouteRule>`, so the compiler flags any missing route.

### `services/relay` core

`SessionManager.route` gets two changes.

1. A `host-session` rule requires `binding?.role === "host"`. Any other connection, including an unjoined one, gets `unauthorized` and nothing is forwarded (Requirements 2.9, 12.6). The existing `from: "host"` check only caught controllers.
2. `handleHostBroadcast(record, message, now)`:
   - Look up the session from the binding and set `lastActivityAt`.
   - If `payload.deviceId` is set and that device has no open connection, return `device_mismatch` to the host and nothing else (Requirement 12.7).
   - If it is set and connected, return one `send` effect to that device.
   - If it is absent, return one `send` effect per connected device, in device insertion order. Zero devices returns no effects and no error (Requirement 12.4).
   - The message object in each `send` is the decoded message, so the forward is unchanged because the schemas are strict.
3. `handleInput` is generalized to `forwardFromDevice` and also handles `layout.rejected` with the same registered-device and `deviceId` checks.

The core stays pure: no `node:` imports, no timers, injected clock and random (unchanged). `log` effects use only the existing `event`, `conn`, `code` and `sessionRef` fields, for example `{ event: "broadcast_rejected", code: "device_mismatch" }`. No Layout, feedback or sensor content reaches a log (Requirement 17.5).

Frames of the new kinds go through the existing `receive` pipeline: size check, JSON parse, Zod parse, then routing. Failures give `invalid_message` and count toward the invalid-frame limit (Requirements 17.1 to 17.3). The 60 messages per second guard runs first and counts one frame once, regardless of recipients (Requirement 12.11).

### `@motionflow/core` (host SDK)

```ts
interface Motion {
  // existing members unchanged
  readonly activeMode: string | null;
  setLayout(layout: Layout): void;
  registerMode(name: string, mode: Layout): void;
  setMode(name: string): void;
  feedback(message: FeedbackPayload): void;
  on<K extends keyof MotionEventMap>(name: K, handler: (event: MotionEventMap[K]) => void): Unsubscribe;
  on(name: string, handler: (event: InputEvent) => void): Unsubscribe; // names defined by a Layout
}
interface MotionEventMap { /* existing */ "mode.changed": { name: string }; "layout.rejected": { deviceId: string; path: string; message: string }; }
```

`MotionError` gains an optional `path` (fourth constructor argument) so Layout failures expose the first failing field as data as well as in the message. This is additive.

`HostSession` additions:

- `modes: Map<string, Layout>` and `view: { kind: "layout"; layout } | { kind: "mode"; name; layout } | null`.
- `setLayout(layout)`: `parseLayout`, check the encoded `layout.set` size, then store the view, clear `activeMode`, and send one broadcast frame if the connection is open. Any failure throws `MotionError` (`invalid_layout` or `message_too_large`) before any state change or send.
- `registerMode(name, mode)`: validate the name length and Layout, then `modes.set`. It never sends and never changes `activeMode`.
- `setMode(name)`: unknown name throws `mode_not_registered` and changes nothing. Otherwise store the view and send one broadcast. Emit `mode.changed` only when the name differs from the previous `activeMode`.
- `feedback(message)`: `FeedbackPayloadSchema.safeParse`, then send. Invalid input throws `invalid_feedback`.
- Inbound `input.event` filter, in this order: lifecycle-name guard (now including `mode.changed` and `layout.rejected`), mode tag check (Requirement 11.15), `checkInputAgainstLayout` against the active Layout (Requirement 4.11), then `bus.emit`. Any rejection is a silent drop and the session stays connected.
- Inbound `layout.rejected` emits the `layout.rejected` event.
- Before `start()` or while the connection is down, `setLayout`, `registerMode` and `setMode` store state and send nothing. The view is sent when a device connects.

The default `motion` object in `motion.ts` forwards the four new methods and `activeMode` with the same `require()` guard as the existing members.

### `@motionflow/core/controller` (Controller_Client and Input_Engine)

```ts
export interface InputSubmission {
  name: string;
  payload: Record<string, JsonValue>;
  /** "discrete" is never dropped or merged. "continuous" is coalesced per name. */
  kind: "discrete" | "continuous";
  /** Capture time, integer epoch ms. Never changed by delays. */
  timestamp: number;
  /** Active_Mode name when the value was produced. */
  mode?: string;
  /** Minimum spacing for this name when continuous. Default 25. */
  intervalMs?: number;
  /** A discrete event that ends a gesture; drops pending continuous values for the name. */
  final?: boolean;
}
interface ControllerClient {
  // existing members unchanged (send() keeps its Phase 1 behavior)
  submit(input: InputSubmission): void;
}
```

`send()` stays as it is, so the Phase 1 Fire path is untouched (Requirement 19.2). Layout-driven input goes through `submit()`.

**Input_Engine** (`internal/input-engine.ts`) is a pure class. It takes `now` as an argument on every call and owns no timers.

```ts
class InputEngine {
  constructor(transmit: (s: InputSubmission) => boolean);
  submit(s: InputSubmission, now: number): { nextWakeMs: number | null };
  tick(now: number): { nextWakeMs: number | null };
  onRateLimited(now: number): void;
}
```

State: a FIFO `discrete` queue, a `continuous: Map<name, InputSubmission>`, `sentTimes: number[]`, `lastSentAt: Map<name, number>` and `throttleUntil`.

`drain(now)`:

1. Drop `sentTimes` entries at or before `now - 1000`. `capacity = 40 - sentTimes.length`.
2. Send queued discrete events in order while `capacity > 0`. If `transmit` returns `false`, stop and keep the rest queued.
3. Then send pending continuous values, oldest capture time first, while `capacity > 0`. A value is eligible when `now - lastSentAt[name] >= intervalMs * (now < throttleUntil ? 2 : 1)`.
4. Return `nextWakeMs`: the earliest time that either the window frees a slot or a name becomes eligible, or `null` when nothing is pending.

`submit` of a `discrete` event drains immediately, so a press leaves within the 50 ms budget. A `final` discrete event removes the pending continuous value for its name first. A new `continuous` value replaces the pending one for the same name (coalescing, Requirement 10.2). `onRateLimited(now)` sets `throttleUntil = now + 2000`. Repeating it restarts the period and never stacks, so the rate never drops below one half (Requirement 10.6).

The discrete queue is bounded at 256 entries while disconnected. On overflow the oldest entry is dropped. This protects memory and is the one exception to "never dropped"; it only triggers when `transmit` keeps failing.

The client owns one `setTimeout` driven by `nextWakeMs`. It calls `engine.onRateLimited(Date.now())` when it sees `session.error` with code `rate_limited`. `transmit` builds the `input.event` with the submission's own `timestamp`, `mode` and the client's `deviceId`.

**Layout rejection.** In `handleMessage`, a failed `decode` with `invalid_message` is checked for `type === "layout.set"` in the raw JSON. The client then sends one `layout.rejected` with the first issue path and a fixed message ("layout rejected"). It never echoes Layout content. The app never receives the rejected message, so it keeps its previous Layout (Requirements 2.6, 11.8).

### `packages/controller-ui`

All gesture logic is pure and DOM-free. React components only wire pointer events to it.

```ts
// Pure helpers (exported and documented)
export function computeJoystickVector(dx: number, dy: number, radius: number, deadZone?: number): { x: number; y: number };
export function quantizeSlider(position: number, c: { min: number; max: number; step?: number }): number; // position in [0,1]
export function radarPointPosition(p: RadarPoint, radius: number): { x: number; y: number }; // 0 deg = top, clockwise
export function isInsideRect(x: number, y: number, r: { left: number; top: number; width: number; height: number }): boolean;

// Events the components emit (the app maps them to submissions)
export type ComponentEvent =
  | { type: "button"; id: string; phase: "down" | "up" }
  | { type: "joystick"; id: string; phase: "move" | "end"; x: number; y: number }
  | { type: "slider"; id: string; phase: "move" | "end"; value: number }
  | { type: "keypad"; id: string; keyId: string };

export function LayoutRenderer(props: {
  layout: Layout;
  onEvent: (e: ComponentEvent) => void;
  radarPoints: Readonly<Record<string, readonly RadarPoint[]>>;
  effects: Readonly<Record<string, ViewEffect>>; // key = Component_Id or "screen"
  disabled?: boolean;
}): JSX.Element;
export { Button, Joystick, Slider, Keypad, Radar };
```

Conventions: joystick x is positive to the right and y is positive up. The renderer positions each visual Component with `position: absolute` and percentage `left`, `top`, `width`, `height`, in list order. `motion` Components render nothing. Every control sets `touch-action: none` and uses pointer events (`setPointerCapture`); a Button treats `pointercancel` or a move outside its rect as a release. Every label, key label and effect text is a React text child, never `dangerouslySetInnerHTML`.

`computeJoystickVector`: let `len = hypot(dx, dy) / radius`. If `len > 1`, scale to length 1 with the same direction. If the (clamped) length is below `deadZone` (default 0.1), return `{ x: 0, y: 0 }`. Otherwise return the normalized vector.

`quantizeSlider`: `raw = min + position * (max - min)`. With a step, `k = floor((raw - min) / step + 0.5)` (ties round up), `value = min + k * step`, then reduce `k` while `value > max`. Without a step, `value = raw`. The result is always in `[min, max]`.

`controller` needs `@motionflow/controller-ui` and `@motionflow/sensors` in its `package.json`. Both stay `private` workspaces, and `check-boundaries.mjs` already checks that apps import only their public exports.

### `packages/sensors`

```ts
export interface SensorEnv {
  isSecureContext: boolean;
  hasDeviceMotion: boolean;
  hasDeviceOrientation: boolean;
  requestMotion?: () => Promise<"granted" | "denied">;
  requestOrientation?: () => Promise<"granted" | "denied">;
}
export function detectEnvironment(win: Window): SensorEnv;

export type MotionAvailability = "insecure" | "unsupported" | "needs_permission" | "granted";
/** Never calls a permission request. Precedence: insecure, unsupported, then permission. */
export function getMotionAvailability(env: SensorEnv): MotionAvailability;

export type PermissionOutcome = "granted" | "denied" | "insecure" | "unsupported" | "no_gesture";
/** Starts both requests synchronously, before any await. Forwards nothing unless the event is a trusted click or touch. */
export function requestMotionPermission(env: SensorEnv, gesture: Event): Promise<PermissionOutcome>;

export function normalizeTilt(beta: number, gamma: number, zero?: { pitch: number; roll: number }): { pitch: number; roll: number };

export class SensorConfigError extends Error { readonly field: "rate" }
export interface MotionSampler {
  start(): void; stop(): void;
  setRate(rate: number): void;                 // throws SensorConfigError, keeps previous rate
  calibrate(): { ok: true } | { ok: false; reason: "no_sample" };
}
export function createMotionSampler(options: {
  source: "tilt" | "gyroscope";
  rate?: number;                               // integer 1..30, default 20
  target: EventTarget; visibility: { hidden: boolean } & EventTarget;
  now: () => number;
  onSample: (sample: { payload: Record<string, number>; timestamp: number }) => void;
}): MotionSampler;
```

- **Permission.** `getMotionAvailability` returns `granted` when the environment is secure, supported and has no `requestMotion` (Android). It returns `needs_permission` when the request functions exist. On reload (Requirement 8.8) the app calls only `getMotionAvailability`, so a reloaded iOS page shows the button again. `requestMotionPermission` calls `requestMotion()` and `requestOrientation()` back to back, then awaits both. `denied` from either gives `denied`. The function never runs at page load, on reconnect or on Mode change, because only a click handler calls it.
- **Tilt.** `pitch = clamp(wrap180(beta), -90, 90)` and `roll = wrap180(gamma)`. With a zero reference, the result is `pitch = clamp(wrap180(pitch - zero.pitch), -90, 90)` and `roll = wrap180(roll - zero.roll)`. The calibrate action stores the latest absolute pair, so a sample at the calibrated orientation is exactly `(0, 0)`.
- **Gyroscope.** `rotationRate` maps to `{ x: beta, y: gamma, z: alpha }` in degrees per second.
- **Sample filter.** Any required field that is `null`, `undefined`, `NaN` or infinite drops the whole sample (Requirement 9.6).
- **Sampler.** It tracks the last valid orientation on every event, even events skipped by rate gating, so calibration uses the most recent valid sample. It emits when `now - lastEmit >= 1000 / rate`. On `visibilitychange` to hidden it removes its listeners. On visible it re-adds them in the same call, which is well inside 500 ms, and keeps the zero reference. `calibrate()` before any valid sample returns `no_sample` and keeps the old reference.

### `controller`

**`controller-state.ts`** is a pure reducer.

```ts
interface ControllerState { layout: Layout | null; mode: string | null; radar: Record<string, RadarPoint[]> }
type Incoming = Extract<Message, { type: "layout.set" | "mode.set" | "feedback" }>;
type Command =
  | { kind: "releaseAll"; mode: string | null }
  | { kind: "syncSampling" }                       // stop within 100 ms, or (re)start for the new motion components
  | { kind: "feedback"; action: FeedbackAction };
function reduce(state: ControllerState, msg: Incoming, ctx: FeedbackContext): { state: ControllerState; commands: Command[] };
```

A `layout.set` or `mode.set` yields `releaseAll(previous mode)` first, then the new state, then `syncSampling`. It never produces a join command, so the socket and session stay (Requirement 11.11). `layout: null` means "no Layout set", and the view renders the Phase 1 Fire button.

**`input-bridge.ts`** maps `ComponentEvent` to `InputSubmission` and tracks held components.

| Event | Submission |
| --- | --- |
| button `down` / `up` | discrete `<id>.down` / `<id>.up`, payload `{}`. For id `button.fire`: discrete `button.fire` on down, nothing on up. |
| joystick `move` | continuous `<id>`, `{ x, y }`, `intervalMs: 25` |
| joystick `end` | discrete final `<id>`, `{ x: 0, y: 0 }` |
| slider `move` | continuous `<id>`, `{ value }` |
| slider `end` | discrete final `<id>`, `{ value }` (the last value) |
| keypad | discrete `<id>`, `{ componentId, keyId }` |
| motion sample | continuous `<id>`, tilt `{ pitch, roll }` or gyro `{ x, y, z }`, `intervalMs: round(1000 / rate)` |

The bridge stamps `mode` from the Active_Mode at production time. `releaseAll(mode)` emits one `up`, zero joystick or last slider value for every held component, stamped with `mode`, then clears the held set.

**`feedback/`**:

- `planFeedback(msg, ctx): FeedbackAction` is pure. `ctx = { layout, feedbackEnabled, audioUnlocked, vibrationSupported }`.
- `executor.ts` performs side effects: `navigator.vibrate` (cancelled with `vibrate(0)` before a new pattern), one `AudioContext` with at most one live `OscillatorNode`, and effect timers.
- `effects.ts` holds the visual effect map with `add(effect, now)` and `prune(now)`. Expiry restores the previous appearance.
- `settings.ts` reads and writes `motionflow.feedback` in `localStorage`. The stored value is parsed with Zod and defaults to on.

**Views**: `ControllerView` renders the Fire button when `layout` is `null` and `LayoutRenderer` otherwise. The `StatusBar` is unchanged. New small views: `EnableMotionButton` and its denial, HTTPS and unsupported messages, `EnableAudioPrompt`, `FeedbackToggle` and `CalibrateButton`.

### `demo`

`modes.ts` defines five Layouts and registers them with `registerMode`: `joystick` (Joystick), `motion` (tilt and gyroscope `motion` Components), `slider` (Slider), `keypad-radar` (Keypad and Radar) and `fire` (Button `button.fire`). `demo-logic.ts` gains these behaviors:

- On `device.connected` the demo calls `setMode("fire")`.
- A mode selector calls `setMode(name)` once per selection. On a thrown error it keeps the previous indicator and shows an error.
- It subscribes to each input name with `motion.on` and shows the latest value per name.
- On `button.fire` it sends one haptic and one visual `feedback` addressed to the event's `deviceId`.
- While `keypad-radar` is active it sends Radar updates from a 100 ms interval and clears the interval on `mode.changed` away from it.

## Data Models

```ts
// Component (all ids: valid Input_Name, 1..64 chars, unique in the Layout)
type Box = { x: number; y: number; width: number; height: number }; // x,y in [0,1]; width,height in (0,1]; sums <= 1
type ButtonComponent   = { type: "button";   id: string; label?: string /* 1..32 */ } & Box;
type JoystickComponent = { type: "joystick"; id: string; deadZone?: number /* 0..0.9, default 0.1 at use */ } & Box;
type SliderComponent   = { type: "slider";   id: string; min: number; max: number; step?: number; label?: string } & Box;
type KeypadComponent   = { type: "keypad";   id: string; keys: { id: string /* 1..32 */; label: string /* 1..8 */ }[] /* 1..20 */ } & Box;
type RadarComponent    = { type: "radar";    id: string } & Box;
type MotionComponent   = { type: "motion";   id: string; source: "tilt" | "gyroscope"; rate?: number /* int 1..30, default 20 at use */ };

type Layout = { components: Component[] /* 1..16 */ };
```

Wire shapes for the new message kinds:

```jsonc
{ "v": 1, "type": "mode.set", "payload": { "name": "joystick", "layout": { "components": [ ... ] } } }
{ "v": 1, "type": "feedback", "payload": { "kind": "visual", "deviceId": "d1", "effect": { "type": "text", "text": "Hit!", "color": "#ff0000", "durationMs": 500 } } }
{ "v": 1, "type": "feedback", "payload": { "kind": "radar", "componentId": "radar", "points": [ { "angle": 90, "distance": 0.5, "label": "A" } ] } }
{ "v": 1, "type": "input.event", "payload": { "name": "stick", "payload": { "x": 0.5, "y": -1 }, "timestamp": 1700000000000, "deviceId": "d1", "mode": "joystick" } }
{ "v": 1, "type": "layout.rejected", "payload": { "deviceId": "d1", "path": "components.1.min", "message": "layout rejected" } }
```

Input names by Component:

| Component | `input.event` name | Payload |
| --- | --- | --- |
| Button | `<id>.down`, `<id>.up` (or `button.fire`) | `{}` |
| Joystick | `<id>` | `{ x, y }` |
| Slider | `<id>` | `{ value }` |
| Keypad | `<id>` | `{ componentId, keyId }` |
| Motion (tilt) | `<id>` | `{ pitch, roll }` |
| Motion (gyroscope) | `<id>` | `{ x, y, z }` |

Host state:

```ts
type HostView = null | { kind: "layout"; layout: Layout } | { kind: "mode"; name: string; layout: Layout };
// modes: Map<string, Layout>;  activeMode = view?.kind === "mode" ? view.name : null
```

Controller state is `ControllerState` above. Input_Engine state is described in the engine section. The relay adds no stored state.

`docs/protocol.md` is updated with the four kinds, the `mode` tag, and the Layout and feedback limits.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The properties cover the pure logic: schemas, codecs, the relay core, the host state model, the Input_Engine, the sensor math and the controller reducer. Rendering, pixel placement and wall-clock latency budgets (50 ms, 100 ms, 200 ms, 500 ms) are not properties. They are covered by example tests and the manual iPhone smoke test.

### Property 1: Protocol round trip

*For any* valid Layout, `decodeLayout(encodeLayout(layout))` returns a Layout equal to the original. *For any* valid `layout.set`, `mode.set`, `feedback`, `layout.rejected` or mode-tagged `input.event` message, `decode(encode(message))` returns the same message.

**Validates: Requirements 1.9, 1.10, 12.1**

### Property 2: Layout validation matches the reference model

*For any* candidate Layout built from near-boundary values (component count, type, id length and uniqueness, geometry, slider `min`, `max` and `step`, keypad keys, joystick dead zone, motion rate, button ids), `parseLayout` accepts it if and only if an independent reference predicate accepts it.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 3.6, 4.4, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3**

### Property 3: Validation failures name the first failing field

*For any* Layout rejected by `parseLayout`, the first issue has a non-empty path starting with `components` (or `""` for invalid JSON in `decodeLayout`). *For any* rejection caused by a single component, the issue message contains that Component_Id, and for keypad rejections also the key id.

**Validates: Requirements 1.8, 1.9, 2.2, 3.6, 5.3, 5.4, 5.5, 6.2, 6.3**

### Property 4: Message size boundary

*For any* valid `layout.set` or `mode.set` message, `decode(text)` succeeds if and only if the UTF-8 size of `text` is at most 16384 bytes. *For any* Layout whose own JSON exceeds 16384 bytes, `parseLayout` rejects it. A message of exactly 16384 bytes that is otherwise valid is accepted.

**Validates: Requirements 1.6, 17.3, 17.4**

### Property 5: Joystick vector invariants

*For any* touch offset `(dx, dy)`, radius greater than 0 and dead zone in `[0, 0.9]`, `computeJoystickVector` returns finite `x` and `y` with length at most 1. When the offset length exceeds the radius, the direction of the result differs from the direction of the offset by at most 0.001 radians. When the clamped length is below the dead zone, the result is `(0, 0)`.

**Validates: Requirements 4.1, 4.2, 4.3, 4.8**

### Property 6: Input payload validation against the Layout

*For any* Layout and any `input.event` whose name belongs to one of its Joystick, Slider, Keypad or Motion components, `checkInputAgainstLayout` accepts the payload if and only if it matches that component's payload schema (finite `x` and `y` in `[-1, 1]`; finite `value` in `[min, max]`; known `keyId` with matching `componentId`; tilt and gyro field ranges). Names that the Layout does not define are accepted.

**Validates: Requirements 4.1, 4.11, 5.1, 6.4**

### Property 7: Slider quantization

*For any* slider configuration with `min < max` and optional `0 < step <= max - min`, and any position in `[0, 1]`, `quantizeSlider` returns a finite value within `[min, max]`. When a step is set, `(value - min) / step` is an integer within floating-point tolerance, and the value is the nearest such step to the raw value, with ties rounded up unless that exceeds `max`.

**Validates: Requirements 5.1, 5.2, 5.7**

### Property 8: Input bridge naming, payloads and mode tags

*For any* `ComponentEvent` and Active_Mode name, the bridge produces submissions with the names and payloads of the Data Models table, and every submission carries the Active_Mode name that was active when the event was produced. A Button with id `button.fire` produces exactly one `button.fire` on press and nothing on release. A Joystick or Slider `end` produces exactly one discrete final submission, and a Keypad press produces exactly one submission with the Component_Id and key id.

**Validates: Requirements 3.1, 3.2, 3.3, 4.5, 5.6, 6.4, 11.14**

### Property 9: Release completeness on cancel and Mode change

*For any* sequence of Button, Joystick and Slider events ending in a Mode change, a pointer cancel, or a pointer leaving the Button bounds, the bridge emits exactly one release submission (`.up`, zero vector, or last slider value) for every held component, stamped with the previous Mode name, before any submission for the new Layout. Afterwards no component is held.

**Validates: Requirements 3.5, 11.9**

### Property 10: Send rate cap

*For any* sequence of discrete and continuous submissions with non-decreasing times and any interleaving of `tick` and `onRateLimited` calls, the Input_Engine transmits at most 40 messages in any window of 1000 ms.

**Validates: Requirements 4.6, 10.1, 10.8**

### Property 11: Discrete events are preserved and ordered

*For any* sequence of submissions that is followed by enough ticks to drain, every discrete submission is transmitted exactly once, in submission order, and none is merged or dropped (while `transmit` succeeds). Queued discrete events are transmitted before any continuous value in the same drain.

**Validates: Requirements 6.6, 10.3, 10.4, 10.8**

### Property 12: Continuous values are coalesced and finals supersede

*For any* sequence of continuous submissions, after draining, the last transmitted value for each name equals the last value submitted for that name. Between two transmissions of the same name, at least `intervalMs` has passed. No continuous value for a name is transmitted after a later `final` discrete submission of that name until a newer continuous value for it is submitted.

**Validates: Requirements 4.5, 4.7, 5.6, 10.2, 10.4**

### Property 13: Adaptive throttling after `rate_limited`

*For any* submission stream and any times of `onRateLimited`, the minimum spacing for a name is `intervalMs` outside throttle windows and `2 * intervalMs` inside a 2000 ms window that starts at the latest error. A repeated error restarts the window and never doubles the spacing again. Once 2000 ms pass with no error, the configured spacing is restored.

**Validates: Requirements 10.5, 10.6**

### Property 14: Timestamps keep capture time

*For any* submission and any delay caused by the rate cap, the transmitted `input.event` has the submission's integer `timestamp` unchanged.

**Validates: Requirements 10.7**

### Property 15: Tilt normalization and calibration

*For any* finite `(beta, gamma)` and any finite zero reference, `normalizeTilt` returns `pitch` in `[-90, 90]` and `roll` in `[-180, 180]`. *For any* orientation `o`, normalizing `o` with the zero reference set to the normalized `o` returns `(0, 0)`.

**Validates: Requirements 9.3, 9.7, 9.11**

### Property 16: Sample validity and shape

*For any* raw sensor event, the sampler emits a sample if and only if every required field for its source is a finite number. Emitted tilt samples contain finite `pitch` and `roll`. Emitted gyroscope samples contain finite `x`, `y` and `z`. A dropped sample never stops later valid samples.

**Validates: Requirements 9.1, 9.2, 9.6**

### Property 17: Sampler rate configuration and gating

*For any* rate value, the sampler accepts it if and only if it is an integer from 1 to 30. A rejected rate throws `SensorConfigError` with field `rate` and leaves the previous rate (or the default 20) in force. *For any* accepted rate and event stream, the number of emitted samples in any 1000 ms window is at most the rate plus one.

**Validates: Requirements 9.4, 9.5**

### Property 18: Sampler visibility and calibration lifecycle

*For any* sequence of sensor events, hidden and visible transitions and calibrate calls, no sample is emitted while the page is hidden. After it becomes visible, sampling resumes with the zero reference unchanged. A `calibrate()` before any valid sample returns `no_sample` and keeps the existing reference.

**Validates: Requirements 9.8, 9.9, 9.10**

### Property 19: Motion availability and permission gating

*For any* environment (secure or not, motion and orientation supported or not, request functions present or not) and any gesture event, `getMotionAvailability` follows the precedence insecure, unsupported, needs permission, granted, and calls no request function. `requestMotionPermission` calls both request functions, both before its first `await`, if and only if the environment is secure, supported and has request functions, and the event is trusted and of a click or touch type. Otherwise it calls none and returns the matching outcome. After a `denied` outcome, no request is made until another trusted gesture arrives.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8**

### Property 20: Relay host fan-out

*For any* set of sessions, each with any number of connected devices, and any host frame of kind `layout.set`, `mode.set` or `feedback`, with or without a `deviceId`, the relay emits `send` effects to exactly the targeted connected device, or to all connected devices of the host's session when untargeted. No other connection receives it. Each forwarded message equals the one sent. A session with zero connected devices produces no effects and no error. One host frame counts once toward its connection's rate limit regardless of recipients.

**Validates: Requirements 2.1, 2.8, 12.2, 12.3, 12.4, 12.10, 12.11**

### Property 21: Relay rejects non-hosts and unknown targets

*For any* connection that is not the bound host of a session (unjoined, controller, or host of another session) sending `layout.set`, `mode.set` or `feedback`, the relay sends that sender an `unauthorized` error and forwards nothing. *For any* host frame with a `deviceId` that has no open connection in its session, the relay sends the host a `device_mismatch` error and forwards nothing.

**Validates: Requirements 2.9, 12.6, 12.7**

### Property 22: Relay validates new kinds before acting

*For any* frame of a new kind that fails its schema or exceeds 16384 bytes, the relay sends the sender `invalid_message`, forwards nothing, leaves session state unchanged and counts the frame toward the invalid-frame limit. *For any* text with an undefined `type`, the relay answers with an error, keeps the connection open and continues to forward valid messages.

**Validates: Requirements 12.5, 17.1, 17.2, 19.4**

### Property 23: Relay forwards controller messages unchanged

*For any* registered device and any valid `input.event` (any valid name, with or without a `mode` tag) or `layout.rejected` message with a matching `deviceId`, the relay forwards the message unchanged to the host of the same session only, with no change to relay code for new names. A mismatched `deviceId` produces `device_mismatch` and no forward.

**Validates: Requirements 2.6, 4.9, 11.14, 16.8**

### Property 24: No payload content in relay logs

*For any* sequence of valid and invalid frames whose Layout labels, feedback text and input payloads contain unique marker strings, no `log` effect, serialized to JSON, contains a marker, a credential, a token or a reconnect secret.

**Validates: Requirements 17.5**

### Property 25: Feedback validation matches the reference model

*For any* candidate feedback payload built from near-boundary values (haptic segment count and length, visual effect type, color, duration and text length, audio frequency, duration and volume, radar point count, angle, distance and label), `FeedbackPayloadSchema` accepts it if and only if an independent reference predicate accepts it. Unknown kinds and missing or non-finite fields are rejected.

**Validates: Requirements 7.2, 7.3, 7.6, 7.7, 12.1, 13.2, 13.3, 14.3, 14.4, 14.8, 15.2, 15.3**

### Property 26: Host Layout and Mode state model

*For any* sequence of `setLayout`, `registerMode`, `setMode` and `on("mode.changed")` calls with valid and invalid arguments, the host's `activeMode`, stored Modes, sent frames and `mode.changed` calls equal those of a reference model. Specifically: invalid Layouts, invalid names and unknown Modes throw `MotionError` and change nothing and send nothing. `registerMode` sends nothing and keeps the Active_Mode. `setMode` sends one frame. `mode.changed` fires only when the name differs, in registration order. A valid `setLayout` sends one frame and clears the Active_Mode.

**Validates: Requirements 1.7, 1.8, 2.1, 2.2, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.13**

### Property 27: Current view is delivered to joining devices

*For any* host view (none, Layout or Mode) and any device that joins or reconnects, the host sends exactly one targeted frame carrying the current view to that device, and none when the view is `null`. A view change while no device is connected is sent to later devices.

**Validates: Requirements 2.3, 11.12**

### Property 28: Host input filtering

*For any* Active_Mode, any `input.event` mode tag (missing, equal or different) and any payload, the host invokes the handlers of the event's name, in registration order, if and only if the tag equals the Active_Mode name (or both are absent), and the payload passes `checkInputAgainstLayout`. Rejected events invoke no handler and leave the session connected. `button.fire` events from Phase 1 controllers invoke handlers exactly once each while no Mode is active.

**Validates: Requirements 4.10, 4.11, 11.15, 19.1**

### Property 29: Controller reducer transitions

*For any* sequence of valid `layout.set` and `mode.set` messages, the reducer's Layout and Mode equal the last accepted message, and each change yields `releaseAll(previous Mode)` before the state change and a `syncSampling` command, and no join command. *For any* sequence that includes invalid frames, those frames never reach the reducer and the state is unchanged by them. `layout: null` renders only the Fire button.

**Validates: Requirements 2.4, 2.5, 2.7, 11.7, 11.8, 11.10, 11.11, 12.8, 12.9, 19.2**

### Property 30: Invalid Layout is reported once

*For any* `layout.set` frame whose Layout fails the Layout_Schema, the Controller_Client sends exactly one `layout.rejected` carrying the first failing path and the device id, the app state is unchanged, and the connection stays open. No Layout text appears in the report.

**Validates: Requirements 2.6**

### Property 31: Feedback planner

*For any* valid feedback message and any context (Layout, feedback on or off, audio unlocked or locked, vibration supported or not), `planFeedback` returns: for haptic, nothing when feedback is off, else a vibration with the pattern when supported, else a 150 ms flash; for audio, a tone only when feedback is on and audio is unlocked; for visual, an effect on the target Component when it exists in the Layout and is visual, the whole screen when untargeted, and nothing for an unknown target; for radar, an update only when the target is a Radar in the Layout.

**Validates: Requirements 7.8, 13.1, 13.4, 13.5, 14.1, 14.2, 14.7, 15.1, 15.5, 15.7**

### Property 32: Radar point placement

*For any* radar point and radius, `radarPointPosition` returns a point whose distance from the center is `distance * radius`, whose angle is measured clockwise from the top, and which lies within the radar circle. Angle 0 is directly above the center, 90 is to the right, 180 is below and 270 is to the left.

**Validates: Requirements 7.1**

### Property 33: Radar updates replace points

*For any* sequence of valid radar updates for a Radar in the Layout, the displayed points equal the points of the latest update, and an empty update leaves none. A Layout or Mode change clears every Radar.

**Validates: Requirements 7.4, 7.5**

### Property 34: Text renders as plain text

*For any* string used as a label, key label, Button label or visual effect text, the rendered markup contains the same element structure as rendering a fixed safe string, with the characters of the input present only as escaped text.

**Validates: Requirements 14.5, 17.6**

### Property 35: Phase 1 messages stay valid

*For any* valid Phase 1 message (`session.*`, `device.*`, `input.event` without `mode`, `ping`, `pong`), `decode` accepts it and returns it unchanged by the new schemas.

**Validates: Requirements 19.3**

### Property 36: Demo shows the latest value per input name

*For any* sequence of `input.event` values for several names, the demo's displayed value for each name equals the last value received for it.

**Validates: Requirements 18.5**

## Error Handling

| Situation | Behavior |
| --- | --- |
| Host passes an invalid Layout, Mode or feedback | `MotionError` (`invalid_layout`, `invalid_feedback`, `mode_not_registered`, `invalid_mode_name`) with the first failing `path`. No state change, no send. |
| Layout or Mode message over the 16384-byte frame limit | `MotionError("message_too_large")` from the host before sending. If it reaches the relay: `invalid_message` and one invalid-frame count. |
| Non-host sends a host-only kind | Relay sends `unauthorized` to the sender. Connection stays open. Nothing forwarded. |
| Host targets an unknown or disconnected device | Relay sends `device_mismatch` to the host. Nothing forwarded. A host that raced a disconnect sees it on the `error` event. |
| Zero devices for an untargeted frame | No effects and no error. |
| Controller receives an invalid `layout.set` | One `layout.rejected` to the host with the first path. The phone keeps its Layout. |
| Controller receives an invalid `mode.set` or `feedback` | Discarded silently. The connection stays open. |
| Radar update for an unknown Component or with a bad point | Whole update discarded (schema failure or planner `none`). Previous points stay. |
| Host receives a stale-Mode or malformed Joystick, Slider or Keypad event | Dropped silently. Session stays connected. |
| Relay answers `rate_limited` | Input_Engine halves continuous rates for 2000 ms and restarts the period on repeats. Discrete events are never dropped by this. |
| `transmit` fails (socket not open) | Discrete events stay queued (bounded at 256, oldest dropped on overflow). Continuous values are replaced by newer ones. |
| Motion is insecure or unsupported | Message shown. No request. Non-motion Components stay usable. |
| Motion permission denied | Message with Safari settings steps. No sampling. Next request only on another tap. |
| Sensor sample has a bad field | Sample dropped. Sampling continues. |
| Invalid sampler rate | `SensorConfigError` (`field: "rate"`). Previous rate kept. |
| Calibrate before any valid sample | `{ ok: false, reason: "no_sample" }`. Reference kept. |
| No vibration support (all iPhone Safari) | 150 ms full-screen flash instead. |
| Audio not unlocked | Audio feedback skipped, not queued. Prompt shown. |
| Stored feedback setting is corrupt | Zod parse fails and the setting defaults to on. |
| `localStorage` unavailable | Setting is kept in memory for the page load. |

No error path logs Layout, feedback or sensor content. Relay log events keep the existing fields only.

## Testing Strategy

### Why property-based testing applies

Most of this feature is pure logic with large input spaces: schemas and codecs, the relay's routing rules, the host state machine, the Input_Engine, sensor math and the controller reducer. Those get fast-check properties. React rendering, CSS styling, real vibration, real audio and real sensors are not properties. They get example tests with fakes and a manual device check.

### Property-based tests

- Library: `fast-check` 3.23.1 with `vitest`. No other test dependency is added.
- Location: `tests/properties/`, one file per area (`layout.property.test.ts`, `feedback.property.test.ts`, `relay-broadcast.property.test.ts`, `input-engine.property.test.ts`, `sensors.property.test.ts`, `host-modes.property.test.ts`, `controller-state.property.test.ts`). Shared generators go in `tests/support/arbitraries.ts`.
- Each property is one `fc.assert(fc.property(...))`. `vitest.setup.ts` sets `numRuns: 100` globally, which meets the minimum of 100 iterations. Increase `numRuns` locally only for the size-boundary and model-based tests.
- Tag every test:
  - `// Feature: controller-input-modes, Property N: <title>`
  - `// **Validates: Requirements X.Y**`
- Generators:
  - **Layouts:** build valid Layouts from component arbitraries, and a `mutate` arbitrary that applies one boundary fault (count 0 or 17, duplicate id, `x + width` just over 1, `min == max`, `step` of 0, 21 keys, dead zone 0.91 and similar) so the reference predicate and the schema are compared on the edges. Map `-0` to `0` in number arbitraries, because JSON cannot carry `-0` and round trips would otherwise fail on a technicality.
  - **Sensor events:** `fc.double` with `noNaN: false` and `noDefaultInfinity: false` mixed with `null` and `undefined`.
  - **Relay:** reuse the Phase 1 `FakeClock`, seeded random source and session builders. Drive `SessionManager` directly, with no sockets.
  - **Host and controller:** `FakeNetwork` connects `HostSession` and `ControllerClient` to the pure relay core.
  - **Engine:** a sequence arbitrary of `submit`, `tick` and `onRateLimited` operations with non-decreasing times.
- Properties 10 to 14 check the engine through a recording `transmit`, so they need no timers. The client's own `setTimeout` is tested with Vitest fake timers in an example test.
- Property 4 is paired with a deterministic example that pads a key id until the encoded message is exactly 16384 bytes.
- Property 34 renders with `renderToStaticMarkup` (already used in `controller/src/controller.test.tsx`). It compares tag sequences, so it needs no DOM library.
- Existing Phase 1 properties keep running unchanged. Property 24 extends Phase 1 Property 22 (no secrets in logs) to the new kinds.

### Unit and example tests

Colocated `*.test.ts` and `*.test.tsx` files cover:

- The Fire-only default view and `button.fire` press (Requirements 2.7, 19.2).
- `isInsideRect` and the Button gesture helper for press, move out and cancel.
- A Joystick that is held still emits nothing (Requirement 4.7).
- The enable-motion button, denial, HTTPS and unsupported messages, and the Calibrate button, as markup with a fake `SensorEnv`.
- The executor with fake `navigator.vibrate` and fake `AudioContext`: a new haptic pattern cancels the old one, only one tone plays, the first trusted tap unlocks audio, and a locked context skips audio (Requirements 13.6, 15.4, 15.8).
- Visual effect expiry with a fake clock (Requirement 14.6).
- `check-boundaries.mjs` run against temporary directories: an app importing a package `src`, a deep path outside `exports`, a forbidden term in `packages/core`, a package importing `apps/*`, and an `exports` entry that is not a documented entry point (Requirements 16.4, 16.5, 16.6, 16.9).
- `motion.typecheck.ts` updated with the four new members, the two `on` overloads and a `@ts-expect-error` for a wrong handler type (Requirement 16.1).
- Smoke imports of `@motionflow/controller-ui` and `@motionflow/sensors` through their `exports` maps (Requirements 16.2, 16.3).
- Demo (`demo`): five registered Modes, `setMode("fire")` on `device.connected`, indicator updates, selection calls `setMode` once, failure keeps the indicator and shows an error, `button.fire` sends one haptic and one visual feedback to the sender, and Radar updates at most 10 per second and stop within 100 ms of leaving the Mode, all with fake timers (Requirements 18.1 to 18.10).

### Integration tests

`tests/integration/` gets one `FakeNetwork` scenario (host, relay core, two controllers) that runs `registerMode` x3, `setMode`, a Joystick input, a Mode switch with a held Button, and radar feedback, and one real `ws` scenario with `startRelay` and `TestClient` that checks a Layout and feedback travel over a socket.

### Manual device check

`docs/smoke-test.md` gets an iPhone Safari section: the HTTPS pairing via `pnpm certs`, the one-tap motion prompt, deny then re-enable in Safari settings, tilt and gyroscope values on the demo page, the flash fallback for haptics, the audio unlock prompt, and a Mode switch while a Button is held. This is the only check of the latency budgets (50, 100, 200 and 500 ms) and of real sensor behavior.

### Verification gates

`pnpm test` exits 0 with no skipped tests. `pnpm typecheck` passes in strict mode for every workspace, including `tsc -p scripts`. `pnpm lint` reports no boundary or term violations.
