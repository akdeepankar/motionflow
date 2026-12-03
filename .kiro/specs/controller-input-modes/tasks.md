# Implementation Plan: Controller Input Modes

## Overview

The plan builds the feature bottom-up in TypeScript (the language of the design and the repository). Each step adds code that a later step uses, and the demo wires everything together at the end.

1. `@motionflow/protocol`: shared schemas, Layout, feedback and message kinds.
2. `services/relay`: routing of the new kinds in the pure `SessionManager`.
3. `@motionflow/core`: Input_Engine, Controller_Client and Host_SDK changes.
4. `packages/controller-ui` and `packages/sensors`: pure logic first, then components.
5. `controller` and `demo`: reducer, bridge, feedback, views and five Modes.
6. Boundary lint, docs and integration tests.

Steering rules apply to every task:

- Apps import only public package exports. No deep paths, no `src` imports, no `exports` entries beyond documented entry points.
- The relay core stays pure: injected clock and random source, effects as return values, no timers and no `node:` imports in `services/relay/src/core`.
- All data from a trust boundary (WebSocket, URL, storage, env) is parsed with Zod.
- No game or theme terms (`haunted`, `ghost`, `horror`, `spooky`, `monster`, `survival`) in `packages/core`, `packages/protocol` or `services/relay`. This includes test names, fixtures and comments in those workspaces.
- No secrets, Layout content, feedback payloads or sensor values in logs.
- Only the allowed dependencies are used (`zod`, `ws`, `vitest`, `fast-check`, `react`, `react-dom`, `vite`, `qrcode`).

## Tasks

- [x] 1. Protocol: primitives, Layout, inputs, feedback and message kinds
  - [x] 1.1 Set up shared test support for property tests
    - Add `vitest.setup.ts` that sets `fc.configureGlobal({ numRuns: 100 })` and register it in the Vitest config. Make sure `tests/**/*.test.ts` is included.
    - Create `tests/support/arbitraries.ts` with generators for valid components, valid Layouts, a `mutate` arbitrary that applies one boundary fault, and a number arbitrary that maps `-0` to `0`.
    - Add `fast-check` imports only; add no new dependency.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

  - [x] 1.2 Extract protocol primitives
    - Create `packages/protocol/src/primitives.ts` with `InputNameSchema`, the size constants and `utf8ByteLength`, moved from `schemas.ts`.
    - Re-export them from `schemas.ts` so no existing import breaks.
    - _Requirements: 19.3, 1.6_

  - [x] 1.3 Implement the Layout schema
    - Create `packages/protocol/src/layout.ts` with `MAX_COMPONENTS`, `MAX_LAYOUT_BYTES`, `RESERVED_INPUT_NAMES`, `LayoutSchema`, the Component types, `parseLayout`, `encodeLayout`, `decodeLayout` and `inputNamesOf`.
    - Use `z.discriminatedUnion("type", ...)` for components and one layout-level `superRefine` for the cross-field rules, in the design order: unique ids, derived names unique and not reserved, button `.down` and `.up` names valid, geometry with 1e-9 tolerance, slider `min`, `max` and `step`, keypad key ids, encoded size.
    - Make every object `.strict()` and use no Zod `.default()`.
    - Name the Component_Id (and the key id for keypads) in issue messages. `decodeLayout` returns path `""` for invalid JSON.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.9, 3.6, 4.4, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3_

  - [x] 1.4 Implement component input payload schemas
    - Create `packages/protocol/src/inputs.ts` with `JoystickPayloadSchema`, `KeypadPayloadSchema`, `TiltPayloadSchema`, `GyroPayloadSchema`, `sliderPayloadSchema` and `checkInputAgainstLayout`.
    - Names that the Layout does not define must pass.
    - _Requirements: 4.1, 4.11, 5.1, 6.4_

  - [x] 1.5 Implement the feedback schemas
    - Create `packages/protocol/src/feedback.ts` with the haptic, visual, audio and radar schemas, `FeedbackPayloadSchema` and the `FeedbackPayload` type.
    - Color is `/^#[0-9a-fA-F]{6}$/`. Radar accepts 0 to 64 points with angle in `[0, 360)`, distance in `[0, 1]` and an optional label of 1 to 16 characters.
    - _Requirements: 7.2, 7.3, 7.6, 7.7, 12.1, 13.2, 14.3, 14.4, 15.2_

  - [x] 1.6 Add the new message kinds, routes and codec support
    - Extend `schemas.ts` with `layout.set`, `mode.set`, `feedback` and `layout.rejected`, and add the optional `mode` field (1 to 64 characters) to `input.event`.
    - Extend `MESSAGE_KINDS`, `MessageSchema` and `MESSAGE_ROUTES` (typed `Record<MessageKind, RouteRule>`). Add `"host-session"` to `RouteRule.auth`.
    - Export the new documented symbols from `packages/protocol/src/index.ts` and keep the `exports` map unchanged.
    - Keep the 16384-byte limit in `decode` unchanged.
    - _Requirements: 2.8, 2.9, 11.14, 12.1, 12.5, 17.1, 17.3, 17.4, 19.3_

  - [x] 1.7 Write property test for protocol round trip
    - File: `tests/properties/protocol-roundtrip.property.test.ts`
    - **Property 1: Protocol round trip**
    - **Validates: Requirements 1.9, 1.10, 12.1**

  - [x] 1.8 Write property test for Layout validation against a reference model
    - File: `tests/properties/layout-validation.property.test.ts`
    - **Property 2: Layout validation matches the reference model**
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 3.6, 4.4, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3**

  - [x] 1.9 Write property test for first-failing-field reporting
    - File: `tests/properties/layout-validation.property.test.ts` (same file as 1.8, add after it)
    - **Property 3: Validation failures name the first failing field**
    - **Validates: Requirements 1.8, 1.9, 2.2, 3.6, 5.3, 5.4, 5.5, 6.2, 6.3**

  - [x] 1.10 Write property test for the message size boundary
    - File: `tests/properties/message-size.property.test.ts`
    - **Property 4: Message size boundary**
    - Include the deterministic example that pads a key id until the encoded message is exactly 16384 bytes.
    - **Validates: Requirements 1.6, 17.3, 17.4**

  - [x] 1.11 Write property test for input payload validation against the Layout
    - File: `tests/properties/input-payloads.property.test.ts`
    - **Property 6: Input payload validation against the Layout**
    - **Validates: Requirements 4.1, 4.11, 5.1, 6.4**

  - [x] 1.12 Write property test for feedback validation
    - File: `tests/properties/feedback-validation.property.test.ts`
    - **Property 25: Feedback validation matches the reference model**
    - **Validates: Requirements 7.2, 7.3, 7.6, 7.7, 12.1, 13.2, 13.3, 14.3, 14.4, 14.8, 15.2, 15.3**

  - [x] 1.13 Write property test for Phase 1 message compatibility
    - File: `tests/properties/phase1-compat.property.test.ts`
    - **Property 35: Phase 1 messages stay valid**
    - **Validates: Requirements 19.3**

- [x] 2. Checkpoint - Protocol complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 3. Relay: route the new message kinds
  - [x] 3.1 Add host-session auth and host broadcast to the SessionManager
    - In `services/relay/src/core/session-manager.ts`, enforce `auth: "host-session"` (only a connection bound with role `host` passes; anyone else gets `unauthorized` and nothing is forwarded).
    - Add `handleHostBroadcast(record, message, now)`: update `lastActivityAt`; with a `deviceId`, return `device_mismatch` to the host when that device has no open connection, otherwise one `send` to it; without a `deviceId`, one `send` per connected device in insertion order, and no effects and no error for zero devices.
    - Forward the decoded message object unchanged. Count one host frame once toward the rate limit.
    - Use only the existing `log` event fields. Add no timers, no `node:` imports and no new state.
    - _Requirements: 2.1, 2.8, 2.9, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.10, 12.11, 17.1, 17.2, 17.3, 17.5, 17.8_

  - [x] 3.2 Generalize controller-side forwarding
    - In the same file, generalize `handleInput` into `forwardFromDevice` and use it for `input.event` and `layout.rejected` (registered-device check, `deviceId` match, forward unchanged to the host of that session only).
    - Make sure an undefined message type still returns an error, keeps the connection open and does not stop later valid messages.
    - _Requirements: 2.6, 4.9, 11.14, 16.8, 19.4, 19.5_

  - [x] 3.3 Write property test for relay host fan-out
    - File: `tests/properties/relay-fanout.property.test.ts`
    - **Property 20: Relay host fan-out**
    - **Validates: Requirements 2.1, 2.8, 12.2, 12.3, 12.4, 12.10, 12.11**

  - [x] 3.4 Write property test for non-host and unknown-target rejection
    - File: `tests/properties/relay-authorization.property.test.ts`
    - **Property 21: Relay rejects non-hosts and unknown targets**
    - **Validates: Requirements 2.9, 12.6, 12.7**

  - [x] 3.5 Write property test for relay validation of new kinds
    - File: `tests/properties/relay-validation.property.test.ts`
    - **Property 22: Relay validates new kinds before acting**
    - **Validates: Requirements 12.5, 17.1, 17.2, 19.4**

  - [x] 3.6 Write property test for controller message forwarding
    - File: `tests/properties/relay-forwarding.property.test.ts`
    - **Property 23: Relay forwards controller messages unchanged**
    - **Validates: Requirements 2.6, 4.9, 11.14, 16.8**

  - [x] 3.7 Write property test for log content
    - File: `tests/properties/relay-logs.property.test.ts`
    - **Property 24: No payload content in relay logs**
    - **Validates: Requirements 17.5**

- [x] 4. Checkpoint - Relay complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Core: Input_Engine, Controller_Client and Host_SDK
  - [x] 5.1 Implement the pure Input_Engine
    - Create `packages/core/src/internal/input-engine.ts` with `InputEngine` (`submit`, `tick`, `onRateLimited`) and the `InputSubmission` type.
    - Take `now` as an argument on every call. Use no timers. Keep a FIFO discrete queue (bounded at 256), a coalescing continuous map, `sentTimes`, `lastSentAt` and `throttleUntil`.
    - Enforce the 40 per 1000 ms cap, discrete-before-continuous ordering, `final` superseding pending continuous values, and the 2000 ms halved rate that restarts and never stacks.
    - _Requirements: 4.5, 4.6, 4.7, 5.6, 6.6, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_

  - [x] 5.2 Extend the Controller_Client
    - In `packages/core/src/controller.ts`, add `submit(input)`, backed by the engine, with one `setTimeout` driven by `nextWakeMs`. Keep `send()` unchanged.
    - Build `input.event` from the submission's own `timestamp` and `mode`. Call `engine.onRateLimited(Date.now())` on a `session.error` with code `rate_limited`.
    - When `decode` fails with `invalid_message` for a raw `layout.set`, send one `layout.rejected` with the first issue path, the device id and the fixed message `layout rejected`. Never echo Layout content.
    - Parse every incoming message with Zod through `decode`. Discard invalid `mode.set` and `feedback` silently.
    - _Requirements: 2.4, 2.6, 10.5, 10.6, 10.7, 11.8, 12.8, 12.9_

  - [x] 5.3 Add the new public types and `MotionError.path`
    - In `packages/core/src/types.ts`, add the new `Motion` members (`activeMode`, `setLayout`, `registerMode`, `setMode`, `feedback`, the second `on` overload), the `mode.changed` and `layout.rejected` entries of `MotionEventMap`, and the optional fourth `path` argument of `MotionError`.
    - Keep every Phase 1 signature unchanged.
    - _Requirements: 1.8, 16.1, 19.1_

  - [x] 5.4 Implement Layout, Mode and feedback state in HostSession
    - In `packages/core/src/internal/host-session.ts`, add `modes`, `view`, `setLayout`, `registerMode`, `setMode` and `feedback` per the design. Validate with `parseLayout` and `FeedbackPayloadSchema`. Check the encoded frame size before sending and throw `MotionError("message_too_large")`.
    - Throw `invalid_layout`, `invalid_feedback`, `mode_not_registered` or `invalid_mode_name` before any state change or send.
    - Emit `mode.changed` only when the name differs. Store state and send nothing before `start()` or while disconnected.
    - On `device.connected`, send the current view once with `deviceId`, before emitting the host's own `device.connected` event.
    - Filter inbound `input.event` in order: lifecycle-name guard (including `mode.changed` and `layout.rejected`), mode tag check, `checkInputAgainstLayout`, then `bus.emit`. Emit the `layout.rejected` host event for inbound `layout.rejected`.
    - _Requirements: 1.7, 1.8, 2.1, 2.2, 2.3, 4.10, 4.11, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.12, 11.13, 11.15, 12.1, 19.1_

  - [x] 5.5 Expose the new members on `motion` and in the public entry
    - In `packages/core/src/motion.ts`, forward the four new methods, `activeMode` and the `on` overload with the existing `require()` guard.
    - Update `motion.typecheck.ts` with the new members, both `on` overloads and a `@ts-expect-error` for a wrong handler type.
    - Export only documented symbols from `packages/core/src/index.ts` and `controller.ts`. Do not change the `exports` map.
    - _Requirements: 4.10, 16.1, 16.4_

  - [x] 5.6 Write property test for the send rate cap
    - File: `tests/properties/engine-rate-cap.property.test.ts`
    - **Property 10: Send rate cap**
    - **Validates: Requirements 4.6, 10.1, 10.8**

  - [x] 5.7 Write property test for discrete event preservation and order
    - File: `tests/properties/engine-discrete.property.test.ts`
    - **Property 11: Discrete events are preserved and ordered**
    - **Validates: Requirements 6.6, 10.3, 10.4, 10.8**

  - [x] 5.8 Write property test for continuous coalescing
    - File: `tests/properties/engine-continuous.property.test.ts`
    - **Property 12: Continuous values are coalesced and finals supersede**
    - **Validates: Requirements 4.5, 4.7, 5.6, 10.2, 10.4**

  - [x] 5.9 Write property test for adaptive throttling
    - File: `tests/properties/engine-throttle.property.test.ts`
    - **Property 13: Adaptive throttling after `rate_limited`**
    - **Validates: Requirements 10.5, 10.6**

  - [x] 5.10 Write property test for capture timestamps
    - File: `tests/properties/engine-timestamps.property.test.ts`
    - **Property 14: Timestamps keep capture time**
    - **Validates: Requirements 10.7**

  - [x] 5.11 Write property test for the host Layout and Mode state model
    - File: `tests/properties/host-modes.property.test.ts`
    - **Property 26: Host Layout and Mode state model**
    - **Validates: Requirements 1.7, 1.8, 2.1, 2.2, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.13**

  - [x] 5.12 Write property test for delivery of the current view to joining devices
    - File: `tests/properties/host-join-view.property.test.ts`
    - **Property 27: Current view is delivered to joining devices**
    - **Validates: Requirements 2.3, 11.12**

  - [x] 5.13 Write property test for host input filtering
    - File: `tests/properties/host-input-filter.property.test.ts`
    - **Property 28: Host input filtering**
    - **Validates: Requirements 4.10, 4.11, 11.15, 19.1**

  - [x] 5.14 Write property test for invalid Layout reporting
    - File: `tests/properties/layout-rejection.property.test.ts`
    - **Property 30: Invalid Layout is reported once**
    - **Validates: Requirements 2.6**

  - [x] 5.15 Write unit tests for the client timer and host errors
    - Use Vitest fake timers to check that the client's `setTimeout` follows `nextWakeMs`.
    - Check `MotionError` `code` and `path` for each failure, and that a pre-`start()` `setMode` stores state and sends nothing.
    - _Requirements: 1.8, 10.1, 11.5_

- [x] 6. Checkpoint - Core complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Controller UI package
  - [x] 7.1 Implement the package setup and pure gesture helpers
    - In `packages/controller-ui`, add the `@motionflow/protocol` dependency and a `react` peer dependency. Keep one documented entry point in `exports`.
    - Create the pure helpers `computeJoystickVector`, `quantizeSlider`, `radarPointPosition`, `isInsideRect` and the `ComponentEvent`, `ViewEffect` types.
    - Joystick: x positive right, y positive up, dead zone default 0.1. Radar: angle 0 at the top, clockwise.
    - _Requirements: 4.1, 4.2, 4.3, 4.8, 5.1, 5.2, 5.7, 7.1, 16.2_

  - [x] 7.2 Implement the components and the Layout renderer
    - Create `Button`, `Joystick`, `Slider`, `Keypad`, `Radar` and `LayoutRenderer` with percentage `position: absolute` placement in list order. `motion` components render nothing.
    - Use pointer events with `setPointerCapture` and `touch-action: none`. A Button treats `pointercancel` or a move outside its rect as release.
    - Render every label, key label and effect text as a React text child. Never use `dangerouslySetInnerHTML`.
    - Show the pressed style for Buttons and Keypad keys and restore the released style on release.
    - Export the five components, `LayoutRenderer` and the documented types from `src/index.ts`.
    - _Requirements: 2.5, 3.1, 3.2, 3.4, 3.5, 4.5, 5.6, 6.4, 6.5, 7.1, 7.4, 7.5, 14.5, 16.2, 17.6_

  - [x] 7.3 Write property test for joystick vector invariants
    - File: `tests/properties/joystick.property.test.ts`
    - **Property 5: Joystick vector invariants**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.8**

  - [x] 7.4 Write property test for slider quantization
    - File: `tests/properties/slider.property.test.ts`
    - **Property 7: Slider quantization**
    - **Validates: Requirements 5.1, 5.2, 5.7**

  - [x] 7.5 Write property test for radar point placement
    - File: `tests/properties/radar-placement.property.test.ts`
    - **Property 32: Radar point placement**
    - **Validates: Requirements 7.1**

  - [x] 7.6 Write property test for plain-text rendering
    - File: `tests/properties/plain-text.property.test.tsx`
    - Use `renderToStaticMarkup` and compare tag sequences. Add no DOM library.
    - **Property 34: Text renders as plain text**
    - **Validates: Requirements 14.5, 17.6**

  - [x] 7.7 Write unit tests for helpers and components
    - Test `isInsideRect`, Button press, move-out and cancel, and that a held-still Joystick emits nothing.
    - Smoke import `@motionflow/controller-ui` through its `exports` map.
    - _Requirements: 3.5, 4.7, 16.2_

- [x] 8. Sensors package
  - [x] 8.1 Implement environment detection and the permission flow
    - In `packages/sensors`, create `SensorEnv`, `detectEnvironment`, `getMotionAvailability` and `requestMotionPermission`. Set up `package.json` with one documented entry point and no dependencies.
    - Availability precedence is insecure, unsupported, needs permission, granted. Treat a missing `requestPermission` with present sensor events as granted.
    - `requestMotionPermission` starts both requests synchronously before any `await`, and only for a trusted click or touch event. Otherwise it forwards nothing and returns the matching outcome.
    - Never call a request at load, on reconnect or on Mode change.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 16.3_

  - [x] 8.2 Implement tilt normalization and the motion sampler
    - Add `normalizeTilt`, `SensorConfigError` and `createMotionSampler` to the package and export them from `src/index.ts`.
    - Drop a whole sample when a required field is null, undefined, NaN or infinite. Gate by rate (integer 1 to 30, default 20) and keep the previous rate when an invalid rate is rejected.
    - Stop listeners when the page is hidden and re-add them when visible, keeping the zero reference. `calibrate()` returns `no_sample` before any valid sample.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 16.3_

  - [x] 8.3 Write property test for motion availability and permission gating
    - File: `tests/properties/sensor-permission.property.test.ts`
    - **Property 19: Motion availability and permission gating**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8**

  - [x] 8.4 Write property test for tilt normalization and calibration
    - File: `tests/properties/sensor-tilt.property.test.ts`
    - **Property 15: Tilt normalization and calibration**
    - **Validates: Requirements 9.3, 9.7, 9.11**

  - [x] 8.5 Write property test for sample validity and shape
    - File: `tests/properties/sensor-samples.property.test.ts`
    - **Property 16: Sample validity and shape**
    - **Validates: Requirements 9.1, 9.2, 9.6**

  - [x] 8.6 Write property test for sampler rate configuration
    - File: `tests/properties/sensor-rate.property.test.ts`
    - **Property 17: Sampler rate configuration and gating**
    - **Validates: Requirements 9.4, 9.5**

  - [x] 8.7 Write property test for sampler visibility and calibration lifecycle
    - File: `tests/properties/sensor-lifecycle.property.test.ts`
    - **Property 18: Sampler visibility and calibration lifecycle**
    - **Validates: Requirements 9.8, 9.9, 9.10**

- [x] 9. Controller app
  - [x] 9.1 Implement the pure feedback planner, effect map and settings
    - In `controller/src/feedback/`, create `planFeedback(msg, ctx)` (`planner.ts`), the effect map with `add(effect, now)` and `prune(now)` (`effects.ts`), and `settings.ts`.
    - `settings.ts` reads and writes `motionflow.feedback` in `localStorage`, parses the stored value with Zod, defaults to on for corrupt values, and falls back to memory when storage is unavailable.
    - Planner rules: haptic uses vibration when supported, else a 150 ms flash, and nothing when feedback is off. Audio plays only when feedback is on and audio is unlocked. Visual targets the Component, or the screen when untargeted, and nothing for an unknown or non-visual target. Radar updates only for a Radar in the Layout.
    - _Requirements: 7.8, 13.1, 13.4, 13.5, 14.1, 14.2, 14.6, 14.7, 15.1, 15.5, 15.7_

  - [x] 9.2 Implement the feedback executor
    - Create `controller/src/feedback/executor.ts`: `navigator.vibrate` (call `vibrate(0)` before a new pattern), one `AudioContext` unlocked on the first trusted tap with at most one live oscillator, and effect timers.
    - Skip audio, without queuing, when locked or when feedback is off.
    - _Requirements: 13.1, 13.4, 13.6, 14.6, 15.1, 15.4, 15.5, 15.6, 15.7, 15.8_

  - [x] 9.3 Implement the controller state reducer
    - Create `controller/src/controller-state.ts` with `ControllerState`, `Command` and `reduce(state, msg, ctx)`.
    - A `layout.set` or `mode.set` yields `releaseAll(previous mode)` first, then the new state, then `syncSampling`. It never yields a join command.
    - Radar updates replace points for a Radar in the Layout. A Layout or Mode change clears every Radar. `layout: null` means the Fire button only.
    - _Requirements: 2.4, 2.5, 2.7, 7.4, 7.5, 7.8, 11.7, 11.8, 11.10, 11.11, 19.2_

  - [x] 9.4 Implement the input bridge
    - Create `controller/src/input-bridge.ts` that maps `ComponentEvent` and motion samples to `InputSubmission` per the design table, tracks held components, and stamps each submission with the Active_Mode.
    - A Button with id `button.fire` sends `button.fire` on press and nothing on release. Joystick and Slider `end` send one discrete final submission.
    - `releaseAll(mode)` emits one release or zero-value event for each held component, stamped with the previous Mode, then clears the held set.
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 4.5, 5.6, 6.4, 9.1, 9.2, 11.9, 11.14_

  - [x] 9.5 Wire views and the client into the Controller_App
    - Add `@motionflow/controller-ui` and `@motionflow/sensors` to `controller/package.json`. Import only their public exports.
    - Update `ControllerView` and `useControllerClient` to render the Fire button when `layout` is `null` and `LayoutRenderer` otherwise, run the reducer on incoming messages, execute its commands, and start or stop the sampler (stop within 100 ms for a Mode without a Motion_Source).
    - Add `EnableMotionButton` with the denied, HTTPS-required and unsupported messages, `EnableAudioPrompt`, `FeedbackToggle` and `CalibrateButton` (only while a tilt source is active). Call only `getMotionAvailability` on reload.
    - Leave the pairing flow (URL fragment read and removal) unchanged. Parse every stored or URL value with Zod.
    - _Requirements: 2.5, 2.7, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.8, 9.7, 11.7, 11.10, 11.11, 15.4, 15.5, 15.6, 16.7, 17.7, 19.2_

  - [x] 9.6 Write property test for the input bridge
    - File: `tests/properties/input-bridge.property.test.ts`
    - **Property 8: Input bridge naming, payloads and mode tags**
    - **Validates: Requirements 3.1, 3.2, 3.3, 4.5, 5.6, 6.4, 11.14**

  - [x] 9.7 Write property test for release completeness
    - File: `tests/properties/input-bridge-release.property.test.ts`
    - **Property 9: Release completeness on cancel and Mode change**
    - **Validates: Requirements 3.5, 11.9**

  - [x] 9.8 Write property test for reducer transitions
    - File: `tests/properties/controller-state.property.test.ts`
    - **Property 29: Controller reducer transitions**
    - **Validates: Requirements 2.4, 2.5, 2.7, 11.7, 11.8, 11.10, 11.11, 12.8, 12.9, 19.2**

  - [x] 9.9 Write property test for the feedback planner
    - File: `tests/properties/feedback-planner.property.test.ts`
    - **Property 31: Feedback planner**
    - **Validates: Requirements 7.8, 13.1, 13.4, 13.5, 14.1, 14.2, 14.7, 15.1, 15.5, 15.7**

  - [x] 9.10 Write property test for radar updates
    - File: `tests/properties/radar-updates.property.test.ts`
    - **Property 33: Radar updates replace points**
    - **Validates: Requirements 7.4, 7.5**

  - [x] 9.11 Write unit tests for the executor, effects and views
    - Executor with a fake `navigator.vibrate` and `AudioContext`: a new pattern cancels the old one, one tone at a time, first tap unlocks audio, locked audio is skipped.
    - Effect expiry with a fake clock. Markup tests (`renderToStaticMarkup`) for the enable-motion, denial, HTTPS, unsupported and Calibrate views, and for the Fire-only default view.
    - Update `controller/src/controller.test.tsx` only for changed props.
    - _Requirements: 2.7, 8.4, 8.5, 8.6, 13.6, 14.6, 15.4, 15.8_

- [x] 10. Checkpoint - Packages and controller app complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Demo app
  - [x] 11.1 Implement the five Modes and the demo logic
    - Create `demo/src/modes.ts` with five Layouts and register them with `registerMode`: `joystick`, `motion` (tilt and gyroscope), `slider`, `keypad-radar` and `fire` (Button `button.fire`).
    - Extend `demo-logic.ts`: call `setMode("fire")` on `device.connected`; mode selection calls `setMode` once and, on an error, keeps the previous indicator and reports an error; subscribe to each input name with `motion.on` and keep the latest value per name; on `button.fire` send one haptic and one visual `feedback` to the sender's `deviceId`; send Radar updates at most 10 per second while `keypad-radar` is active and stop within 100 ms of `mode.changed` away from it.
    - Import only public package exports. Keep the demo free of the forbidden terms.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 18.11, 18.12_

  - [x] 11.2 Wire the demo page
    - Update `demo/src/main.ts` and `index.html` with the Active_Mode indicator, mode selector, error indication and per-name value display.
    - _Requirements: 18.3, 18.4, 18.5, 18.6, 18.7_

  - [x] 11.3 Write property test for demo value display
    - File: `tests/properties/demo-values.property.test.ts`
    - **Property 36: Demo shows the latest value per input name**
    - **Validates: Requirements 18.5**

  - [x] 11.4 Write unit tests for the demo
    - Use fake timers. Check five registered Modes, `setMode("fire")` on connect, one `setMode` per selection, indicator kept on failure, haptic and visual feedback addressed to the sender, and the Radar rate cap and stop.
    - _Requirements: 18.1, 18.2, 18.6, 18.7, 18.8, 18.9, 18.10_

- [x] 12. Boundary lint and documentation
  - [x] 12.1 Extend the boundary lint
    - In `scripts/check-boundaries.mjs` (plain `.mjs` with JSDoc types, checked by `tsc --checkJs`), add a check that no file under `packages/*` imports from `apps/*`, and a check that each `packages/*` `exports` map contains only documented entry points. Keep the existing import and term checks. Report file path and specifier or term, and exit non-zero.
    - _Requirements: 16.4, 16.5, 16.6, 16.9_

  - [x] 12.2 Update protocol and smoke-test docs
    - Update `docs/protocol.md` with the four new kinds, the `mode` tag, and the Layout and feedback limits.
    - Add an iPhone Safari section to `docs/smoke-test.md`: HTTPS pairing with `pnpm certs`, the one-tap motion prompt, deny then re-enable, tilt and gyroscope values, the haptic flash fallback, the audio unlock prompt and a Mode switch while a Button is held.
    - Keep game and theme terms out of the framework sections.
    - _Requirements: 8.1, 8.4, 13.4, 15.4, 11.9_

  - [x] 12.3 Write unit tests for the boundary lint
    - Run the lint against temporary directories: an app importing a package `src`, a deep path outside `exports`, a forbidden term in `packages/core`, a package importing `apps/*`, and an `exports` entry that is not a documented entry point.
    - _Requirements: 16.4, 16.5, 16.6, 16.9_

- [x] 13. Integration
  - [x] 13.1 Write the FakeNetwork integration scenario
    - File: `tests/integration/modes.integration.test.ts`
    - Host, relay core and two controllers: `registerMode` three times, `setMode`, a Joystick input, a Mode switch with a held Button, and radar feedback.
    - _Requirements: 2.1, 2.8, 11.4, 11.9, 12.2, 12.3_

  - [x] 13.2 Write the real `ws` integration scenario
    - File: `tests/integration/ws-layout.integration.test.ts`
    - Use `startRelay` and `TestClient` to check that a Layout and a feedback message travel over a real socket, and that a Phase 1 Fire press still reaches the host.
    - _Requirements: 2.8, 12.2, 19.1, 19.5_

- [x] 14. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise. Also run `pnpm typecheck` and `pnpm lint` and confirm they report no errors.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability.
- Checkpoints ensure incremental validation.
- Property tests validate the universal correctness properties from the design. Each property has its own sub-task, except that Properties 2 and 3 share one file.
- Unit tests validate specific examples and edge cases.
- Latency budgets (50, 100, 200 and 500 ms) and real sensor, haptic and audio behavior are covered by the manual iPhone check in `docs/smoke-test.md`, not by automated tests.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "8.1", "12.1"] },
    { "id": 1, "tasks": ["1.3", "1.5", "8.2", "8.3", "12.3"] },
    { "id": 2, "tasks": ["1.4", "1.6", "8.4", "8.5", "8.6", "8.7"] },
    { "id": 3, "tasks": ["1.7", "1.8", "1.10", "1.11", "1.12", "1.13", "3.1", "5.1", "5.3", "7.1", "9.1"] },
    { "id": 4, "tasks": ["1.9", "3.2", "5.2", "5.4", "5.6", "5.7", "5.8", "5.9", "5.10", "7.2", "7.3", "7.4", "7.5", "9.2", "9.3", "9.4", "9.9"] },
    { "id": 5, "tasks": ["3.3", "3.4", "3.5", "3.6", "3.7", "5.5", "5.11", "5.12", "5.13", "5.14", "5.15", "7.6", "7.7", "9.5", "9.6", "9.7", "9.8", "9.10", "9.11"] },
    { "id": 6, "tasks": ["11.1", "12.2"] },
    { "id": 7, "tasks": ["11.2", "11.3", "11.4", "13.1", "13.2"] }
  ]
}
```
