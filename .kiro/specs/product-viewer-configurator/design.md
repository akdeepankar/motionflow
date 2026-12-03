# Design Document

## Overview

This design adds `apps/midnight-wrap` (`@motionflow/app-midnight-wrap`): a desktop page that shows a customizable 3D sneaker on a studio pedestal and uses a paired phone as an adaptive controller with three modes (Explore, Customize, Inspect). The page is React, TypeScript, React Three Fiber and Three.js. It talks to the phone only through the public `@motionflow/core` host SDK and the unchanged `controller` phone app.

The app has two halves with a hard boundary between them:

- **Pure core** (`src/core/`). Product state, part catalog, config parser and printer, layout builders, input router, echo throttle, camera and rotation math, tip planner, fallback timer. No DOM, no three.js, no timers. Clock and random source are arguments. This half carries every correctness property.
- **Shell**. `phone-link.ts` (SDK, timers, QR), the store, the React UI and the three.js scene. The shell calls the core and executes its results.

No change is needed in `packages/*`, `services/relay`, `controller` or `demo`. The only change outside `apps/midnight-wrap` and `.kiro/specs` is `pnpm-lock.yaml` after one `pnpm install` (Requirement 18.3, open question 9).

### Research findings that shape the design

All findings come from the repository, not from external sources.

- **Layout rules.** `LayoutSchema` (`packages/protocol/src/layout.ts`) allows 1 to 16 Components, unique ids, a button label of 1 to 32 characters, a keypad of 1 to 20 keys with key labels of 1 to 8 characters, and rectangles inside 0..1. A slider has `min`, `max` and optional `step`. It has no initial value. A `button` whose id is not `button.fire` emits `<id>.down` and `<id>.up`. Every other Component emits one input named after its id. Layouts have no overlap check, so the app checks overlap itself.
- **Input payloads** (`controller/src/input-bridge.ts`). Slider: `{ value }`, continuous while dragging, then one discrete event with `final: true` on release. Joystick: `{ x, y }`, then a final `{ 0, 0 }` on release. Keypad: `{ componentId, keyId }`. Gyroscope: `{ x, y, z }`. The host receives only `name`, `payload`, `timestamp` and `deviceId`.
- **Host SDK** (`packages/core/src/internal/host-session.ts`). `registerMode` validates and stores a Layout and can run before `start()`. `setMode(name)` sets the active view, sends it to connected controllers and works before any device joins. A joining device automatically receives the current view (`sendViewTo` runs before `device.connected` is emitted). `setLayout` sends an unnamed Layout and sets `activeMode` to `null`. `setMode` emits `mode.changed` only when the name changes. There is no event for `reconnecting`, so the link reads `motion.state`.
- **Mode tagging** (verified for open question 5). `controller-state.ts` sets the phone's `mode` to `null` on `layout.set` and to the mode name on `mode.set`. `input-bridge.ts` tags every input with that mode, and omits the tag when it is `null`. The host drops an input when `mode !== activeMode`, except an untagged input while `activeMode === null`. After `setLayout`, inputs are therefore untagged and accepted. After `setMode`, inputs carry the mode name and are accepted only while that mode is active. Both approaches work. Section "Decision D5" explains why registered modes win.
- **Host input check.** The host also validates every input against the active Layout (`checkInputAgainstLayout`). A payload that does not fit the active Layout never reaches the app, and the app validates again at its own boundary.
- **Missing event.** The SDK has no `state.changed` event, so the Phone_Link polls `motion.state` every 500 ms for `reconnecting`.
- **Motion axes.** The gyroscope payload is `{ x, y, z }` in degrees per second (`x` is the beta rate, `y` the gamma rate, `z` the alpha rate). `apps/haunted-survival` already turns the body clockwise as a negative `gamma` rate with the phone held upright like a camera. This design uses the same convention.
- **Dev port.** `apps/haunted-survival/vite.config.ts` binds `DEMO_PORT` (default 5174), and the relay allows that origin by default. The new app does the same.

### Key design decisions

| # | Decision | Reason |
| --- | --- | --- |
| D1 | Color swatches are keypad keys with text labels of at most 8 characters (`white`, `black`, `red`, `blue`, `green`, `sand`, `orange`, `grey`). The Echo `pulse` shows the chosen color. | The Layout has no swatch Component, and the framework must not change (open question 2). |
| D2 | Phone zoom is a slider from 0 to 100 in steps of 1. Desktop wheel and trackpad pinch stay on `OrbitControls`. | The Controller_App has no pinch gesture (open question 3). |
| D3 | `@react-three/drei` is not used. Orbit uses `OrbitControls` and the environment uses `RoomEnvironment` and `PMREMGenerator`, all from the `three` package. Hover highlight, selection outline, shadow and camera animation are app code. | `drei` is not an allowed dependency (open question 1, Requirement 18.6). |
| D4 | The app binds `DEMO_PORT` (default 5174), as `apps/haunted-survival` does. It cannot run at the same time as `demo` or `apps/haunted-survival` with default settings. | Avoids a change to `scripts/lib/env.mjs` or `ALLOWED_ORIGINS` (open question 7). |
| D5 | Every phone Layout is a registered mode: `explore`, `explore.touch`, `customize`, `inspect` (no selection) and `inspect.<partId>` for each of the seven Parts. The app never calls `setLayout`. | All Layouts are static, because Part_Metadata is fixed data. Registered modes keep mode tagging, so the host drops stale inputs from a previous Layout (open question 5, section "Phone mode wiring"). |
| D6 | The sneaker is built from geometry in code. There is no model, texture or loader file. | Zero asset weight (open question 8, Requirement 3.2). |
| D7 | A desktop selection changes the phone Layout only while the Viewer_Mode is `inspect`. In `explore` and `customize` the phone gets an Echo and keeps its Layout. | The user's mode is never changed without a user action (open question 6, Requirement 11.8). |
| D8 | Display values (slider position, selected color) are not shown on the phone. The Echo shows the true value. After a mode or part change the Layout is re-sent, which resets sliders to their default position. | A Layout cannot set a slider value (open question 4). |
| D9 | Motion uses the `gyroscope` Motion_Source, integrated into a rotation offset. "Center" zeroes the motion offset. | The same reasoning as `zombie-survival-game` D1: rate input integrates to any yaw, absolute tilt has no heading. |
| D10 | Roughness, Light_Intensity and Light_Angle are quantized with `Math.round(v * n) / n` (n = 20 and 10) and `Math.round(v / 15) * 15`. | `k / 20` and `k / 10` are correctly rounded, so printed JSON parses to an equal value and the round-trip property holds exactly. |
| D11 | One reducer `reduce(state, action)` owns the Product_State. Desktop controls, the phone router and the config loader all dispatch the same actions. | Requirements 5.8, 6.2 and 12.9 need one source of truth. |
| D12 | The Phone_Link polls `motion.state` every 500 ms. | The SDK emits no state-change event, and Requirement 15.5 needs `reconnecting`. |

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Phone (Controller_App, unchanged)"]
    L[Layout renderer]
    S[Gyroscope sampler]
  end
  subgraph Pure["src/core (pure, no DOM, no three)"]
    RT[router.ts]
    RD[state.ts reduce]
    CT[catalog.ts]
    CF[config.ts]
    LY[layouts.ts]
    WR[wire.ts planWire]
    EC[echo.ts + throttle.ts]
    CM[camera.ts, rotation.ts, explode.ts]
    FB[fallback.ts, tips.ts]
  end
  subgraph Shell["Shell"]
    PL[link/phone-link.ts]
    ST[store.ts]
    UI[React UI panels]
    SC[Scene: R3F canvas]
  end
  Phone <-- relay --> PL
  PL -- raw input events --> RT
  RT -- actions --> ST
  UI -- actions --> ST
  SC -- pick, camera distance --> ST
  ST --> RD
  RD --> ST
  ST --> WR --> PL
  ST --> EC --> PL
  ST --> SC
  ST --> UI
  CF <--> ST
  CT --> RD
  CT --> LY
  LY --> PL
```

Dependency direction: `src/core` imports only `zod` and its own modules. The shell imports `src/core`, `react`, `three`, `@react-three/fiber`, `@motionflow/core` and `@motionflow/core/qr`. Nothing in `src/core` imports the shell.

### Frame loop

Inputs from the phone do not touch the store directly. `phone-link.ts` pushes every parsed event into a queue (capped at 256 entries, oldest discarded). The scene's frame callback drains the queue once per rendered frame, calls `coalesceFrame` (latest value per continuous input, every discrete input once in order), routes each result through the router and dispatches the resulting actions. The frame callback then advances the camera, the rotation accumulators and the explode animation with the frame time `dt`, capped at 0.1 s.

### Phone mode wiring

```mermaid
stateDiagram-v2
  [*] --> explore
  explore --> explore_touch: connected, 5 s without a sample
  explore_touch --> explore: motion sample arrives
  explore --> customize: key customize (phone) or desktop control
  explore --> inspect: key inspect
  customize --> explore: key explore
  customize --> inspect: key inspect
  inspect --> explore: key explore
  inspect --> customize: key customize
  state inspect {
    [*] --> inspect_none
    inspect_none --> inspect_part: select(part)
    inspect_part --> inspect_part: select(other part)
    inspect_part --> inspect_none: select(null)
  }
```

The wire mode is a pure function of `{ viewerMode, selected, fallback }` (`planWire`). The Phone_Link calls `setMode(planWire(state))` whenever the result differs from the last wire mode that was sent successfully.

| Viewer_Mode | Selected Part | Fallback | Wire mode |
| --- | --- | --- | --- |
| `explore` | any | no | `explore` |
| `explore` | any | yes | `explore.touch` |
| `customize` | any | n/a | `customize` |
| `inspect` | none | n/a | `inspect` |
| `inspect` | Part `p` | n/a | `inspect.p` |

Why registered modes and not `setLayout` (open question 5): both work against the actual code. After `setLayout` the phone sends untagged inputs and the host accepts them because `activeMode` is `null`. The two reasons to prefer registered modes are:

1. **Stale inputs.** A slider drag in `inspect.upper` that is still in flight when the user selects `laces` carries the tag `inspect.upper`. The host drops it because the active mode is now `inspect.laces`. With `setLayout`, that input is untagged and is accepted whenever the new Layout also contains a component with the same id (for example `rough`), so a roughness value chosen for the upper's range could be applied to the laces. The router clamps it, but dropping it at the host is simpler and removes the case.
2. **Cost.** The Layouts are static, so there are at most 12 registered modes (3 base modes, `explore.touch`, `inspect`, 7 parts, minus the shared one). Each is at most 16384 bytes, and the SDK stores them in a map. Registration happens once, before the first phone joins.

`setLayout` stays unused, so `motion.activeMode` is never `null` after startup and every accepted input has a mode tag.

## Components and Interfaces

### File layout

```
apps/midnight-wrap/
  index.html, package.json, tsconfig.json, vite.config.ts
  src/
    main.tsx, App.tsx, styles.css, store.ts, env.d.ts
    core/            catalog.ts state.ts config.ts layouts.ts router.ts wire.ts
                     echo.ts throttle.ts tips.ts fallback.ts coalesce.ts
                     camera.ts rotation.ts explode.ts rig.ts countdown.ts
    link/            phone-link.ts
    scene/           Scene.tsx SneakerModel.tsx geometry.ts materials.ts
                     CameraRig.tsx Backdrop.tsx dispose.ts
    ui/              TopBar.tsx PartsPanel.tsx StylePanel.tsx LightingPanel.tsx
                     PairingPanel.tsx TipsCard.tsx Notice.tsx Drawer.tsx
tests/properties/product-*.property.test.ts
tests/integration/product-layouts.test.ts
```

`package.json` mirrors `apps/haunted-survival`: `"exports": {}`, scripts `dev`, `build`, `typecheck`, dependencies `@motionflow/core` (`workspace:*`), `react` 18.3.1, `react-dom` 18.3.1, `three` 0.170.0, `@react-three/fiber` 8.17.10, `zod` 3.23.8, and dev dependencies `@types/three` 0.170.0 and `vite` 5.4.11. `vite.config.ts` binds `Number(process.env.DEMO_PORT || 5174)`. `tsconfig.json` extends `tsconfig.base.json`. The app does not declare `@motionflow/protocol`; tests under `tests/` may import it.

### Catalog (`core/catalog.ts`)

```ts
export const PART_IDS = ["upper","toe_cap","heel_counter","tongue","laces","midsole","outsole"] as const;
export type PartId = (typeof PART_IDS)[number];
export const COLORS = ["white","black","red","blue","green","sand","orange","grey"] as const;
export type ColorName = (typeof COLORS)[number];
export const COLOR_HEX: Record<ColorName, string>;      // "#rrggbb", used for materials and the Echo pulse
export const MATERIALS = ["leather","suede","mesh","rubber","metallic"] as const;
export type MaterialName = (typeof MATERIALS)[number];
export const MATERIAL_PROPS: Record<MaterialName, { roughness: number; metalness: number }>;

export interface PartMetadata {
  id: PartId; name: string /* <= 24 */; description: string /* <= 120 */;
  materials: readonly MaterialName[];                    // at least one
  roughness: { min: number; max: number };               // 0 <= min <= max <= 1, multiples of 0.05
  explode: readonly [number, number, number];            // unit vector
  defaultStyle: PartStyle;
}
export interface PartStyle { color: ColorName; material: MaterialName; roughness: number }
export const PARTS: Record<PartId, PartMetadata>;
export function isValidStyle(part: PartId, style: unknown): style is PartStyle;
export function clampRoughness(part: PartId, v: number): number;   // quantize to 0.05, then clamp into range
```

Catalog data:

| Part | Name | Materials | Roughness | Explode direction (before normalizing) | Default style |
| --- | --- | --- | --- | --- | --- |
| `upper` | Upper | leather, suede, mesh, metallic | 0.2 to 1 | (0, 1, 0) | white, leather, 0.45 |
| `toe_cap` | Toe cap | leather, suede, rubber | 0.1 to 1 | (1, 0.4, 0) | grey, leather, 0.45 |
| `heel_counter` | Heel counter | leather, suede, rubber | 0.1 to 1 | (-1, 0.4, 0) | grey, leather, 0.45 |
| `tongue` | Tongue | leather, mesh | 0.4 to 1 | (0.3, 1, 0.5) | white, mesh, 0.8 |
| `laces` | Laces | mesh, rubber | 0.5 to 1 | (0.2, 1, -0.5) | white, mesh, 0.8 |
| `midsole` | Midsole | rubber, leather, metallic | 0.3 to 1 | (0, -0.8, 0.6) | sand, rubber, 0.7 |
| `outsole` | Outsole | rubber | 0.8 to 0.8 | (0, -0.8, -0.6) | black, rubber, 0.8 |

Explode directions are normalized to length 1 when the module loads, so `|explode| = 1` and the displacement at factor 1 is exactly 1.0 world unit. The two lower parts get different horizontal components so they separate from each other. The outsole range has width 0, which exercises the "no Roughness slider" branch of Requirement 11.5. The laces allow two presets and the outsole one, which exercises Requirements 11.3 and 11.4. Descriptions are authored text of at most 120 characters. The sneaker's toe points toward +x.

### Product state (`core/state.ts`)

```ts
export type ViewerMode = "explore" | "customize" | "inspect";
export type LightingPreset = "studio" | "warm" | "cool";
export interface ProductState {
  parts: Record<PartId, PartStyle>;
  lighting: { preset: LightingPreset; intensity: number; angle: number };
  selected: PartId | null;
  explode: number;           // 0..1, step 0.05
  mode: ViewerMode;
}
export type Action =
  | { type: "select"; part: PartId | null }
  | { type: "cyclePart"; dir: 1 | -1 }
  | { type: "setStyle"; patch: Partial<PartStyle> }          // applies to the selected part
  | { type: "setLighting"; patch: Partial<ProductState["lighting"]> }
  | { type: "setExplode"; value: number }
  | { type: "resetPart" }
  | { type: "resetAll" }                                      // styles, lighting, explode = 0, mode unchanged
  | { type: "setMode"; mode: ViewerMode }
  | { type: "load"; config: SavedConfig };                    // applies the parts and lighting only
export type Rejection = "no_part" | "preset_not_allowed";
export interface Reduced { state: ProductState; rejected: Rejection | null }
export function reduce(state: ProductState, action: Action): Reduced;
export const defaultState: ProductState;
```

Rules inside `reduce`:

- `setStyle` with no selected Part returns the same state with `rejected: "no_part"`. A `material` that the Part does not allow returns the same state with `rejected: "preset_not_allowed"`. A valid `color` is applied. A `roughness` goes through `clampRoughness`.
- When a `material` patch is accepted, the stored roughness is re-clamped into the Part's range with `clampRoughness` (Requirement 6.6).
- `setLighting` clamps and quantizes each field: intensity to 0..2 step 0.1, angle to 0..345 step 15 (Requirement 10.8). A non-finite number leaves that field unchanged.
- `setExplode` clamps to 0..1 and quantizes to 0.05. A non-finite number leaves the state unchanged.
- `cyclePart` moves through `PART_IDS` with wrap in both directions. With no selection, `dir = 1` selects the first Part and `dir = -1` selects the last.
- `resetAll` does not change the Viewer_Mode, because the user did not ask to leave it. The shell adds the camera reset and the product rotation reset (Requirement 6.8).
- Sequential dispatch order defines "last write wins" (Requirement 6.9).

Camera, product rotation, zoom, motion state, notices, tips visibility and connection state live outside `ProductState` in a small `UiState` held by `store.ts`. They are not persisted.

### Config (`core/config.ts`)

```ts
export interface SavedConfig {
  version: 1;
  parts: Record<PartId, PartStyle>;
  lighting: { preset: LightingPreset; intensity: number; angle: number };
  motionSensitivity: number;                  // 0.25..2.0 step 0.25, default 1
  tips: { enabled: boolean; dismissed: boolean };
}
export const CONFIG_KEY = "product-viewer.config";
export const defaultConfig: SavedConfig;
export function parseConfig(text: string | null | undefined): SavedConfig;   // never throws
export function printConfig(config: SavedConfig): string;                     // JSON.stringify
```

`parseConfig` is the only reader of stored text. It does the following, in order:

1. Treat `null`, `undefined`, a parse error or a non-object as `defaultConfig`.
2. Validate the top level with a Zod `z.object({ ... })` (non-strict, so unknown fields are stripped). A wrong `version` or a wrong shape in `lighting`, `motionSensitivity` or `tips` replaces that field with its default, so one bad field does not discard the others.
3. Validate each Part separately. The raw entry is parsed with a Zod object for `{ color, material, roughness }`, then checked with `isValidStyle(part, style)`, which tests that the material is allowed, the roughness lies in the Part's range and the roughness is a multiple of 0.05. Any failure replaces only that Part with `defaultStyle`.
4. Quantize `intensity`, `angle` and `motionSensitivity` after parsing, so the stored value is always on its grid.

`printConfig` writes the fields above and nothing else, so no Pairing_URL, token, device id or credential can appear (Requirement 7.11). The store writes through `persist.ts`, which debounces 300 ms with an injected clock and wraps `setItem` in `try` (Requirement 7.7). The initial config is read and applied in `main.tsx` before the first render of the Scene (Requirement 7.2).

### Camera, rotation, explode and rig math

```ts
// core/camera.ts
export interface CameraPose { azimuth: number; polar: number; distance: number; target: readonly [number, number, number] }
export const DEFAULT_POSE: CameraPose;                 // azimuth 35, polar 70, distance 5, target (0, 0.6, 0)
export const POLAR_MIN = 10, POLAR_MAX = 100, DIST_MIN = 2, DIST_MAX = 8, ORBIT_DEG_PER_S = 90;
export function clampPose(p: CameraPose): CameraPose;       // polar 10..100, distance 2..8, azimuth wrapped to [0, 360)
export function zoomToDistance(zoom: number): number;       // 8 - 6 * clampZoom(zoom) / 100
export function distanceToZoom(distance: number): number;   // round(100 * (8 - clamp(d)) / 6)
export function stepOrbit(p: CameraPose, stick: { x: number; y: number }, dt: number): CameraPose;
export function focusPose(partCenter: readonly [number, number, number]): CameraPose;  // target = center, distance 3
export function tweenPose(a: CameraPose, b: CameraPose, t: number): CameraPose;        // eased, azimuth by shortest arc
```

`stepOrbit` first limits `x` and `y` to -1..1 (a non-finite value counts as 0), then adds `ORBIT_DEG_PER_S * x * dt` to the azimuth and subtracts `ORBIT_DEG_PER_S * y * dt` from the polar angle (stick up moves the camera up), and finally calls `clampPose`. The desktop `OrbitControls` use the same limits (`minPolarAngle` 10 degrees, `maxPolarAngle` 100 degrees, `minDistance` 2, `maxDistance` 8, damping factor 0.12, which settles to under 1 percent in about 36 frames).

```ts
// core/rotation.ts
export interface Rotation { motionYaw: number; motionPitch: number; manualYaw: number; manualPitch: number; hasSample: boolean }
export const GAP_MAX_S = 0.15, DEAD_ZONE = 0.6, PITCH_LIMIT = 45, TOUCH_DEG_PER_S = 90;
export function applyGyro(r: Rotation, s: { x: number; y: number }, gapS: number, sensitivity: number): Rotation;
export function applyTouchStick(r: Rotation, stick: { x: number; y: number }, dt: number, sensitivity: number): Rotation;
export function center(r: Rotation): Rotation;           // motionYaw = motionPitch = 0; hasSample unchanged
export function resetRotation(r: Rotation): Rotation;    // all four accumulators = 0
export function productAngles(r: Rotation): { yaw: number; pitch: number };  // yaw in [0, 360), pitch in [-45, 45]
```

Sign convention for `applyGyro` (same as `haunted-survival`, phone held upright like a camera): `dYaw = -dead(y) * gap * sensitivity` and `dPitch = -dead(x) * gap * sensitivity`, where `dead(v) = |v| < 0.6 ? 0 : v` and `gap = min(max(gapS, 0), 0.15)`. Yaw is positive clockwise as seen from above, so turning the phone clockwise (a negative gamma rate) gives a positive `dYaw` (Requirement 9.2). A non-finite axis counts as 0. `applyTouchStick` adds `90 * sensitivity * x * dt` to `manualYaw` and `90 * sensitivity * y * dt` to `manualPitch` (Requirement 13.4). Pitch accumulators are clamped to -45..45 after every step, and `productAngles` clamps their sum again. Yaw accumulators are wrapped into [0, 360).

The gap comes from phone timestamps: `gap = (timestamp - lastAppliedTimestamp) / 1000`, and 0 for the first sample after a connect. Because Requirement 14.8 keeps only the latest continuous input per frame, the integral is a sample-and-hold approximation across dropped samples. The gap cap bounds the error.

```ts
// core/explode.ts
export function explodedOffset(part: PartId, factor: number): [number, number, number];  // factor clamped to 0..1, times the unit direction
export function easeToward(current: number, target: number, dtS: number): number;        // exponential, reaches within 0.005 in 0.4 s
```

`easeToward(c, t, dt) = t + (c - t) * exp(-dt / 0.08)`. After 0.4 s the remaining distance is `exp(-5) = 0.0067` times the initial distance, at most 0.0067, which is under half of one slider step. When the remaining distance is below 0.001 the value snaps to the target. Reduced motion skips the easing.

```ts
// core/rig.ts
export interface RigSpec {
  key: { color: string; intensity: number; azimuthDeg: number };
  fill: { color: string; intensity: number };
  rim: { color: string; intensity: number };
}
export function rigSpec(l: { preset: LightingPreset; intensity: number; angle: number }): RigSpec;
```

Base intensities are key 2.2, fill 0.6 and rim 1.2. `rigSpec` multiplies each by `l.intensity` and sets `azimuthDeg = l.angle`. The preset selects three colors: `studio` (`#ffffff`, `#dfe8ff`, `#ffffff`), `warm` (`#ffd2a1`, `#ffe6cc`, `#ffb066`), `cool` (`#cfe3ff`, `#bcd2ff`, `#8fb4ff`). The environment map intensity is fixed so reflections do not pop when the user moves the intensity slider.

### Layouts (`core/layouts.ts`)

```ts
export const WIRE_MODES: readonly string[];   // "explore","explore.touch","customize","inspect","inspect.upper", ...
export function buildExplore(touch: boolean): Layout;
export function buildCustomize(): Layout;
export function buildInspect(meta: PartMetadata | null): Layout;   // null = no selection
export function allWireLayouts(): Record<string, Layout>;
export function layoutProblems(layout: Layout): string[];           // [] when valid
export function inputNamesOfLayout(layout: Layout): string[];       // button -> id.down, id.up; others -> id
export function registerAll(host: Pick<Motion, "registerMode">): { rejected: string[] };
```

`buildInspect` takes the metadata as an argument so a property test can pass generated metadata. `layoutProblems` checks what the schema does not: at most 16 Components, every rectangle inside 0..1, no two rectangles sharing area greater than 0 (touching edges are fine, tolerance 1e-9), every button label at most 32 characters, every key label at most 8 characters, and the Mode_Switcher size. `registerAll` registers a mode only when `layoutProblems` is empty and `registerMode` is wrapped in `try`. A failure puts the mode name in `rejected`, and `planWire` never selects a rejected mode (Requirement 8.8 keeps the previous mode).

Components and input names:

| Component id | Type | Input name | Layouts |
| --- | --- | --- | --- |
| `mode.pick` | keypad: `explore` "Explore", `customize` "Custom", `inspect` "Inspect" | `mode.pick` | all |
| `motion` | motion, gyroscope, 25/s | `motion` | `explore`, `explore.touch` |
| `orbit` | joystick | `orbit` | `explore`, `explore.touch` |
| `rotate` | joystick | `rotate` | `explore.touch` |
| `zoom` | slider 0 to 100, step 1 | `zoom` | `explore`, `explore.touch` |
| `reset` | button "Reset" | `reset.down`, `reset.up` | `explore`, `explore.touch` |
| `focus` | button "Focus" | `focus.down`, `focus.up` | `explore`, `explore.touch` |
| `center` | button "Center" | `center.down`, `center.up` | `explore`, `explore.touch` |
| `part.pick` | keypad, 7 keys (`Upper`, `Toe cap`, `Heel`, `Tongue`, `Laces`, `Midsole`, `Outsole`) | `part.pick` | `customize`, `inspect` (no selection) |
| `color.pick` | keypad, 8 keys | `color.pick` | `customize`, `inspect.<part>` |
| `material.pick` | keypad, 5 keys (customize) or one key per allowed preset (inspect) | `material.pick` | `customize`, `inspect.<part>` when more than one preset |
| `rough` | slider 0 to 1 step 0.05 (customize) or the Part's range | `rough` | `customize`, `inspect.<part>` when range width above 0 |
| `light.intensity` | slider 0 to 2 step 0.1 | `light.intensity` | `customize` |
| `light.angle` | slider 0 to 345 step 15 | `light.angle` | `customize` |
| `light.preset` | keypad: `studio` "Studio", `warm` "Warm", `cool` "Cool" | `light.preset` | `customize` |
| `part.label` | button, label = Part display name, or "Tap a part on screen" | `part.label.down`, `part.label.up` (ignored) | `inspect`, `inspect.<part>` |
| `explode` | slider 0 to 1 step 0.05 | `explode` | `inspect`, `inspect.<part>` |
| `part.reset` | button "Reset part" | `part.reset.down`, `.up` | `inspect.<part>` |
| `view.reset` | button "Reset view" | `view.reset.down`, `.up` | `inspect`, `inspect.<part>` |
| `part.prev`, `part.next` | buttons "Prev", "Next" | `part.prev.down`, `part.next.down` | `inspect.<part>` |

Rectangles (fractions of Layout width and height). The Mode_Switcher is always the full-width bottom strip, 0.96 by 0.10, which satisfies Requirement 8.3 (at least 0.9 by 0.1).

| Layout | Rows (top to bottom), each row is `y`, `height` |
| --- | --- |
| `explore` | `orbit` joystick 0.02, 0.40 (x 0.02, width 0.46); `zoom` slider 0.02, 0.40 (x 0.52, width 0.46); `reset`, `focus`, `center` buttons 0.45, 0.20 (x 0.02, 0.35, 0.68, width 0.30 each); filler none; `mode.pick` 0.88, 0.10. `motion` has no rectangle. |
| `explore.touch` | As `explore`, with `orbit` 0.02, 0.28 (x 0.02, width 0.46), `rotate` joystick 0.02, 0.28 (x 0.52, width 0.46), `zoom` 0.33, 0.12 (width 0.96), buttons 0.48, 0.18, `mode.pick` 0.88, 0.10. |
| `customize` | `part.pick` 0.02, 0.10; `color.pick` 0.13, 0.12; `material.pick` 0.26, 0.10; `rough` 0.37, 0.08; `light.intensity` 0.46, 0.08; `light.angle` 0.55, 0.08; `light.preset` 0.64, 0.10; `mode.pick` 0.88, 0.10. All with x 0.02 and width 0.96. |
| `inspect` (no selection) | `part.label` 0.02, 0.14; `part.pick` 0.18, 0.14; `explode` 0.35, 0.12; `view.reset` 0.50, 0.14; `mode.pick` 0.88, 0.10. |
| `inspect.<part>` | `part.label` 0.02, 0.10; `color.pick` 0.13, 0.12; `material.pick` (if present) 0.26, 0.10; `rough` (if present) 0.37, 0.08; `explode` 0.46, 0.08; `part.prev` and `part.next` 0.55, 0.12 (x 0.02 and 0.51, width 0.47); `part.reset` and `view.reset` 0.68, 0.12 (x 0.02 and 0.51, width 0.47); `mode.pick` 0.88, 0.10. |

The largest Layout (`inspect.<part>` with every optional control) has 10 Components, under the limit of 16. The tallest keypad has 8 keys, under 20. Key labels are at most 7 characters.

### Input router (`core/router.ts`)

```ts
export interface RawInput { name: string; payload: unknown; timestamp: unknown; deviceId: string }
export interface RouteContext {
  wire: string;                    // active wire mode
  layout: Layout;                  // the Layout for `wire`
  connectedDeviceId: string | null;
  state: ProductState;             // read-only, for the "no part selected" rule
}
export type Routed =
  | { kind: "discard" }
  | { kind: "action"; action: Action }
  | { kind: "held"; id: "orbit" | "rotate"; x: number; y: number }     // continuous stick
  | { kind: "zoom"; value: number }
  | { kind: "gyro"; x: number; y: number; timestampMs: number | null }
  | { kind: "camera"; request: "reset" | "focus" }
  | { kind: "center" }
  | { kind: "viewReset" };
export function routeInput(ctx: RouteContext, input: RawInput): Routed[];
```

Rules, in order:

1. `deviceId !== connectedDeviceId` or `connectedDeviceId === null` returns `discard` (Requirements 1.5, 14.6).
2. Look up the input name in `inputNamesOfLayout(ctx.layout)`. An unknown name returns `discard` (Requirements 8.10, 14.5).
3. Parse the payload with the Zod schema for that Component type. Sliders and keypads reject bad shapes with `discard`. A joystick or gyroscope axis that is not a finite number becomes 0 (`z.number().finite().catch(0)`). Unknown fields are stripped (Requirement 14.1).
4. Sliders: a non-finite `value` returns `discard`. Otherwise the value is clamped to the Component's `min` and `max` and rounded to the nearest `step`, then clamped to the Part's range for `rough` (Requirements 14.2, 14.4).
5. Joysticks: each axis is limited to -1..1 (Requirement 14.3).
6. Keypads: the `keyId` must be one of the Component's keys, and `componentId` must equal the Component id. Otherwise `discard` (Requirement 14.5).
7. The Component is then mapped to an action:
   - `mode.pick` -> `setMode`.
   - `part.pick` -> `select`. `part.prev` and `part.next` (`.down` only) -> `cyclePart`. `part.label.*` and every `.up` -> `discard`.
   - `color.pick`, `material.pick`, `rough` -> `setStyle`. The reducer produces the rejections.
   - `light.*` -> `setLighting`. `explode` -> `setExplode`. `part.reset.down` -> `resetPart`. `view.reset.down` -> `viewReset` (which the shell turns into `setExplode(0)` plus a camera reset).
   - `orbit` and `rotate` -> `held`. `zoom` -> `zoom`. `motion` -> `gyro`. `reset.down` and `focus.down` -> `camera`. `center.down` -> `center`.

`routeInput` returns the Routed list and never throws. The store applies each result: an `action` goes to `reduce`, and a `rejected` value in the result is turned into an Echo ("Select a part first" or "Not available for this part"). The shell, not the router, owns held state: it stores the latest `held` stick per id, and clears every held stick when the wire mode changes, when the phone disconnects and when the Viewer_Mode changes (Requirements 8.7, 15.2).

`coalesceFrame` (`core/coalesce.ts`):

```ts
export function coalesceFrame<T extends { name: string }>(
  batch: readonly T[],
  isContinuous: (name: string) => boolean,
): T[];
```

It keeps the last entry for each continuous name, placed where that last entry arrived, and keeps every other entry in arrival order. `isContinuous` is true for joystick, slider and motion Component names in the active Layout (Requirement 14.8).

### Wire planning (`core/wire.ts`)

```ts
export function planWire(s: { mode: ViewerMode; selected: PartId | null; fallback: boolean }, rejected: ReadonlySet<string>): string;
```

It applies the table in "Phone mode wiring". When the planned mode is in `rejected`, it falls back to the base mode of the same Viewer_Mode (`inspect.<part>` to `inspect`, `explore.touch` to `explore`). The result is a function of its inputs only, so mode switching, selection changes and reconnects all go through it.

### Echo and tips (`core/echo.ts`, `core/throttle.ts`, `core/tips.ts`)

```ts
export type EchoKind = "color" | "material" | "roughness" | "intensity" | "angle" | "preset"
                     | "part" | "explode" | "notice" | "tip" | "haptic";
export interface EchoOut { kind: EchoKind; messages: FeedbackPayload[] }   // no deviceId: the link adds it

export function echoForAction(before: ProductState, after: ProductState, rejected: Rejection | null): EchoOut[];
export function echoForPartSelect(meta: PartMetadata | null, mode: ViewerMode): EchoOut[];
export function echoNoMotion(): EchoOut;                   // text "No motion yet"
export function echoText(s: string): string;               // trims to at most 64 characters

export class Throttle<K extends string> {
  constructor(gapMs: Partial<Record<K, number>>, defaultGapMs: number);   // 250 default, haptic 100
  offer(kind: K, payload: EchoOut, nowMs: number): EchoOut | null;        // emit now or hold as pending
  due(nowMs: number): EchoOut[];                                          // pending items whose gap has passed
  nextDueAt(): number | null;                                             // for the link's single timer
}
```

Echo content rules:

- **Color** (Requirement 12.3): a `pulse` effect with the swatch's hex color and `durationMs` 400, and a `text` effect with `"<Part name>: <color>"` (at most 64 characters, color `#ffffff`, `durationMs` 1200). `echoText` shortens a 24-character name plus a color name to well under 64, and trims anyway.
- **Material, roughness, intensity, angle, preset**: one `text` effect, for example `"Upper: suede"`, `"Roughness 0.45"`, `"Light 1.2"`, `"Angle 90"`, `"Studio"`. The value shown is read from the state after the change (Requirement 12.2).
- **Part select**: in `inspect`, a `text` effect with the display name and the first 56 characters of the description (cut to 64 total) and one `haptic` pattern `[30]` (Requirement 11.6). In `explore` or `customize`, a `text` effect with the display name only (Requirement 11.8). A `null` selection sends no message.
- **Rejections**: `"Select a part first"` and `"Not available for this part"` as `text` effects.
- **Duration bounds**: every `durationMs` is an integer from 50 to 5000.

`Throttle` allows one emission per kind per gap. The first offer for a kind goes out at once. An offer inside the gap replaces the pending item for that kind, and `due` releases the latest pending item when the gap has passed (Requirement 12.4). The gap is 250 ms for every kind and 100 ms for `haptic` (Requirement 14.9: at most 4 per second per kind and one haptic per 100 ms). The Phone_Link keeps one `setTimeout` aimed at `nextDueAt()`. Echoes for desktop changes and phone changes use the same path (Requirements 12.1, 12.2).

```ts
// core/tips.ts
export interface TipState { enabled: boolean; sent: ReadonlySet<ViewerMode>; greeted: boolean }
export const PHONE_TIPS: Record<ViewerMode, string>;    // each at most 64 characters
export const SWITCHER_TIP: string;                      // at most 64 characters
export const DESKTOP_TIPS: readonly string[];           // each at most 90 characters, covering the four topics
export function onConnect(t: TipState): { tip: TipState; out: string | null };
export function onModeEntered(t: TipState, mode: ViewerMode): { tip: TipState; out: string | null };
```

`onConnect` returns the switcher tip once and resets `sent`. `onModeEntered` returns the mode's tip when `enabled` and the mode is not in `sent`. Tips go out as a `text` effect with `durationMs` 4000 through the same throttle (kind `tip`).

### Fallback (`core/fallback.ts`)

```ts
export interface FallbackState { connected: boolean; mode: ViewerMode; since: number | null; hasSample: boolean; active: boolean }
export const FALLBACK_AFTER_MS = 5000;
export type FallbackEvent =
  | { type: "connected"; at: number } | { type: "disconnected" }
  | { type: "mode"; mode: ViewerMode; at: number }
  | { type: "sample"; at: number } | { type: "tick"; at: number };
export function stepFallback(s: FallbackState, e: FallbackEvent): FallbackState;
export function motionLabel(s: Pick<FallbackState, "hasSample" | "active">): "Waiting for motion" | "Motion active" | "Touch fallback";
```

`since` is the latest of: the connect time, the time the Viewer_Mode last became `explore`, and the last sample. `active` becomes true on a `tick` when `connected`, `mode === "explore"` and `at - since >= 5000`. A `sample` event sets `hasSample`, sets `since`, and clears `active`. A change away from `explore` clears `active` and `since`. Because the page-hidden case (Requirement 13.6) also stops samples, it needs no separate rule. The link sends a `tick` every 500 ms, which keeps the switch within 5.5 s, and a sample event sends the standard Layout at once (Requirement 13.5, under 500 ms).

### Phone_Link (`link/phone-link.ts`)

```ts
export type Connection = "starting" | "waiting" | "connected" | "reconnecting" | "error";
export interface LinkState {
  connection: Connection; qrSvg: string | null; secondsLeft: number; error: string | null;
  deviceId: string | null; everConnected: boolean;
}
export interface LinkDeps {
  createHost: () => Motion; qrSvg: (text: string) => string; now: () => number;
  setTimer: typeof setTimeout; clearTimer: typeof clearTimeout;
  setTicker: typeof setInterval; clearTicker: typeof clearInterval;
}
export function createPhoneLink(deps: LinkDeps, hooks: LinkHooks): PhoneLink;
```

`LinkHooks` reads the store (`getState`, `dispatchInput`, `onLinkChange`). `PhoneLink` exposes `start()`, `retry()`, `stop()`, `refreshWire()`, `sendEchoes(out)` and `notifyMode(mode)`.

Behavior:

- **Startup.** `registerAll(host)`, subscribe once to every name in `inputNamesOfLayout` of every wire Layout, then `host.setMode(planWire(...))` for the initial `explore` mode, then `start()` exactly once. Registration before the first join satisfies Requirement 8.1. The initial view is set before `start()`, so the SDK sends it on the first `device.connected` (Requirement 8.4).
- **Pairing.** After `start()` resolves, the link renders the QR with `qrSvg(url)`, computes `secondsLeft = ceil((expiresAt - now) / 1000)` every second and calls `refreshPairing()` when it reaches 0 and no phone is connected. The URL is never stored in `LinkState`, a log or `localStorage`. Only the QR SVG is kept.
- **Single phone.** The first `device.connected` becomes `deviceId`. A later connection while one is active is ignored by the router (`connectedDeviceId`). On `device.disconnected` for that id, the link clears held sticks, sets the connection to `waiting`, calls `refreshPairing()` and renders the new QR, within 2 s (Requirement 15.1). The store keeps `ProductState`, so the Viewer_Mode survives (Requirement 15.3).
- **Mode changes.** Whenever `planWire(state, rejected)` differs from the last wire mode sent, the link calls `setMode`. If it throws, the link keeps the previous wire mode, asks the store to restore the previous Viewer_Mode (and selection effect on the Layout only) and shows "Phone mode could not change" for 3000 ms (Requirement 8.8).
- **Reconnect.** On every 500 ms poll, a `motion.state` of `reconnecting` sets the connection to `reconnecting`. When it returns to `waiting_for_device` or `active`, the link calls `setMode` with the current wire mode again, then sends the current selection Echo (Requirement 12.8). An `error` event with code `reconnect_exhausted`, or any other `error` event, sets the connection to `error` with the SDK's message.
- **Feedback.** `sendEchoes` runs each message through `host.feedback({ ...message, deviceId })` inside its own `try`. A throw discards that message and the loop continues (Requirement 12.7). With no connected phone nothing is sent.
- **Input.** Each handler pushes `{ name, payload, timestamp, deviceId }` into the frame queue. It does no other work, so a malformed payload cannot throw inside the SDK emitter.

### Store (`store.ts`)

A small external store with `getState`, `subscribe` and `dispatch`, read in React through `useSyncExternalStore`. `dispatch(action)` calls `reduce`, then (1) schedules a debounced config write when parts, lighting or the sensitivity changed, (2) asks `echoForAction` for Echoes when a phone is connected, (3) asks `planWire` whether the phone Layout must change. The store holds `UiState`: connection, zoom, notices, motion label, tips visibility, drawer state and the motion sensitivity.

### Scene (`scene/`)

- **Canvas.** `<Canvas shadows dpr={[1, 2]} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace }}>`. A `try` around the first render, plus a `webglcontextcreationfailed` listener, switches the UI to the "WebGL is required" message while the Pairing_Panel stays mounted (Requirement 2.10). The shadow map uses `PCFSoftShadowMap`.
- **Environment.** `new PMREMGenerator(gl).fromScene(new RoomEnvironment(), 0.04)` becomes `scene.environment`. The generator, the render target and the environment scene are disposed on unmount.
- **Rig.** One `DirectionalLight` (key, shadow map 2048, `shadow.radius` 4), one fill light and one rim light. `CameraRig`'s frame callback applies `rigSpec(state.lighting)` to colors, intensities and the key position `(5 sin a, 4, 5 cos a)`, so a state change shows on the next frame (Requirements 2.5 to 2.7).
- **Pedestal and backdrop.** A `CylinderGeometry` platform with a receiving top, and a large inverted sphere with a vertical gradient `CanvasTexture` drawn in code. Both are disposed on unmount.
- **Sneaker.** `geometry.ts` builds one `BufferGeometry` per Part from code: an extruded side silhouette for the upper, tapered along its length; sub-shapes of the same silhouette for the toe cap and the heel counter; a curved thin extrusion for the tongue; `TubeGeometry` crossings with small `TorusGeometry` eyelets for the laces; and extruded foot-plan outlines for the midsole and the outsole. Each Part is a `Mesh` with `userData.partId`, inside a `Group` per Part so the Group carries the explode offset. `materials.ts` returns a `MeshPhysicalMaterial` per Part. A style change updates `color`, `roughness` and `metalness` on that material only (Requirement 3.7). Geometry is created once and never changes, so style changes cannot change geometry or position (Requirement 3.8).
- **Picking.** R3F `onClick`, `onPointerOver` and `onPointerOut` on each Part. `onClick` selects only when `event.delta <= 4` (R3F's pixel distance between pointer down and click). A click on the pedestal, backdrop or empty canvas clears the selection under the same rule (Requirements 5.1, 5.2). A hover sets `emissive` to a cool tint and shows the name label next to the pointer. The selected Part gets an amber emissive plus a slightly scaled back-face outline mesh, which looks different from hover (Requirements 5.3, 5.4).
- **Camera rig.** `OrbitControls` from `three/examples/jsm/controls/OrbitControls.js`, created in an effect and disposed on cleanup. Each frame the rig (1) drains the input queue and dispatches routed results, (2) applies `stepOrbit` from the held `orbit` stick, (3) applies pending camera requests (reset, focus) as a `tweenPose` over 600 ms (immediately under reduced motion), (4) applies `zoomToDistance` when a zoom value arrives, (5) writes `distanceToZoom(distance)` to `UiState.zoom` when it changes, (6) updates the rotation accumulators and applies `productAngles` to the sneaker group, (7) eases the explode factor and sets each Part Group to `explodedOffset(part, eased)`, (8) applies idle rotation. Idle rotation adds 12 degrees per second to a separate idle yaw after 8 s without pointer or phone input, and is off under `prefers-reduced-motion` (Requirements 4.9, 4.10).
- **Focus.** `focusPose` uses the center of the selected Part's bounding box, computed once per Part from its geometry and cached.
- **Disposal.** `dispose.ts` walks a group and disposes geometries, materials and textures. It runs when the Scene unmounts and on `pagehide`.

### UI (`ui/`)

The desktop interface has a top bar (Viewer_Mode segmented control, Connection_State chip, "Phone" button, "Show tips", "Reset all"), a left panel (Parts list, style controls, lighting, explode, motion sensitivity), a right-side Pairing_Panel card, a bottom-left tips card and a notice line. The panels sit in the left and right 320 px columns, so the center of the Scene stays clear at widths of 1024 and above. Below 1024 px the panels move into a single scrollable drawer that a button opens and closes (Requirement 17.6). Every control is a native `button`, `input[type=range]` or `select` with an accessible name. The selected Part, the Viewer_Mode and the Connection_State are exposed in an `aria-live="polite"` status text. Focus rings use a 2 px outline with a 3:1 contrast ratio. Text and control colors are chosen at a 4.5:1 contrast ratio or better against their backgrounds. `styles.css` disables CSS transitions under `prefers-reduced-motion: reduce`.

Phone notices on the desktop: while a phone is connected and no sample has arrived, a notice states that iPhone users must tap "Enable motion" and that motion needs HTTPS (Requirement 13.1). It is replaced by "Motion active" on the first sample. The motion state label comes from `motionLabel`.

## Data Models

```ts
// Persisted
interface SavedConfig { version: 1; parts: Record<PartId, PartStyle>; lighting: {...}; motionSensitivity: number; tips: { enabled: boolean; dismissed: boolean } }

// In memory, not persisted
interface UiState {
  connection: Connection; qrSvg: string | null; secondsLeft: number; error: string | null;
  zoom: number;                          // 0..100
  motion: FallbackState; rotation: Rotation;
  notice: { text: string; until: number } | null;
  tipsVisible: boolean; drawerOpen: boolean; phonePanelOpen: boolean;
  wire: string;                          // last wire mode sent successfully
}
```

Stored JSON (key `product-viewer.config`):

```json
{
  "version": 1,
  "parts": { "upper": { "color": "white", "material": "leather", "roughness": 0.45 }, "...": "..." },
  "lighting": { "preset": "studio", "intensity": 1, "angle": 45 },
  "motionSensitivity": 1,
  "tips": { "enabled": true, "dismissed": false }
}
```

Feedback messages are `FeedbackPayload` values from `@motionflow/core`: `haptic { pattern }` and `visual { effect }`, each with the phone's `deviceId`. The app sends no `audio` or `radar` messages.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Generated-input testing applies to the pure core: the config parser and printer, the reducer, the camera, rotation and explode math, the layout builders, the input router, the echo throttle and builders, the fallback and tip logic, and the countdown. It does not apply to the three.js scene, the React panels, the CSS or the `phone-link.ts` shell. Those use example tests with fakes (see Testing Strategy).

**Reflection on the prework.** The prework listed these testable criteria: config round trip (7.8, 7.9), config validity (7.3 to 7.6, 7.10, 9.4), state validity (6.6, 10.4 to 10.8, 14.10), part isolation and reset (3.7, 6.7, 6.8, 10.7, 11.10), zoom mapping (4.4, 4.5, 9.6), camera limits and orbit (4.2, 4.3, 8.7, 9.5, 9.11), rotation (9.2, 9.3, 9.9, 9.10, 13.4, 13.7, 14.7), part cycling (11.11), layout validity (8.2, 8.3, 9.1, 10.1, 11.1 to 11.5, 11.7, 11.12), input sanitizing (1.5, 8.10, 10.10, 14.1 to 14.6), explode (11.9, 11.13), echo throttle (12.1, 12.2, 12.4, 14.9), echo content (11.6, 12.3, 12.5), wire planning (8.5, 8.6, 11.8, 15.3), fallback (13.3, 13.5, 13.6), coalescing (14.8), tips (16.5, 16.6, 16.8), rig (2.5 to 2.7) and the countdown (1.2). Reflection merged several: 7.10 and 7.3 to 7.6 became one parser property. 9.11 and 4.2 and 4.3 became one camera property. 6.6 and 10.8 joined 14.10 in the state-validity property, because all three say "after any action the state is in range". 12.1, 12.2 and 14.9 became one throttle property. 11.8 joined the wire property because it says selection does not change the mode outside Inspect. 8.7 joined the orbit property because a mode change clears held sticks in the same function. Criteria 7.1 (debounce), 8.1, 8.4, 8.8 (fake host scenarios) and 12.6 are examples, not properties. The result is the 19 properties below.

### Property 1: Config round trip

For any valid Saved_Configuration, `parseConfig(printConfig(c))` is deeply equal to `c`.

**Validates: Requirements 7.8, 7.9**

### Property 2: Config parse always yields a valid configuration

For any text of any content (including `null`, invalid JSON, wrong types, unknown fields, out-of-grid numbers, disallowed materials and out-of-range roughness), `parseConfig` does not throw and returns a Saved_Configuration in which every Part_Style is valid for its Part, `intensity`, `angle` and `motionSensitivity` are on their grids and in range, and no field outside the schema is present. For any such text where only one Part entry is invalid, every other Part keeps its stored valid value.

**Validates: Requirements 7.3, 7.4, 7.5, 7.6, 7.10, 9.4**

### Property 3: State validity under any action sequence

For any sequence of actions and raw phone inputs routed through `routeInput` and `reduce` (including NaN, Infinity, out-of-range numbers and unknown keys), every Part_Style stays valid for its Part, Light_Intensity is within 0 to 2 on its 0.1 grid, Light_Angle is within 0 to 345 on its 15 degree grid, Explode_Factor is within 0 to 1 on its 0.05 grid, and after an accepted material change the Roughness lies inside the Part's allowed range.

**Validates: Requirements 6.6, 10.4, 10.6, 10.8, 14.10**

### Property 4: Part isolation, rejection and reset

For any state and any `setStyle` action, the Part_Style of every Part other than the selected Part is unchanged. For any `setStyle` action with no selected Part, or with a disallowed material, the state is unchanged and `rejected` names the reason. For any state, `resetPart` restores the default Part_Style of the selected Part and leaves the others unchanged, and `resetAll` returns styles, lighting and Explode_Factor to the defaults.

**Validates: Requirements 3.7, 6.7, 6.8, 10.7, 11.10**

### Property 5: Zoom mapping

For any whole Zoom_Value from 0 to 100, `zoomToDistance(z) = 8 - 6 * z / 100` and `distanceToZoom(zoomToDistance(z)) = z`. For any real number `v` (including values outside 0 to 100 and non-finite values), the slider result is a whole number from 0 to 100.

**Validates: Requirements 4.4, 4.5, 9.6**

### Property 6: Camera and held-stick invariants

For any starting pose, any sequence of joystick values with `x` and `y` of any magnitude (including NaN) and any `dt` from 0 to 0.1, after every `stepOrbit` the polar angle is within 10 to 100 degrees, the distance is within 2 to 8, the azimuth is within [0, 360), and the azimuth change in one step is at most `90 * dt` degrees. A stick of `(0, 0)` leaves the pose unchanged. For any sequence that includes a mode change or a disconnect, the held sticks are `(0, 0)` after that event.

**Validates: Requirements 4.2, 4.3, 8.7, 9.5, 9.11, 15.2**

### Property 7: Product rotation

For any sequence of gyroscope samples (any magnitude, including NaN and Infinity), any gaps (including negative and greater than 0.15 s), any touch-stick values and any sensitivity from 0.25 to 2.0, `productAngles` has a pitch within -45 to 45 and a yaw within [0, 360), a gap above 0.15 s changes the rotation by exactly as much as a gap of 0.15 s, and a sample with a negative `y` rate above the dead zone gives a positive yaw change (clockwise). For any state, `center` makes the motion offset 0 and does not change the manual offset, and a gyroscope sample is ignored by the router when the wire mode is not `explore` or `explore.touch`.

**Validates: Requirements 9.2, 9.3, 9.9, 9.10, 13.4, 13.7, 14.7**

### Property 8: Part cycling

For any selected Part, `cyclePart(1)` applied 7 times returns to that Part, `cyclePart(-1)` after `cyclePart(1)` returns to the original Part, and `cyclePart(1)` from `outsole` gives `upper` while `cyclePart(-1)` from `upper` gives `outsole`.

**Validates: Requirements 11.11**

### Property 9: Layouts are valid and match the metadata

For any Part_Metadata (any non-empty subset of the five materials, any roughness range inside 0 to 1, any display name of 1 to 24 characters), `buildInspect(meta)` has at most 16 Components, every rectangle inside 0..1, no two rectangles overlapping, every button label at most 32 characters and every key label at most 8 characters, and its Mode_Switcher is at least 0.9 wide and 0.1 high. It contains a `material.pick` keypad if and only if the metadata allows more than one material, and then the keys equal the allowed set exactly. It contains a `rough` slider if and only if the range width is above 0, and then the slider's `min` and `max` equal the range. The same checks hold for `buildExplore(false)`, `buildExplore(true)`, `buildCustomize()` and `buildInspect(null)`, and for every Layout in `allWireLayouts()`.

**Validates: Requirements 8.2, 8.3, 9.1, 10.1, 11.1, 11.2, 11.3, 11.4, 11.5, 11.7, 11.12**

### Property 10: Input sanitizing and filtering

For any raw input (random name, payload of any JSON shape, timestamp of any type, any device id) and any wire Layout, `routeInput` does not throw, returns `discard` when the device id differs from the connected device or the name is not an input name of the active Layout or a keypad key id is not in the Component, and otherwise returns values in range: joystick axes in -1 to 1 and finite, slider values within `min` and `max` and on the step grid, and gyroscope axes finite. For any sequence of slider inputs for one Component, the value the reducer holds after the sequence equals the last accepted value.

**Validates: Requirements 1.5, 8.10, 10.10, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6**

### Property 11: Explode animation and round trip

For any Part and any Explode_Factor from 0 to 1, `explodedOffset` has length equal to the factor, points along the Part's unit direction, and equals `[0, 0, 0]` at factor 0. For any target from 0 to 1 and any sequence of `dt` values that sums to at least 0.4 s, `easeToward` ends within 0.01 of the target without overshoot, and after any sequence of targets that ends at 0 and enough time, every Part offset is `[0, 0, 0]`.

**Validates: Requirements 11.9, 11.13**

### Property 12: Echo throttle

For any sequence of offers (kind, payload, time) with non-decreasing times and any times at which `due` is called, no two emissions of the same kind are closer than 250 ms (100 ms for `haptic`), no kind emits more than 4 messages in any window of 1 s (more than 10 for `haptic`), every emitted payload is the latest one offered for its kind at its emission time, and after the last offer the latest payload is emitted by the first `due` call at or after `lastEmit + gap`.

**Validates: Requirements 12.1, 12.2, 12.4, 14.9**

### Property 13: Echo content

For any state change, any Part, any color, any display name and any description, every Echo message has `text` of 1 to 64 characters and `durationMs` an integer from 50 to 5000, a color Echo contains a `pulse` whose color equals the swatch hex and whose duration is 400 ms and a `text` that names the Part and the color, and a Part-selection Echo in Inspect contains the display name and at most the first 56 characters of the description plus one haptic of 30 ms. Each message also parses with `FeedbackPayloadSchema` once a `deviceId` is added.

**Validates: Requirements 11.6, 12.3, 12.5**

### Property 14: Wire planning

For any Viewer_Mode, selection and fallback flag, `planWire` returns the wire mode of the table, and the result is registered in `WIRE_MODES`. For any sequence of selection changes while the Viewer_Mode is `explore` or `customize`, the planned wire mode and the Viewer_Mode do not change. For any sequence of user mode changes, disconnects and reconnects, the Viewer_Mode after the sequence equals the last mode set by a user action.

**Validates: Requirements 8.5, 8.6, 11.1, 11.8, 15.3**

### Property 15: Touch fallback

For any sequence of events (connect, disconnect, mode change, sample, tick) with non-decreasing times, `active` is true after an event if and only if the phone is connected, the Viewer_Mode is `explore`, no sample arrived since the later of the connect time and the time `explore` was entered, and at least 5000 ms have passed since that moment at the latest tick. A sample clears `active` at once.

**Validates: Requirements 13.3, 13.5, 13.6**

### Property 16: Frame coalescing

For any batch of inputs and any continuous/discrete classification, `coalesceFrame` returns exactly one entry for each continuous name (the last one in the batch), returns every discrete entry exactly once in arrival order, and drops nothing else.

**Validates: Requirements 14.8**

### Property 17: Phone tips

For any sequence of connects and mode entries with tips enabled, a tip is returned for a mode at most once per connection, the switcher tip is returned once per connection, and with tips disabled no tip is ever returned. Every tip text has at most 64 characters.

**Validates: Requirements 16.5, 16.6, 16.8**

### Property 18: Lighting rig

For any preset, any Light_Intensity from 0 to 2 and any Light_Angle, `rigSpec` returns key, fill and rim intensities equal to their base values times the Light_Intensity, a key azimuth equal to the angle, and colors that depend only on the preset.

**Validates: Requirements 2.5, 2.6, 2.7**

### Property 19: Pairing countdown

For any expiry time and any current time, `secondsLeft(expiresAt, now)` equals `ceil((expiresAt - now) / 1000)` limited to 0 or more, never increases as `now` increases, and is a whole number.

**Validates: Requirements 1.2**

## Error Handling

| Boundary or failure | Handling | Requirements |
| --- | --- | --- |
| `start()` throws or rejects, or the SDK emits `error` | Connection `error`, QR hidden, message states the reason, "Try again" button calls `retry()`: stop the old host, call `start()` once, clear the error. | 1.6, 1.7, 15.5 |
| `refreshPairing()` fails | Same as a start failure. | 1.3 |
| Input from another device, or no phone connected | Dropped in the router before parsing. | 1.5, 14.6 |
| Name not in the active Layout, or keypad key not defined | Dropped. | 8.10, 14.5 |
| Non-finite joystick or gyroscope axis | Replaced by 0. | 14.2 |
| Non-finite slider value | Input dropped. | 14.2 |
| Out-of-range joystick or slider value | Clamped and, for sliders, rounded to the step. | 14.3, 14.4 |
| Gap between gyroscope samples above 0.15 s | Treated as 0.15 s. | 14.7 |
| Layout fails `layoutProblems` or the SDK rejects it | Not registered. `planWire` falls back to the base mode. | 8.2, 8.8 |
| `setMode` throws | Previous wire mode and Viewer_Mode kept. Notice "Phone mode could not change" for 3000 ms. | 8.8 |
| `feedback` throws | That message is discarded. The next one is sent normally. | 12.7 |
| Stored config missing, invalid JSON or invalid fields | Defaults, or per-field and per-Part defaults. No dialog. | 7.4 to 7.6 |
| `localStorage` unavailable or `setItem` throws | State stays in memory. The app keeps running. | 7.7 |
| WebGL unavailable or Scene fails | "WebGL is required" message. Pairing_Panel stays usable. | 2.10 |
| Focus requested with no selection | Camera unchanged. Notice "Select a part first" for 2000 ms. | 4.8 |
| "Center" before any motion sample | Rotation unchanged. Echo "No motion yet". | 9.10 |
| Input queue longer than 256 (tab hidden) | Oldest entries discarded. | 14.8 |
| Phone disconnects | Held sticks cleared, state kept, new QR within 2 s. | 15.1, 15.2 |
| Secrets | The Pairing_URL, pairing token, host credential and reconnect secret are never logged, stored or rendered as text. `LinkState` and `SavedConfig` have no field for them. Error text comes from the SDK's `Error.message`, which carries no secret. | 1.8, 7.11 |

## Boundary rules

- The app imports only `@motionflow/core`, `@motionflow/core/qr`, `react`, `react-dom`, `three`, `@react-three/fiber` and `zod`. It does not import from another workspace's `src`, from `apps/*`, or from `@motionflow/protocol` (Requirement 18.1, 18.2).
- `Layout` and `FeedbackPayload` types come from `@motionflow/core`. The app computes input names itself (`inputNamesOfLayout`) because `inputNamesOf` lives in the protocol package.
- Product, sneaker and configurator terms stay inside `apps/midnight-wrap` (Requirement 18.4). The forbidden-term lint (`haunted`, `ghost`, `horror`, `spooky`, `monster`, `survival`) covers only the framework workspaces, and the new app contains none of them.
- `package.json` has `"exports": {}` and the dependency list above. No `@react-three/drei` (Requirements 18.5, 18.6, 18.8).
- Required checks after implementation: `pnpm lint`, `pnpm typecheck` and `pnpm test` exit 0 (Requirement 18.9).

## Testing Strategy

Generated-input tests cover the pure core over many generated inputs. Example tests cover scenarios, the link with a fake host, and the UI. Both are needed. The scene and the CSS have no automated visual test.

### Rules for every test

- Time moves only through injected `now` values, `dt` arguments or Vitest fake timers. No sleeps and no polling on wall-clock time.
- Randomness comes from fast-check values. The core takes no random source, because nothing in it needs one.
- `pnpm test` runs `vitest run` and exits 0 with no skipped tests.

### Generated-input tests (fast-check)

- Library: `fast-check` 3.23.1, already a root dev dependency. Nothing is written from scratch.
- Location: `tests/properties/product-*.property.test.ts`, importing from `../../apps/midnight-wrap/src/core/...`, as the other property tests do.
- Iterations: `vitest.setup.ts` sets `numRuns: 100` globally. No property lowers it. Properties 3, 10 and 12 may raise it to 200.
- Each property is one `fc.assert(fc.property(...))` test with `// Feature: product-viewer-configurator, Property N: <title>` and a `**Validates: Requirements ...**` line, using the title text from the Correctness Properties section.

| Property | File | Generators |
| --- | --- | --- |
| 1 Config round trip | `product-config-roundtrip.property.test.ts` | `fc.record` built from the catalog: any Part with an allowed material and an on-grid roughness inside its range, all presets, on-grid numbers |
| 2 Config parse | `product-config-parse.property.test.ts` | `fc.string()`, `fc.json()`, valid configs with random fields corrupted, unknown keys added, disallowed materials, out-of-range numbers |
| 3 State validity | `product-state-valid.property.test.ts` | action lists plus raw inputs from `fc.anything()` and special numbers, routed through `routeInput` and `reduce` |
| 4 Part isolation | `product-state-parts.property.test.ts` | random states, selections (including none), style patches |
| 5 Zoom mapping | `product-zoom.property.test.ts` | integers 0 to 100, `fc.double` with specials |
| 6 Camera invariants | `product-camera.property.test.ts` | poses, stick values with NaN and large magnitudes, `dt` in [0, 0.1], event lists with mode changes |
| 7 Product rotation | `product-rotation.property.test.ts` | sample lists, gaps (negative, large), sensitivities from the 0.25 grid, wire modes |
| 8 Part cycling | `product-cycle.property.test.ts` | `fc.constantFrom(...PART_IDS)` |
| 9 Layouts | `product-layouts.property.test.ts` | generated `PartMetadata` (material subsets, ranges, names). Also loops over `allWireLayouts()`. |
| 10 Input sanitizing | `product-router.property.test.ts` | `fc.anything()` payloads, random names mixed with real input names, foreign device ids, slider sequences |
| 11 Explode | `product-explode.property.test.ts` | Parts, factors, `dt` lists, target lists ending in 0 |
| 12 Echo throttle | `product-throttle.property.test.ts` | offer lists with non-decreasing times and kinds, `due` times |
| 13 Echo content | `product-echo.property.test.ts` | states, Parts, colors, names of 1 to 24 characters, descriptions of 0 to 120 characters |
| 14 Wire planning | `product-wire.property.test.ts` | event lists of user mode changes, selections, disconnects |
| 15 Touch fallback | `product-fallback.property.test.ts` | event lists with times and a reference model that re-implements the rule |
| 16 Frame coalescing | `product-coalesce.property.test.ts` | batches with repeated names |
| 17 Phone tips | `product-tips.property.test.ts` | connect and mode-entry sequences, enabled flag |
| 18 Lighting rig | `product-rig.property.test.ts` | presets, intensity grid, angle grid |
| 19 Countdown | `product-countdown.property.test.ts` | expiry and now values |

### Unit and example tests

Stored next to the code under test as `*.test.ts` and `*.test.tsx`:

- `core/catalog.test.ts`: seven Parts, ids, names at most 24 characters, descriptions at most 120, outsole allows only `rubber`, laces allow only `mesh` and `rubber`, every default style is allowed and in range, explode directions are unit and pairwise distinct (Requirements 3.1, 3.3 to 3.6).
- `core/layouts.test.ts`: exact component counts and key counts for each Layout (Requirement 10.1 and 11.2), Mode_Switcher key labels, `registerAll` rejecting a bad Layout without throwing.
- `core/state.test.ts`: reset-all keeps the Viewer_Mode, last write wins, rejection reasons.
- `core/rotation.test.ts`: the sign table (clockwise sample, top-up sample), dead zone at exactly 0.6, "Center" before a sample.
- `core/config.test.ts`: the key list of printed text has no secret field (Requirement 7.11), debounce coalescing with an injected clock (Requirement 7.1).
- `link/phone-link.test.ts` (fake host, fake timers): `start()` called once; QR after resolve; countdown and refresh; connect, disconnect and new QR; second device ignored; a throwing `setMode` keeps the previous mode and shows the notice; a throwing `feedback` does not stop the next message; join sends the current wire mode and the selection Echo; a Viewer_Mode switch calls `setMode` and never creates a new host or calls `start()` again (Requirement 19.5); registered modes include all 12 wire names; `setLayout` is never called; secrets absent from `console` output, `LinkState` and storage (Requirement 1.8); malformed, out-of-range and foreign-device inputs leave the state valid (Requirement 19.4).
- `ui/*.test.tsx` (`renderToStaticMarkup`): disabled style controls with "Select a part to edit it", only allowed presets enabled for the selected Part, accessible names, the motion notice text, the tips card limits and "Got it" persistence, the WebGL message.

Integration (`tests/integration/product-layouts.test.ts`): every Layout from `allWireLayouts()` passes `parseLayout` from `packages/protocol`, and every input name from `inputNamesOf` equals the app's `inputNamesOfLayout`. A second test connects the real host SDK to the controller client through `FakeNetwork`, registers the 12 modes, calls `setMode` several times, and checks that inputs sent after each switch are tagged with the mode name, that an input tagged with an old mode is dropped, and that a keypad press on `mode.pick` reaches the handler. This confirms the findings about mode tagging that decision D5 depends on, and that no Controller_App change is needed.

### Not covered by automated tests

The 3D appearance, lighting quality, shadow softness, camera feel, the CSS look and the motion sensors on real hardware. `docs/smoke-test.md` gets a short checklist: pair, enable motion on an iPhone, turn the phone to rotate, orbit, zoom, switch modes, select a part on the desktop, customize from the phone, explode and reset, deny motion to reach the touch fallback, disconnect and reconnect, reload to check the saved design, and reduced motion.
