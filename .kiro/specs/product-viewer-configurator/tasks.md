# Implementation Plan: Product Viewer Configurator

## Overview

This plan builds `apps/midnight-wrap` in TypeScript. The order is: scaffold the app, the pure core (catalog, state, config, camera and rotation math, layouts, router, wire planning, echo, tips, fallback), a checkpoint, the store and phone link, the three.js scene, the React interface and wiring, integration tests, and a final checkpoint. Each step builds on the previous one and ends with wiring, so no code is left unused.

Notes for the implementer:

- `corepack pnpm` fails in this repository with a version mismatch. Use `npx -y pnpm@9.15.0 <script>` for every command, for example `npx -y pnpm@9.15.0 test`, `npx -y pnpm@9.15.0 typecheck` and `npx -y pnpm@9.15.0 lint` from the repository root.
- Run tests once, not in watch mode: `npx -y pnpm@9.15.0 exec vitest run <path>`.
- Run `pnpm install` only once, in task 1.1. Later tasks add no dependencies.
- Do not change `packages/*`, `services/relay`, `controller`, `demo` or `apps/haunted-survival`. The only change outside `apps/midnight-wrap`, `tests/` and `.kiro/specs` is `pnpm-lock.yaml`.
- The app imports MotionFlow symbols only from `@motionflow/core` and `@motionflow/core/qr`. It declares only the dependencies listed in task 1.1 and uses no `@react-three/drei`. Tests under `tests/` may import `@motionflow/protocol`.
- Everything in `apps/midnight-wrap/src/core/` uses no DOM, no three.js and no timers. Time enters only through `now` arguments and `dt` arguments.
- Tests advance time only through injected values, the injected clock (`tests/support/fake-clock.ts`) or Vitest fake timers. Never use real-time waits.
- Every property test lives in `tests/properties/product-*.property.test.ts`, runs at least 100 iterations (the global `numRuns` from `vitest.setup.ts`), and carries the comment `// Feature: product-viewer-configurator, Property N: <title>` and a `**Validates: Requirements ...**` line, using the property title from the design.

## Tasks

- [x] 1. Scaffold `apps/midnight-wrap`
  - [x] 1.1 Create the app package and run `pnpm install` once
    - Create `apps/midnight-wrap/package.json`: name `@motionflow/app-midnight-wrap`, version `0.0.0`, `private: true`, `type: "module"`, `"exports": {}`, scripts `dev` (`vite`), `build` (`vite build`) and `typecheck` (`tsc --noEmit -p tsconfig.json`)
    - Dependencies: `@motionflow/core` (`workspace:*`), `@react-three/fiber` 8.17.10, `react` 18.3.1, `react-dom` 18.3.1, `three` 0.170.0, `zod` 3.23.8. Dev dependencies: `@types/three` 0.170.0, `vite` 5.4.11. Add nothing else
    - Create `apps/midnight-wrap/tsconfig.json` extending `../../tsconfig.base.json` with `noEmit: true`, `jsx: "react-jsx"`, `lib: ["ES2022", "DOM"]` and `include: ["src"]`
    - Create `apps/midnight-wrap/vite.config.ts` with the same TLS handling as `apps/haunted-survival/vite.config.ts` (`TLS_KEY_FILE` and `TLS_CERT_FILE` defaulting to `../../.certs/server-key.pem` and `../../.certs/server.pem`, `DEV_TLS !== "0"`, https only when both files exist), `esbuild: { jsx: "automatic" }`, `server.host: true`, `strictPort: true` and `port: Number(process.env.DEMO_PORT || 5174)`
    - Create `apps/midnight-wrap/index.html` (title "Product Viewer", a `#root` element and a module script for `/src/main.tsx`), a placeholder `src/main.tsx` that renders an empty `#root`, and `src/env.d.ts` with `/// <reference types="vite/client" />`
    - Run `npx -y pnpm@9.15.0 install` once from the repository root and keep the resulting `pnpm-lock.yaml` change
    - Run `npx -y pnpm@9.15.0 typecheck` and `npx -y pnpm@9.15.0 lint` to confirm the new workspace is picked up and passes
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.10_

- [x] 2. Catalog, product state and saved configuration (`src/core/`)
  - [x] 2.1 Create `core/catalog.ts`
    - Export `PART_IDS`, `COLORS`, `COLOR_HEX`, `MATERIALS`, `MATERIAL_PROPS`, `PartMetadata`, `PartStyle`, `PARTS`, `isValidStyle` and `clampRoughness` as in the design
    - Fill the catalog table: names of at most 24 characters, descriptions of at most 120, allowed materials (outsole `rubber` only, laces `mesh` and `rubber` only), roughness ranges on the 0.05 grid, normalized explode directions and default styles
    - `isValidStyle` checks the material is allowed, the roughness is a multiple of 0.05 and lies in the Part's range, and the color is a known swatch
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

  - [x] 2.2 Create `core/state.ts` with the `reduce` function
    - Export `ViewerMode`, `LightingPreset`, `ProductState`, `Action`, `Rejection`, `Reduced`, `defaultState` and `reduce`
    - Implement `select`, `cyclePart` (wrap both ways, first or last Part when nothing is selected), `setStyle` (rejections `no_part` and `preset_not_allowed`, roughness re-clamped after an accepted material change), `setLighting` (intensity 0 to 2 step 0.1, angle 0 to 345 step 15, non-finite leaves the field unchanged), `setExplode` (0 to 1 step 0.05), `resetPart`, `resetAll` (keeps the Viewer_Mode), `setMode` and `load`
    - Quantize with `Math.round(v * n) / n` and `Math.round(v / 15) * 15` so printed JSON parses to an equal value
    - _Requirements: 5.8, 6.2, 6.6, 6.7, 6.8, 6.9, 10.4, 10.5, 10.6, 10.7, 10.8, 11.10, 11.11, 14.10_

  - [x] 2.3 Create `core/config.ts` and `core/persist.ts`
    - Export `SavedConfig`, `CONFIG_KEY` (`product-viewer.config`), `defaultConfig`, `parseConfig` (never throws) and `printConfig`
    - `parseConfig` validates the top level with a non-strict Zod object, validates each Part separately with `isValidStyle` and falls back per field and per Part, and quantizes `intensity`, `angle` and `motionSensitivity`
    - `printConfig` writes only the schema fields, so no URL, token, device id or credential can appear
    - `persist.ts`: a debounced writer (300 ms, injected clock and timer functions) that writes once with the latest values, wraps `setItem` in `try` and keeps running when storage is missing or throws
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.11, 9.4_

  - [x] 2.4 Write unit tests for the catalog, state and config
    - `core/catalog.test.ts`: seven Parts, name and description limits, outsole and laces restrictions, defaults allowed and in range, unit and pairwise distinct explode directions
    - `core/state.test.ts`: reset-all keeps the Viewer_Mode, last write wins, rejection reasons, non-finite inputs
    - `core/config.test.ts`: printed text has no secret field, debounce coalescing with an injected clock, `setItem` throwing, missing storage
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 6.9, 7.1, 7.7, 7.11_

  - [x] 2.5 Write property test for the config round trip
    - Create `tests/properties/product-config-roundtrip.property.test.ts`
    - **Property 1: Config round trip**
    - **Validates: Requirements 7.8, 7.9**

  - [x] 2.6 Write property test for config parsing
    - Create `tests/properties/product-config-parse.property.test.ts`
    - **Property 2: Config parse always yields a valid configuration**
    - **Validates: Requirements 7.3, 7.4, 7.5, 7.6, 7.10, 9.4**

  - [x] 2.7 Write property test for part isolation, rejection and reset
    - Create `tests/properties/product-state-parts.property.test.ts`
    - **Property 4: Part isolation, rejection and reset**
    - **Validates: Requirements 3.7, 6.7, 6.8, 10.7, 11.10**

  - [x] 2.8 Write property test for part cycling
    - Create `tests/properties/product-cycle.property.test.ts`
    - **Property 8: Part cycling**
    - **Validates: Requirements 11.11**

- [x] 3. Camera, rotation, explode, rig and countdown math (`src/core/`)
  - [x] 3.1 Create `core/camera.ts`
    - Export `CameraPose`, `DEFAULT_POSE`, the limit constants, `clampPose`, `zoomToDistance`, `distanceToZoom`, `stepOrbit`, `focusPose` and `tweenPose`
    - `stepOrbit` limits each axis to -1..1 (non-finite counts as 0), changes azimuth and polar by at most 90 degrees per second, then calls `clampPose`
    - `distanceToZoom` returns a whole number from 0 to 100 for any real input
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 9.5, 9.6, 9.11_

  - [x] 3.2 Create `core/rotation.ts`
    - Export `Rotation`, the constants, `applyGyro`, `applyTouchStick`, `center`, `resetRotation` and `productAngles`
    - Use the sign convention from the design (negative `y` rate above the 0.6 dead zone turns the product clockwise), cap the gap at 0.15 s, treat non-finite axes as 0, clamp pitch to -45..45 and wrap yaw into [0, 360)
    - _Requirements: 9.2, 9.3, 9.9, 9.10, 13.4, 14.7_

  - [x] 3.3 Create `core/explode.ts`
    - Export `explodedOffset` (factor clamped to 0..1 times the unit direction) and `easeToward` (exponential, time constant 0.08 s, snap below 0.001)
    - _Requirements: 11.9, 11.13_

  - [x] 3.4 Create `core/rig.ts`
    - Export `RigSpec` and `rigSpec`: base intensities key 2.2, fill 0.6, rim 1.2 times the Light_Intensity, key azimuth equal to the angle, colors by preset only
    - _Requirements: 2.5, 2.6, 2.7_

  - [x] 3.5 Create `core/countdown.ts`
    - Export `secondsLeft(expiresAt, now)`: `ceil((expiresAt - now) / 1000)`, never below 0
    - _Requirements: 1.2_

  - [x] 3.6 Write property test for zoom mapping
    - Create `tests/properties/product-zoom.property.test.ts`
    - **Property 5: Zoom mapping**
    - **Validates: Requirements 4.4, 4.5, 9.6**

  - [x] 3.7 Write property test for camera and held-stick invariants
    - Create `tests/properties/product-camera.property.test.ts`
    - **Property 6: Camera and held-stick invariants**
    - **Validates: Requirements 4.2, 4.3, 8.7, 9.5, 9.11, 15.2**

  - [x] 3.8 Write unit tests for rotation
    - `core/rotation.test.ts`: sign table (clockwise sample, top-up sample), dead zone at exactly 0.6, gap cap, `center` before any sample
    - _Requirements: 9.2, 9.9, 9.10, 14.7_

  - [x] 3.9 Write property test for the explode animation and round trip
    - Create `tests/properties/product-explode.property.test.ts`
    - **Property 11: Explode animation and round trip**
    - **Validates: Requirements 11.9, 11.13**

  - [x] 3.10 Write property test for the lighting rig
    - Create `tests/properties/product-rig.property.test.ts`
    - **Property 18: Lighting rig**
    - **Validates: Requirements 2.5, 2.6, 2.7**

  - [x] 3.11 Write property test for the pairing countdown
    - Create `tests/properties/product-countdown.property.test.ts`
    - **Property 19: Pairing countdown**
    - **Validates: Requirements 1.2**

- [x] 4. Layouts, input router and wire planning (`src/core/`)
  - [x] 4.1 Create `core/layouts.ts`
    - Export `WIRE_MODES` (12 names), `buildExplore(touch)`, `buildCustomize()`, `buildInspect(meta | null)`, `allWireLayouts()`, `layoutProblems`, `inputNamesOfLayout` and `registerAll`
    - Use the Component ids, input names and rectangles from the design, with the full-width Mode_Switcher (`mode.pick`, 0.96 by 0.10) in every Layout
    - `layoutProblems` checks at most 16 Components, rectangles inside 0..1, no overlapping area, label limits and Mode_Switcher size; `registerAll` registers only valid Layouts, catches SDK errors and returns `{ rejected }`
    - Import `Layout` types from `@motionflow/core` only
    - _Requirements: 8.1, 8.2, 8.3, 9.1, 10.1, 11.1, 11.2, 11.3, 11.4, 11.5, 11.7, 11.12, 13.3_

  - [x] 4.2 Create `core/router.ts` and `core/coalesce.ts`
    - `routeInput(ctx, input)` applies the rules in order (device check, input-name check, Zod payload parse with `.catch(0)` axes, slider clamp and step rounding, joystick clamp, keypad key check) and maps each Component to a `Routed` result without throwing
    - Ignore gyroscope input when the wire mode is not `explore` or `explore.touch`
    - `coalesceFrame` keeps the last entry of each continuous name and every discrete entry in arrival order
    - _Requirements: 1.5, 5.8, 8.5, 8.10, 9.6, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.10, 11.10, 13.7, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.8_

  - [x] 4.3 Create `core/wire.ts`
    - `planWire(state, rejected)` returns the wire mode from the design table and falls back to the base mode when the planned mode is rejected
    - _Requirements: 8.4, 8.5, 8.6, 8.8, 11.1, 11.7, 11.8, 13.3, 15.3_

  - [x] 4.4 Write property test for layouts
    - Create `tests/properties/product-layouts.property.test.ts` with generated `PartMetadata`, and a loop over `allWireLayouts()`
    - **Property 9: Layouts are valid and match the metadata**
    - **Validates: Requirements 8.2, 8.3, 9.1, 10.1, 11.1, 11.2, 11.3, 11.4, 11.5, 11.7, 11.12**

  - [x] 4.5 Write property test for input sanitizing
    - Create `tests/properties/product-router.property.test.ts`
    - **Property 10: Input sanitizing and filtering**
    - **Validates: Requirements 1.5, 8.10, 10.10, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6**

  - [x] 4.6 Write property test for frame coalescing
    - Create `tests/properties/product-coalesce.property.test.ts`
    - **Property 16: Frame coalescing**
    - **Validates: Requirements 14.8**

  - [x] 4.7 Write property test for wire planning
    - Create `tests/properties/product-wire.property.test.ts`
    - **Property 14: Wire planning**
    - **Validates: Requirements 8.5, 8.6, 11.1, 11.8, 15.3**

  - [x] 4.8 Write property test for state validity under any action sequence
    - Create `tests/properties/product-state-valid.property.test.ts`, routing raw inputs through `routeInput` and `reduce`
    - **Property 3: State validity under any action sequence**
    - **Validates: Requirements 6.6, 10.4, 10.6, 10.8, 14.10**

  - [x] 4.9 Write property test for product rotation
    - Create `tests/properties/product-rotation.property.test.ts`
    - **Property 7: Product rotation**
    - **Validates: Requirements 9.2, 9.3, 9.9, 9.10, 13.4, 13.7, 14.7**

  - [x] 4.10 Write unit tests for layouts
    - `core/layouts.test.ts`: exact Component and key counts per Layout, Mode_Switcher key labels, 12 wire names, `registerAll` rejecting a bad Layout without throwing
    - _Requirements: 8.1, 8.2, 8.3, 10.1, 11.2_

- [x] 5. Echo, tips and fallback (`src/core/`)
  - [x] 5.1 Create `core/echo.ts` and `core/throttle.ts`
    - Export `EchoKind`, `EchoOut`, `echoForAction`, `echoForPartSelect`, `echoNoMotion` and `echoText` with the content rules from the design (color `pulse` of 400 ms plus a `text`, rejection texts, Part selection text with the first 56 characters of the description and a 30 ms haptic in Inspect, display name only elsewhere)
    - `Throttle`: `offer`, `due` and `nextDueAt`, 250 ms per kind and 100 ms for `haptic`, replacing the pending item with the latest one
    - Keep every `text` at 1 to 64 characters and every `durationMs` an integer from 50 to 5000
    - _Requirements: 9.10, 10.5, 10.7, 11.6, 11.8, 12.1, 12.2, 12.3, 12.4, 12.5, 14.9_

  - [x] 5.2 Create `core/tips.ts`
    - Export `TipState`, `PHONE_TIPS`, `SWITCHER_TIP`, `DESKTOP_TIPS`, `onConnect` and `onModeEntered`
    - Phone tips are at most 64 characters, desktop tips at most 90 and cover scanning the QR code, dragging to orbit, clicking a part, and the three phone modes
    - _Requirements: 16.1, 16.2, 16.5, 16.6, 16.7, 16.8, 16.9_

  - [x] 5.3 Create `core/fallback.ts`
    - Export `FallbackState`, `FALLBACK_AFTER_MS`, `FallbackEvent`, `stepFallback` and `motionLabel`
    - _Requirements: 13.2, 13.3, 13.5, 13.6, 13.8_

  - [x] 5.4 Write property test for the echo throttle
    - Create `tests/properties/product-throttle.property.test.ts`
    - **Property 12: Echo throttle**
    - **Validates: Requirements 12.1, 12.2, 12.4, 14.9**

  - [x] 5.5 Write property test for echo content
    - Create `tests/properties/product-echo.property.test.ts`, checking each message with `FeedbackPayloadSchema` once a `deviceId` is added
    - **Property 13: Echo content**
    - **Validates: Requirements 11.6, 12.3, 12.5**

  - [x] 5.6 Write property test for the touch fallback
    - Create `tests/properties/product-fallback.property.test.ts` with a reference model that re-implements the rule
    - **Property 15: Touch fallback**
    - **Validates: Requirements 13.3, 13.5, 13.6**

  - [x] 5.7 Write property test for phone tips
    - Create `tests/properties/product-tips.property.test.ts`
    - **Property 17: Phone tips**
    - **Validates: Requirements 16.5, 16.6, 16.8**

- [x] 6. Checkpoint - Pure core
  - Run `npx -y pnpm@9.15.0 typecheck` and `npx -y pnpm@9.15.0 exec vitest run` for the files written so far. Ensure all tests pass, ask the user if questions arise.

- [x] 7. Store and phone link
  - [x] 7.1 Create `src/store.ts`
    - External store with `getState`, `subscribe` and `dispatch`, read in React through `useSyncExternalStore`
    - Hold `ProductState` and `UiState` (connection, QR, countdown, error, zoom, motion, rotation, notice, tips visibility, drawer, wire mode, sensitivity)
    - `dispatch` runs `reduce`, schedules the debounced config write, asks `echoForAction` for Echoes (through the `Throttle`) when a phone is connected, and asks `planWire` whether the phone Layout must change; turn `rejected` values into Echoes
    - Handle `viewReset` (`setExplode(0)` plus camera reset plus rotation reset) and `resetAll` (plus default camera and rotation), clear held sticks on mode change and disconnect, and show notices for the stated durations
    - Load the saved configuration through `parseConfig` before the first render
    - _Requirements: 4.6, 4.8, 6.2, 6.3, 6.8, 6.9, 6.10, 7.1, 7.2, 8.7, 8.9, 12.1, 12.2, 12.9, 15.2, 15.3, 15.4, 16.3, 16.4_

  - [x] 7.2 Create `src/link/phone-link.ts`
    - Implement `LinkState`, `LinkDeps`, `LinkHooks` and `createPhoneLink` with `start`, `retry`, `stop`, `refreshWire`, `sendEchoes` and `notifyMode`
    - Startup: `registerAll`, subscribe once to every input name of every wire Layout (handlers only push to a frame queue capped at 256, oldest dropped), `setMode` for the initial `explore` mode, then `start()` exactly once
    - Pairing: QR from the injected `qrSvg`, 1 s countdown, refresh at 0 when no phone is connected, keep no URL or token in `LinkState`, logs or storage
    - Single phone, disconnect handling (clear held sticks, state `waiting`, new QR within 2 s), 500 ms poll of `motion.state` for `reconnecting`, re-send of the wire mode and the selection Echo on join and reconnect
    - `setMode` only through `planWire`; on a throw keep the previous wire mode and Viewer_Mode and show "Phone mode could not change" for 3000 ms; never call `setLayout`
    - `sendEchoes` wraps each `host.feedback` call in its own `try`; the 500 ms ticker drives `stepFallback` and the throttle timer; send phone tips through the throttle
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 8.1, 8.4, 8.5, 8.6, 8.7, 8.8, 12.6, 12.7, 12.8, 13.3, 13.5, 13.6, 14.9, 15.1, 15.3, 15.5, 16.5, 16.6, 16.8_

  - [x] 7.3 Write unit tests in `link/phone-link.test.ts`
    - Use a fake host, `FakeClock` and `vi.useFakeTimers()`
    - `start()` called once; QR after resolve; countdown and refresh; connect, disconnect and new QR; second device ignored; a throwing `setMode` keeps the previous mode and shows the notice; a throwing `feedback` does not stop the next message; join sends the wire mode and the selection Echo; a Viewer_Mode switch calls `setMode` and never creates a new host or calls `start()` again; all 12 wire names registered; `setLayout` never called; error then "Try again"; no secrets in `console` output, `LinkState` or storage; malformed, out-of-range and foreign-device inputs leave the state valid
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 1.8, 8.1, 8.5, 8.8, 12.7, 12.8, 14.6, 15.1, 19.4, 19.5_

- [x] 8. Three.js scene (`src/scene/`)
  - [x] 8.1 Create `scene/geometry.ts`, `scene/materials.ts` and `scene/dispose.ts`
    - `geometry.ts`: one `BufferGeometry` per Part built from code (extruded silhouette for the upper, sub-shapes for the toe cap and heel counter, curved extrusion for the tongue, `TubeGeometry` laces with `TorusGeometry` eyelets, extruded foot-plan outlines for the midsole and outsole), toe toward +x, created once and cached with a per-Part bounding-box center
    - `materials.ts`: one `MeshPhysicalMaterial` per Part and a function that updates `color`, `roughness` and `metalness` on that material only
    - `dispose.ts`: walk a group and dispose geometries, materials and textures
    - _Requirements: 2.11, 3.1, 3.2, 3.7, 3.8_

  - [x] 8.2 Create `scene/SneakerModel.tsx`
    - One `Group` per Part carrying the explode offset, each with a `Mesh` that has `userData.partId`
    - Pointer handlers: click selects only when `event.delta <= 4`, hover shows the cool emissive tint and the name label, selection shows the amber emissive plus a back-face outline mesh
    - Apply style changes from the store to the matching material only
    - _Requirements: 3.7, 3.8, 5.1, 5.3, 5.4, 5.8_

  - [x] 8.3 Create `scene/Backdrop.tsx` and `scene/CameraRig.tsx`
    - `Backdrop.tsx`: the pedestal cylinder with a receiving top and the gradient backdrop sphere with a code-drawn `CanvasTexture`
    - `CameraRig.tsx`: `OrbitControls` from `three/examples/jsm/controls/OrbitControls.js` (damping 0.12, polar 10 to 100 degrees, distance 2 to 8), created in an effect and disposed on cleanup
    - Per-frame order: drain the input queue, `coalesceFrame`, route and dispatch, `stepOrbit`, camera requests as `tweenPose` over 600 ms (immediate under reduced motion), zoom, write `distanceToZoom` to the store, rotation accumulators, eased explode offsets, idle rotation (12 degrees per second after 8 s, off under reduced motion); cap `dt` at 0.1 s
    - Focus uses the cached Part center, and shows "Select a part first" for 2000 ms when nothing is selected
    - _Requirements: 2.1, 2.4, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 8.7, 9.2, 9.3, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 11.9, 13.4, 13.7, 14.8_

  - [x] 8.4 Create `scene/Scene.tsx`
    - `Canvas` with `shadows`, `dpr={[1, 2]}`, `ACESFilmicToneMapping`, `SRGBColorSpace` and `PCFSoftShadowMap`
    - Environment from `PMREMGenerator` and `RoomEnvironment`, disposed on unmount; key, fill and rim lights updated each frame from `rigSpec`
    - Click on the pedestal, backdrop or empty canvas clears the selection under the 4 px rule; resize updates the canvas and camera aspect
    - A `try` around the first render and a `webglcontextcreationfailed` listener switch the UI to the "WebGL is required" message; dispose everything on unmount and on `pagehide`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 5.2_

- [x] 9. Desktop interface and wiring
  - [x] 9.1 Create the panels in `src/ui/`
    - `TopBar.tsx` (Viewer_Mode segmented control, Connection_State chip, "Phone" button, "Show tips", "Reset all"), `PartsPanel.tsx` (Part list, Part_Metadata), `StylePanel.tsx` (color, material, roughness, "Reset part", disabled with "Select a part to edit it", only allowed presets enabled, roughness limited to the Part's range, explode, motion sensitivity 0.25 to 2.0), `LightingPanel.tsx`, `PairingPanel.tsx` (QR, countdown, "Phone connected", "Phone disconnected", error with "Try again", motion notice and motion label), `TipsCard.tsx` ("Got it" persists dismissal), `Notice.tsx`, `Drawer.tsx`
    - Native controls with accessible names, an `aria-live="polite"` status text for the selected Part, Viewer_Mode and Connection_State, Escape clears the selection
    - _Requirements: 1.2, 1.4, 1.6, 1.7, 1.9, 4.5, 4.8, 5.3, 5.5, 5.6, 5.7, 6.1, 6.3, 6.4, 6.5, 6.7, 6.8, 6.10, 8.6, 8.9, 9.4, 13.1, 13.2, 13.8, 15.1, 16.1, 16.2, 16.3, 16.4, 16.7, 16.9, 17.1, 17.2_

  - [x] 9.2 Create `src/App.tsx`, `src/styles.css` and the final `src/main.tsx`
    - `App.tsx`: lay out the panels (left and right 320 px columns, center of the Scene clear at 1024 px and above, a single scrollable drawer below 1024 px), mount the Scene and keep the Pairing_Panel usable when the Scene fails
    - `styles.css`: tokens, focus rings (2 px outline), 4.5 to 1 text contrast, no transitions under `prefers-reduced-motion: reduce`
    - `main.tsx`: read and apply the saved configuration before the first render, create the store and the phone link with the real `createMotion`, `qrSvg`, `Date.now` and timer functions, start the link once, and render `App`
    - Do not use `@react-three/drei` or any import from another workspace
    - _Requirements: 1.1, 2.10, 4.9, 7.2, 15.4, 17.3, 17.4, 17.5, 17.6, 18.1, 18.2, 18.6_

  - [x] 9.3 Write UI tests with `renderToStaticMarkup`
    - Disabled style controls with "Select a part to edit it", only allowed presets enabled for the selected Part, accessible names, the motion notice text, the tips card limits and "Got it" persistence, the "WebGL is required" message
    - _Requirements: 2.10, 6.4, 6.5, 13.1, 16.1, 16.3, 17.2_

- [x] 10. Checkpoint - Link, scene and interface
  - Run `npx -y pnpm@9.15.0 typecheck` and `npx -y pnpm@9.15.0 exec vitest run`. Ensure all tests pass, ask the user if questions arise.

- [x] 11. Integration and boundary checks
  - [x] 11.1 Write `tests/integration/product-layouts.test.ts`
    - Every Layout from `allWireLayouts()` passes `parseLayout` from `packages/protocol`, and every input name from `inputNamesOf` equals the app's `inputNamesOfLayout`
    - _Requirements: 8.2, 11.12, 19.3_

  - [x] 11.2 Write `tests/integration/product-modes.test.ts`
    - Connect the real host SDK to the controller client through `FakeNetwork`, register the 12 modes, call `setMode` several times, and check that inputs after each switch carry the mode name, that an input tagged with an old mode is dropped, and that a `mode.pick` keypad press reaches the handler without a new session
    - _Requirements: 8.5, 8.7, 19.5_

  - [x] 11.3 Verify boundaries and fix violations
    - Confirm `apps/midnight-wrap/src` imports only `@motionflow/core`, `@motionflow/core/qr` and its declared packages, that `package.json` has an empty `exports` map and no new dependency, and that no file under `packages/*`, `services/relay`, `controller`, `demo` or `apps/haunted-survival` changed
    - Run `npx -y pnpm@9.15.0 lint`, `npx -y pnpm@9.15.0 typecheck` and `npx -y pnpm@9.15.0 test`, and fix any boundary, type or test failure in the app
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9_

- [x] 12. Final checkpoint - Full suite
  - Run `npx -y pnpm@9.15.0 lint`, `npx -y pnpm@9.15.0 typecheck` and `npx -y pnpm@9.15.0 test` from the repository root. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP; do not implement them unless asked.
- Use `npx -y pnpm@9.15.0` for every command, because `corepack pnpm` fails with a version mismatch in this repository.
- Each task references specific requirements for traceability.
- Property tests validate the 19 correctness properties; unit tests cover the example cases and the stateful link and interface code. The scene and CSS have no automated visual test.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1", "3.1", "3.2", "3.5"] },
    { "id": 2, "tasks": ["2.2", "3.3", "3.6", "3.7", "3.8", "3.11"] },
    { "id": 3, "tasks": ["2.3", "2.7", "2.8", "3.4", "3.9", "4.1", "5.2", "5.3"] },
    { "id": 4, "tasks": ["2.4", "2.5", "2.6", "3.10", "4.2", "4.3", "4.4", "4.10", "5.1", "5.6", "5.7"] },
    { "id": 5, "tasks": ["4.5", "4.6", "4.7", "4.8", "4.9", "5.4", "5.5"] },
    { "id": 6, "tasks": ["7.1"] },
    { "id": 7, "tasks": ["7.2", "8.1", "9.1"] },
    { "id": 8, "tasks": ["7.3", "8.2", "8.3", "9.3"] },
    { "id": 9, "tasks": ["8.4"] },
    { "id": 10, "tasks": ["9.2"] },
    { "id": 11, "tasks": ["11.1", "11.2"] },
    { "id": 12, "tasks": ["11.3"] }
  ]
}
```
