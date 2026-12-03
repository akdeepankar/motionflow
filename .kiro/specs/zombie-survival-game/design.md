# Design Document

## Overview

This design completes the Phase 5 demo in `apps/haunted-survival` as a zombie attack game played with a phone. It keeps the existing structure (pure `game/logic.ts`, `session.ts`, `phone.ts`, `layouts.ts`, `settings.ts`, `Scene.tsx`, `Ui.tsx`, `audio.ts`) and changes it where the requirements demand. The folder name and the settings storage key stay unchanged. Only player-facing text changes to the zombie theme.

No change is needed in `packages/*`, `services/relay`, `controller` or `demo`. Section "Controller_App and generic changes" explains why.

### Research findings that shape the design

All findings come from the repository, not from external sources.

- **Layout rules.** `LayoutSchema` (`packages/protocol/src/layout.ts`) allows 1 to 16 Components, unique ids, and rectangles inside 0..1. It does not check overlap. A `button` whose id is not `button.fire` emits `<id>.down` and `<id>.up`. A `button` with id `button.fire` emits only `button.fire` on press. Motion Components have no rectangle.
- **Host SDK.** `registerMode` validates and stores a Layout. `setMode(name)` broadcasts it. `setLayout(layout)` broadcasts an unnamed Layout and sets `activeMode` to `null`. A joining device receives the current view automatically. Inputs are accepted only when their `mode` tag equals the active mode, and untagged inputs only while no mode is active (`host-session.ts`). Inputs are also checked against the active Layout, so a malformed gyroscope or joystick payload never reaches the app.
- **Controller_App.** `useControllerClient.ts` starts one sampler per `motion` Component of the active Layout. The Calibrate button appears only while a `tilt` motion Component is active, and it only changes the phone-side zero reference. It sends nothing to the host.
- **Sensors.** Tilt is `{ pitch, roll }` with pitch from `beta` in [-90, 90] and roll from `gamma`. Gyroscope is `{ x, y, z }` in degrees per second (`x` = beta rate, `y` = gamma rate, `z` = alpha rate). The motion permission prompt covers both sources.
- **Radar.** `radarPoints(origin, targets, { range, heading, maxPoints })` already returns angle `(bearing - heading) mod 360`, distance divided by range, nearest first, capped at 64. It throws `MotionError` for non-finite input.
- **Missing file.** `main.tsx` imports `./styles.css`, but no CSS file exists in `apps/haunted-survival` at design time. The design treats `styles.css` as a file to author (see "Visual and UI design").

### Key design decisions

| # | Decision | Reason |
| --- | --- | --- |
| D1 | Look uses the **gyroscope** Motion_Source. A low-rate **tilt** Component is added in the `lobby` Layout only, to detect "Upright". | Requirement 3.9 is rate based. A rate integrates to an unbounded yaw. Absolute tilt cannot give yaw without a compass and is unstable near upright (see "Motion_Source decision"). |
| D2 | `paused` becomes part of `GameState`, set through `setPaused`. `step`, `fire`, `reload` and `look` return without change while it is set. | Property 13 needs the rules to be inert while paused, and Requirement 6.6 puts the rule in Game_Rules. |
| D3 | The phone feedback for one frame is chosen by a pure function `planFeedback(events, settings)`. Game_Session flushes it once per `update`. | Property 10 needs "one haptic per frame" to be testable without a host. |
| D4 | The Look_Joystick variant is a Layout set with `setLayout`, not a fourth registered mode. | Requirement 2.1 says exactly three modes are registered. `setLayout` also leaves `activeMode` null so untagged stick inputs are accepted. |
| D5 | START and PLAY AGAIN are buttons with ids `start` and `again` (inputs `start.down`, `again.down`). Fire is only `button.fire`. | A Fire press can no longer restart a run, so the 1.2 s delay only guards the PLAY AGAIN press. |
| D6 | App tests that need the real `LayoutSchema` live in `tests/integration`. App unit tests use the app's own geometry checker. | The app must not declare `@motionflow/protocol` (Requirement 16.7). |
| D7 | The Radar and the HUD radar both come from `radarUpdate(state)`, which calls `radarPoints`. The HUD redraws it every animation frame, not every 100 ms. | Requirement 11.10 asks for a refresh at least once per rendered frame. |

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Phone (Controller_App, unchanged)"]
    L[Layout renderer]
    S[Samplers: gyroscope, tilt]
  end
  subgraph Desktop["apps/haunted-survival"]
    PL[Phone_Link phone.ts]
    GS[Game_Session session.ts]
    GR[Game_Rules game/logic.ts]
    FB[planFeedback feedback.ts]
    RD[radarUpdate radar.ts]
    ST[Settings settings.ts]
    UI[HUD and overlays Ui.tsx]
    SC[Scene.tsx three.js]
    AU[Sfx audio.ts]
  end
  Phone <-- relay --> PL
  PL -- sanitized input --> GS
  GS -- step, fire, reload, look --> GR
  GR -- events --> GS
  GS --> FB
  GS --> RD
  FB --> PL
  RD --> PL
  GS --> ST
  GS --> AU
  GS --> UI
  GS --> SC
```

Dependency direction: `game/logic.ts` imports nothing from the app. `feedback.ts` and `radar.ts` import `game/logic.ts` types and `@motionflow/core` types or `radarPoints`. `phone.ts` imports `@motionflow/core`, `zod` and `layouts.ts`. `session.ts` imports the rest. React files import `session.ts`.

### Phase and pause model

```mermaid
stateDiagram-v2
  [*] --> lobby
  lobby --> playing: start.down, Enter, desktop button
  playing --> over: health reaches 0
  over --> playing: again.down or Enter, 1.2 s or more after over
  state playing {
    [*] --> running
    running --> paused: Escape or P, or phone disconnect
    paused --> running: Resume and no phone reason, or phone reconnects and no player reason
  }
```

`paused` is the OR of two reasons held by Game_Session: `byPlayer` and `byPhone`. `byPhone` is true only while the Phase is `playing`, a phone had connected before (`everConnected`) and none is connected now. Game_Session copies the OR into `GameState.paused` with `setPaused` at the start of every `update` and after every reason change.

## Components and Interfaces

### Game_Rules (`game/logic.ts`)

The module stays pure. Every function that needs time takes `dt`. Every function that needs chance takes `random`. No `Date`, no `Math.random`, no timers, no DOM. The table lists what changes.

| Function or value | Change | Requirements |
| --- | --- | --- |
| `GameState` | Add `paused: boolean`. `createGame` sets `false`. | 6.6, 14.3 |
| `setPaused(state, paused)` | New. Sets the flag. | 14.2, 14.3 |
| `look(state, dyaw, dpitch)` | Return early when `paused`. Keeps per-value finite check, wrap to [0, 360), pitch clamp to [-35, 35]. | 3.5, 3.6, 3.7, 3.11 |
| `recenter(state)` | New. `pitch = 0`, yaw unchanged. | 4.3 |
| `fire`, `reload` | Return `[]` when `paused`. Otherwise unchanged. | 6.6 to 6.10 |
| `step` | Return `[]` without touching the state when `paused`. Attack timer reset, separation clamp and helpers below. | 7, 8, 14.3 |
| `bruteChance(wave)` | New, exported. `0` for waves 1 and 2, else `min(0.4, 0.15 + 0.03 * (wave - 3))`. `spawnZombie` calls it. | 7.3, 7.4 |
| `baseSpeed(kind, wave)` | New, exported. Walker `min(3.2, 1.1 + 0.12 * wave)`, brute `min(2, 0.8 + 0.08 * wave)`. A spawned zombie's speed is `min(max, base + jitter)` with jitter from the random source (walker up to 0.5, brute up to 0.2). | 10.6 |
| `spawnDelay(wave)` | New, exported. `max(0.35, 1.6 - 0.1 * wave)`. The next spawn waits `spawnDelay(wave) * (0.6 + random() * 0.8)`. | 10.7 |
| `CONFIG` | Add `spawnRing: { min: 30, max: 34 }`, `firstAttackDelay: 0.5`, `attackInterval: 1`, `attackEpsilon: 1e-6`, `maxWalkerSpeed: 3.2`. `spawnRadius` is replaced by `spawnRing.min`. | 7.1, 8.1, 8.2, 10.6 |

Behavior changes inside `step`:

1. **Spawn.** The bearing is `random() * 2 * PI`, so every bearing in [0, 360) is reachable. The distance is `spawnRing.min + random() * (spawnRing.max - spawnRing.min)`, which is in [30, 34). Spawning needs fewer than `maxAlive` (12) living zombies. The spawn timer keeps counting while the cap blocks a spawn, so spawning resumes on the next step after a kill.
2. **Attack timer.** A zombie is in range when `hypot(x, y) <= attackRange + attackEpsilon`. While in range, `attackIn -= dt`. At or below 0 the attack applies, and `attackIn += attackInterval` (the overshoot carries, so attacks stay 1.0 s apart on average). While out of range, `attackIn = firstAttackDelay`. This is new: the current code never resets the timer (Requirement 8.3).
3. **Movement.** A living zombie out of range moves by `min(speed * dt, dist - attackRange)` toward the origin, so it never ends closer than `attackRange`.
4. **Separation.** The pairwise push runs up to 4 passes. After each pass, any zombie with `hypot < attackRange` is moved radially out to `attackRange`. This fixes the current code, where a push can move a zombie closer than the attack range (Requirement 7.7). Requirement 7.8 (overlap resolved in the same step) holds whenever a non-overlapping arrangement exists outside the ring. It cannot hold when more zombies than fit around the ring crowd the attack range. The cap of 12 living zombies keeps this rare. The attack-range invariant always holds. Requirement 7.8 is checked by example tests with feasible layouts only.
5. **Removal.** Dying zombies count down `deathTime` (0.9 s) and are removed at 0. They do not move, attack or separate.
6. **End.** After all updates, `health <= 0` sets `phase = "over"` and emits `over`. `step` returns `[]` when the Phase is not `playing`.

Unchanged: `startGame` (resets everything, keeps yaw, sets pitch to 0), `waveSize`, `fire` selection and scoring, the reload timing, `radarTargets`, `wrapDegrees`, `angleDiff`.

### Radar helpers (`radar.ts`, new)

```ts
/** Radar points for the phone and the HUD: the one place that calls radarPoints. */
export function radarUpdate(state: Pick<GameState, "zombies" | "yaw">): RadarPoint[];

/** Fires at most once per period of accumulated time. Pure state in a closure. */
export function createRadarTimer(periodS?: number): { tick(dt: number): boolean; reset(): void };
```

`radarUpdate` calls `radarPoints({ x: 0, y: 0 }, radarTargets(state), { range: CONFIG.radarRange, heading: state.yaw })`. The default `maxPoints` is 64 and the points are nearest first, which gives Requirements 11.3 to 11.7. `createRadarTimer` adds `dt` and returns `true` when the sum reaches 0.1 s, then resets the sum to 0. Because Game_Session caps `dt` at 0.05, consecutive updates are at least 0.1 s and less than 0.15 s apart (Requirement 11.1). The timer is only ticked while the Phase is `playing`, the Game is not Paused and a phone is connected, and it resets when the Phase leaves `playing`.

### Feedback planning (`feedback.ts`, new)

```ts
export type HapticKind = "over" | "hurt" | "kill" | "hit" | "shot" | "wave";
/** Highest priority first. `wave` is last (see decision note). */
export const HAPTIC_PRIORITY: readonly HapticKind[] = ["over", "hurt", "kill", "hit", "shot", "wave"];
export const HAPTIC_PATTERNS: Record<HapticKind, number[]>;
//  shot [18] (18 ms), hit [35], kill [25, 40, 25] (90 ms), hurt [150], wave [80], over [300, 100, 300] (700 ms)

export interface FeedbackSettings { haptics: boolean; sound: boolean; reducedEffects: boolean }

/** Messages for one frame. No `deviceId`: Phone_Link adds it. At most one haptic message. */
export function planFeedback(events: readonly GameEvent[], settings: FeedbackSettings): FeedbackPayload[];
```

Rules in `planFeedback`:

- The haptic message is the pattern of the highest-priority kind present in `events`. No haptic message when `settings.haptics` is false.
- `hurt` adds a visual `flash` (`#ff0000`, 250 ms) unless `reducedEffects` is on.
- `wave` adds a visual `text` effect (`WAVE n`, 1200 ms) and an audio message (660 Hz, 200 ms, volume 0.4). The text effect is not a flash, so it stays under Reduced_Effects.
- `over` adds a visual `text` effect (`GAME OVER`, 1500 ms) and an audio message (110 Hz, 800 ms, volume 0.5).
- Audio messages are omitted when `settings.sound` is false.
- Pattern totals meet Requirement 12: shot 18 ms (1 to 50), kill 90 ms (51 to 200, different from shot), over 700 ms (500 to 1000), damage flash 250 ms (100 to 500).

Decision note: Requirement 12.4 asks for a haptic at wave start, but Requirement 12.6 does not place it in the priority list. The design appends `wave` as the lowest priority, so a wave start that shares a frame with any listed event gets no extra haptic. This keeps "exactly one haptic per frame" true.

### Phone_Link (`phone.ts`)

```ts
export interface PhoneDeps { createHost: () => Motion; qrSvg: (text: string) => string; now: () => number }

export type LinkStatus = "starting" | "waiting" | "connected" | "error";
export interface LinkState {
  status: LinkStatus;
  qrSvg: string | null;          // pairingUrl is no longer stored (it is a secret-bearing URL)
  secondsLeft: number;
  error: string | null;
  motionLive: boolean;           // any gyroscope or tilt sample since connect
  everConnected: boolean;
  upright: boolean;              // latest tilt sample is within 30 degrees of vertical
}

export interface PhoneHandlers {
  onChange(state: LinkState): void;
  onLook(rate: { beta: number; gamma: number }, seconds: number): void;
  onTilt(tilt: { pitch: number; roll: number }): void;
  onStick(stick: { x: number; y: number }): void;
  onFire(): void; onStart(): void; onAgain(): void; onReload(): void; onRecenter(): void;
}

export function createPhoneLink(deps: PhoneDeps, handlers: PhoneHandlers): PhoneLink;
```

`PhoneLink` keeps its current methods (`start`, `retry`, `stop`, `connected`, `sendRadar`) and changes these:

- **View control.** `setView(view: { mode: ModeName } | { layout: Layout })`. A mode view calls `host.setMode`. A layout view calls `host.setLayout`. The wanted view is remembered. On `device.connected` the link calls the wanted view again, so Requirement 2.2 holds even without the SDK's own join delivery. A view that failed validation or was rejected at registration is never sent, and the previous view stays (Requirement 2.12).
- **Sending feedback.** `send(messages: FeedbackPayload[])` adds the connected `deviceId` to each message and sends each inside its own `try`. A throw discards that message and the loop continues (Requirements 12.10, 12.11, 11.9). With no connected phone it sends nothing.
- **Input sanitizing.** Every handler reads the payload through a Zod schema with `.catch` defaults (below). Unknown fields are stripped. The `deviceId` is compared with the connected player before parsing.
- **Handlers.** `look` (gyroscope), `tilt`, `stick`, `button.fire`, `start.down`, `reload.down`, `recenter.down`, `again.down`, plus the existing `device.connected`, `device.disconnected`, `error`.
- **Link state.** `pairingUrl` is dropped from `LinkState`. The URL exists only inside the SDK and as the QR symbol (Requirement 17.7). The countdown uses `setInterval(tick, 1000)`, which Vitest fake timers drive.

Zod schemas at the trust boundary (`phone.ts`):

```ts
const finiteOr0 = z.number().finite().catch(0);       // missing, NaN, Infinity, wrong type -> 0
const GyroPayload = z.object({ x: finiteOr0, y: finiteOr0 }).catch({ x: 0, y: 0 });
const TiltPayload = z.object({ pitch: finiteOr0, roll: finiteOr0 }).catch({ pitch: 0, roll: 0 });
const StickPayload = z.object({ x: finiteOr0.pipe(z.number().min(-1).max(1)).catch(0), y: /* same */ }).catch({ x: 0, y: 0 });
```

Gap handling for gyroscope samples stays as today: `seconds = clamp(gap, 0, 0.15)`, where the gap is the difference of the phone timestamps, and the first sample after a connect has gap 0. The timestamp is also parsed as a finite number, and a bad one counts as gap 0. The dead zone (0.6 degrees per second) is applied in Game_Session, not in the link.

### Layouts (`layouts.ts`)

```ts
export const MODE_NAMES = ["lobby", "play", "over"] as const;
export const MODES: Record<ModeName, Layout>;
export const PLAY_LOOK: Layout;                                  // Look_Joystick variant
export function layoutProblems(layout: Layout): string[];        // [] when valid
export function registerModes(host: Pick<Motion, "registerMode">): { rejected: ModeName[] };
```

`layoutProblems` checks what `LayoutSchema` does not: at most 16 Components, every rectangle inside 0..1 on both axes (tolerance 1e-9), and no two rectangles sharing area greater than 0 (touching edges allowed). `registerModes` registers a mode only when `layoutProblems` is empty, and wraps `registerMode` in `try`, because the SDK throws `MotionError` for a Layout that fails `LayoutSchema`. Failures go in `rejected` and the mode is never passed to `setMode` (Requirement 2.12).

Component ids and inputs:

| Id | Type | Input name | Used in |
| --- | --- | --- | --- |
| `look` | motion, gyroscope, 25/s | `look` `{ x, y, z }` | all Layouts |
| `tilt` | motion, tilt, 5/s | `tilt` `{ pitch, roll }` | `lobby` only |
| `start` | button "START" | `start.down` | `lobby` |
| `again` | button "PLAY AGAIN" | `again.down` | `over` |
| `button.fire` | button "FIRE" | `button.fire` | `play`, `play-look` |
| `reload` | button "RELOAD" | `reload.down` | `play`, `play-look` |
| `recenter` | button "RECENTER" | `recenter.down` | `play`, `play-look` |
| `radar` | radar | feedback target | `play`, `play-look` |
| `stick` | joystick | `stick` `{ x, y }` | `play-look` |

Rectangles (fractions of Layout width and height):

| Layout | Component | x | y | width | height |
| --- | --- | --- | --- | --- | --- |
| `lobby` | `start` | 0.06 | 0.10 | 0.88 | 0.80 |
| `over` | `again` | 0.06 | 0.10 | 0.88 | 0.80 |
| `play` | `radar` | 0.20 | 0.02 | 0.60 | 0.36 |
| `play` | `recenter` | 0.04 | 0.41 | 0.44 | 0.13 |
| `play` | `reload` | 0.52 | 0.41 | 0.44 | 0.13 |
| `play` | `button.fire` | 0.05 | 0.57 | 0.90 | 0.41 |
| `play-look` | `radar` | 0.03 | 0.02 | 0.50 | 0.36 |
| `play-look` | `recenter` | 0.56 | 0.02 | 0.41 | 0.17 |
| `play-look` | `reload` | 0.56 | 0.21 | 0.41 | 0.17 |
| `play-look` | `stick` | 0.03 | 0.41 | 0.40 | 0.57 |
| `play-look` | `button.fire` | 0.46 | 0.41 | 0.51 | 0.57 |

Check against Requirement 2: START and PLAY AGAIN are at least 0.8 by 0.5 (2.4, 2.5). `play` Fire is at least 0.5 by 0.25 (2.7). Recenter and Reload are at least 0.25 by 0.1 (2.8). No two rectangles overlap and all lie within 0..1 (2.9). The largest Layout has 6 Components (2.10). The `play-look` variant contains Fire, Radar, Reload and the Look_Joystick, plus Recenter and the motion Component (5.5).

### Game_Session (`session.ts`)

```ts
export interface SessionDeps {
  createHost: () => Motion;
  qrSvg: (text: string) => string;
  random: () => number;
  now: () => number;
  sfx: Sfx;
  storage?: Pick<Storage, "getItem" | "setItem">;   // optional; defaults to localStorage when present
}
```

All five injected objects are required. `main.tsx` passes `Math.random`, `Date.now`, `createSfx()` and the real `createMotion` and `qrSvg`. The class uses no other clock or random source.

Public surface:

| Method | Behavior |
| --- | --- |
| `start()`, `stop()`, `retryLink()` | Delegate to Phone_Link. `start()` calls `host.start()` once. |
| `update(rawDt)` | `dt = clamp(rawDt, 0, 0.05)`. Decay effects. Recompute pause. Apply the Look_Joystick turn. Run `step`. Tick the radar timer and send the update. Evaluate the look fallback. Flush the frame's feedback. |
| `startRun()` | Lobby only. Starts a run. Bound to `start.down`, Enter and the desktop button. |
| `playAgain()` | Over only. Ignored until `now() - overAt >= 1200`. Bound to `again.down` and Enter. |
| `pressFire()` | Playing and not paused only. Calls `fire`. |
| `reloadNow()`, `recenter()` | Call the rules. `recenter` also sets the toast and the tilt neutral. |
| `lookRate(rate, seconds)` | Applies a gyroscope sample (below). |
| `setLookStick(x, y)` | Stores the stick value. |
| `lookPixels(dx, dy)` | Mouse look. Accepted in every Phase. |
| `togglePause()`, `resume()` | Player pause. `togglePause` works while `playing` or while paused by the player. |
| `noteInteraction()` | First click, key or touch: clears the sound hint and calls `sfx.unlock()`. |
| `updateSettings(patch)` | Normalizes, stores, and applies at once. |
| `snapshot()` | Plain object for React, polled at 10 Hz. |
| `radarDots()` | Current `radarUpdate(state)` mapped for drawing. Read every animation frame. |

Gyroscope handling (`lookRate`), applied only when the Phase is `playing`, the Game is not Paused, and the sample came from the connected phone (the link already filtered the device):

```
dead(v)  = |v| < 0.6 ? 0 : v                       // exactly 0.6 is applied
dyaw     = (invertYaw   ? +1 : -1) * dead(gamma) * seconds * sensitivity
dpitch   = (invertPitch ? +1 : -1) * dead(beta)  * seconds * sensitivity
look(state, dyaw, dpitch)
```

The signs match the existing code: turning the body clockwise is a negative rotation about the phone's long axis, and tilting the top up is a negative rotation about its short axis. The two axes are independent, so an inversion flag changes only its own axis.

Look_Joystick handling: `setLookStick` stores `(x, y)` in [-1, 1]. Each `update` applies `look(state, sx * x * dt * STICK_DEG_PER_S * sensitivity, sy * y * dt * STICK_DEG_PER_S * sensitivity)` with `STICK_DEG_PER_S = 90`, where `sx` and `sy` follow the invert flags (right and up are positive). The Controller client sends a final `(0, 0)` when the finger lifts, so release stops the turn on the next frame (Requirement 5.3). A phone disconnect, a Phase change or a return to the standard `play` Layout resets the stored stick to `(0, 0)`.

Look fallback (Requirements 5.1 and 5.4). Game_Session keeps `lastMotionAt` (injected clock) and `lookFallback`. A gyroscope or tilt sample sets `lastMotionAt = now()`. The value is also set to `now()` when the Phase becomes `playing` and when a phone connects. In `update`, when the Phase is `playing`, the game is not paused, a phone is connected, `lookFallback` is false and `now() - lastMotionAt >= 5000`, Game_Session sets `lookFallback = true` and calls `phone.setView({ layout: PLAY_LOOK })`. A gyroscope sample while `lookFallback` is true sets it to false and calls `phone.setView({ mode: "play" })` (well inside 1 s). Phase, score and health are not touched. A new run, `over` and a disconnect clear the flag. The decision sits in Game_Session because it needs the clock and the Phase. Phone_Link provides only the mechanism (`setView`).

Pause (Requirement 14). `byPlayer` toggles on Escape or P while the Phase is `playing` or `byPlayer` is set. `Resume` clears `byPlayer`. `byPhone` follows the link as defined in the pause model. `GameState.paused = byPlayer || byPhone`. While paused, `update` still decays visual effects but does not call `step` or send radar updates.

Run end (Requirements 9.7, 9.8, 14.6, 14.7). On the `over` event Game_Session records `overAt = now()`, plays the sound, sets the mode to `over`, and compares the final score with the stored best. A strictly greater score sets `newBest = true` and stores it. An equal or lower score leaves the stored best and `newBest` unchanged. The best score read for the comparison is the value stored before the run.

Frame feedback (Requirement 12). While handling events, Game_Session immediately updates local effects and desktop sound (each gated by the `sound` setting and `reducedEffects`), and pushes the events on a `frameEvents` list. `fire`, `reload` and `step` can all add events within one `update` cycle. At the end of `update` it calls `planFeedback(frameEvents, settings)`, sends the result with `phone.send`, and clears the list. Events produced by input handlers between two frames wait for the next `update`, so one frame can never send two haptic messages.

Desktop effects state (`fx`, read by the Scene and the HUD):

```ts
interface Fx {
  muzzle: number; recoil: number; hurt: number; hit: number; kill: number; headshot: boolean; shake: number;
  banner: { text: string; sub: string; left: number } | null;   // wave 2.4 s, cleared 2.6 s
  toast: { text: string; left: number } | null;                  // "View recentered", 1.0 s, restarts on repeat
  killFeed: { id: number; points: number; headshot: boolean; left: number }[];  // max 4, 3.0 s each
}
```

Under Reduced_Effects `shake` is not set, no full-screen flash class is applied, and the damage vignette peak is 0.35 instead of 0.85. The vignette decays at 1.6 per second, so it reaches 0 in under 1 s.

Recenter and the tilt neutral (Requirements 4.3, 4.5). `recenter()` calls the rules `recenter` (pitch 0, yaw kept), shows the toast, and then, if a tilt sample arrived within the last 1000 ms, stores it as `tiltNeutral`. `tiltOffset()` returns the latest tilt minus `tiltNeutral` and is 0 right after a Recenter. In the `play` Layout there is no tilt Component, so the gyroscope path never reads the neutral. The stored neutral exists only to satisfy Requirement 4.5 and costs about ten lines. A Recenter with no phone connected (button path) changes nothing, because the button input can only arrive from the connected phone; the desktop `C` key still works (Requirement 4.7 applies to the phone path).

Setup steps (Requirements 1.8 to 1.10). `snapshot().steps` is `{ scan, motion, upright, start }`. `scan` = phone connected. `motion` = a gyroscope or tilt sample arrived since connect. `upright` becomes true when a tilt sample has `pitch >= 60` (within 30 degrees of vertical, top up) and stays true until the phone disconnects. `start` = a `start.down` input arrived. The step marks update at the 10 Hz snapshot, inside the 500 ms limit.

### Settings (`settings.ts`)

```ts
const SettingsSchema = z.object({
  sensitivity: z.number().finite().min(0.3).max(3),
  invertYaw: z.boolean(),
  invertPitch: z.boolean(),
  sound: z.boolean().default(true),
  haptics: z.boolean().default(true),
  reducedEffects: z.boolean().default(false),
  best: z.number().int().min(0).max(1e9),
}).strict();

export function parseSettings(text: string | null | undefined): Settings;   // never throws, defaults on any failure
export function printSettings(settings: Settings): string;                 // JSON.stringify
export function normalizeSensitivity(value: number, previous: number): number;
```

- The three new fields use `.default(...)`, so a stored object from the current version still parses and keeps its best score.
- `loadSettings(storage)` calls `parseSettings(storage.getItem(KEY))`. Missing, invalid JSON or schema failures give `DEFAULT_SETTINGS` (sensitivity 1, no inversion, sound on, haptics on, Reduced_Effects off, best 0). No error is shown.
- `normalizeSensitivity` rounds to the nearest 0.1 and clamps to 0.3..3.0. A non-finite value keeps `previous`.
- `saveSettings` swallows storage errors. Game_Session keeps the settings in memory, so later changes still apply when the storage is unavailable or full (Requirement 15.8). `best` is clamped to 1e9 before saving so the stored value always passes the schema.

### Desktop UI (`App.tsx`, `Ui.tsx`, `audio.ts`)

- **`App.tsx`.** Keyboard map: Space or click fires, `R` reloads, `C` recenters, Enter starts or restarts, Escape or P toggles pause. Any first pointer, key or touch calls `session.noteInteraction()`. Pointer drag turns the view, and a drag shorter than 5 px counts as a click.
- **Overlays.** `PairingOverlay` (lobby and phone-disconnect pause), `PauseOverlay` (player pause, new), `GameOverOverlay`, `PlayHud`, `FxLayer`, `SoundHint`. The phone-disconnect pause shows the pairing overlay with a new QR code (Requirement 14.2). The player pause shows the pause overlay. When both reasons are set, the pairing overlay wins.
- **Radar.** `RadarCanvas` is a small component that draws `session.radarDots()` in a `requestAnimationFrame` loop, like `FxLayer`. It replaces the SVG radar fed by the 10 Hz snapshot.
- **Settings panel.** A shared `SettingsPanel` has the sensitivity slider (0.3 to 3.0, step 0.1), two flip switches, a sound switch, a haptics switch and a Reduced_Effects switch. It is used by the pairing and pause overlays.
- **`audio.ts`.** Unchanged. Game_Session gates calls with the `sound` setting, so the `Sfx` object stays a plain injected dependency.
- **Copy.** Title `ZOMBIE SURVIVAL` on the pairing screen, the game-over screen and `index.html` `<title>`. Pairing tagline: "Zombies are coming. Your phone is the gun: turn to look, tap to shoot, watch the radar." Game-over line: "The zombies overran you." The nearest-zombie and Wave texts already read as zombie copy.

### Controller_App and generic changes

No change is needed in `controller`, `packages/controller-ui`, `packages/sensors`, `packages/core`, `packages/protocol` or `services/relay`. The reasons:

- The Controller_App renders any Layout. START, PLAY AGAIN, Reload and Recenter are ordinary buttons, so they send `<id>.down` and `<id>.up` through the existing input bridge.
- The Look_Joystick is the existing `joystick` Component. Its release sends a final zero value.
- Layout geometry and labels are the only styling the game controls. Colors and effects on the phone come from the Controller_App and from visual Feedback_Messages.
- Overlap and count checks live in the app's `layoutProblems`. Adding an overlap rule to `LayoutSchema` would be a generic improvement, but it is not required and would risk existing Layouts, so it is out of scope.

**Recenter versus Calibrate.** They are separate actions.

| | Recenter (game) | Calibrate (Controller_App) |
| --- | --- | --- |
| Where | Button `recenter` in `play`, desktop key `C` | Button shown by the Controller_App while a `tilt` motion Component is active |
| Sent to the host | Yes, as `recenter.down` | No, it only moves the phone's tilt zero |
| Effect | Pitch to 0, yaw unchanged, tilt neutral stored | Tilt samples become relative to the calibrated pose |

The `play` Layout has no tilt Component, so the Controller_App hides Calibrate during play and the two never compete. The `lobby` Layout does have a tilt Component for the "hold upright" step, so Calibrate is visible there. A player who presses it while holding the phone upright makes later tilt samples read near 0, so the `upright` step could stay unmet. Mitigations: the step stays marked once met, it never blocks START, and the setup text tells the player to hold the phone upright before pressing START.

### Motion_Source decision

The requirements leave the choice between `tilt` and `gyroscope` open. Either must satisfy Look and Recenter.

| Criterion | Gyroscope (rotation rate) | Tilt (absolute pitch and roll) |
| --- | --- | --- |
| Unit in Requirement 3.9 | Degrees per second, used directly | Needs a conversion to a rate |
| Turning 360 degrees | Integrates to any yaw | `pitch` and `roll` have no heading, so yaw would be "lean to turn" |
| Natural feel | Turn the body or phone to look | Lean the phone left or right to turn |
| Held upright (`beta` near 90) | Rates stay valid | Euler angles are near gimbal lock, so `roll` is noisy |
| Drift | Slow, fixed by Recenter | None for pitch |
| Existing code and tests | In use (`lookRate`) | Not used by the game |

**Choice: gyroscope for look.** A tilt Component at 5 samples per second is added to the `lobby` Layout only, for the Upright check.

Recenter under this choice:

- The rules `recenter` sets pitch to 0. This removes accumulated pitch drift, which is the only drift that matters for a body-turn look.
- Yaw is unchanged (Requirement 4.3). "Neutral" for yaw is whatever the player faces.
- The tilt neutral from Requirement 4.5 is stored when a recent tilt sample exists (see Game_Session). The gyroscope path ignores it.
- Known limit: the gyroscope axes assume the phone is held roughly upright. The setup step 3 tells the player to hold it like a camera. A player who holds the phone flat will see the wrong axis for yaw. The Look_Joystick fallback and the settings flip switches cover most of those cases. Mixing `z` (alpha rate) by gravity direction is possible later but is out of scope.

### Visual and UI design

`styles.css` is new content for the missing file. It uses CSS custom properties and the system font stack. No new dependency is added.

Design goals: readable at arm's length on a 1080p monitor and on a laptop, calm during play, loud only at events.

| Token | Value | Use |
| --- | --- | --- |
| `--panel` | `rgba(8, 10, 14, 0.62)` with `backdrop-filter: blur(6px)` | HUD panels, cards |
| `--text` | `#f4f6f8` | Text on panels (contrast 15:1 or better) |
| `--muted` | `#b4bcc6` | Secondary text (above 7:1) |
| `--ok` | `#4ade80` | Health at 30 percent or more, ready ammo |
| `--warn` | `#fb923c` | Health below 30 percent, with a "LOW" label and a pulsing outline, so color is not the only signal |
| `--danger` | `#ef4444` | Damage vignette, game over title |
| `--accent` | `#facc15` | Score, wave banner, new best |

Layout of the play screen (all positions use `clamp()` for size, `env(safe-area-inset-*)` for margins):

- **Top left:** health bar with the whole number inside the bar, and "Wave n, k left" under it.
- **Top right:** score (tabular numbers, large), then "Best", kills and headshots in small text, then the Kill_Feed (up to 4 lines, newest on top, each fades out in its last 0.5 s).
- **Top center:** wave banner (2.4 s) and wave-cleared banner (2.6 s), large with a short subtitle. Intermission shows "Next wave in n" under the banner area.
- **Center:** crosshair (four ticks and a gap). Hit marker: white X. Kill marker: red X. Headshot marker: gold X with a ring, so it differs in shape and color. "View recentered" toast sits 15 percent below the crosshair for 1.0 s.
- **Bottom left:** eight ammo pips, then "RELOADING" in place of "Ready" while reloading.
- **Bottom right:** the radar (round, range rings at one third and two thirds, a "you" arrow at the center, brutes drawn larger in `--warn`).
- **Full screen:** damage vignette (radial red gradient, no blur), pause card, pairing card and game-over card centered on a dimmed background.
- **Sound hint:** small pill at the bottom center until the first interaction.

`prefers-reduced-motion: reduce` disables the CSS-only animations (radar sweep, low-health pulse). Game effects (shake, flash) follow only the Reduced_Effects setting, so the default settings object stays as Requirement 15.7 defines it.

Phone look: the game controls only labels and geometry. START and PLAY AGAIN fill most of the screen. In play, the radar is at the top, Recenter and Reload form a middle row, and Fire is the largest target at the bottom, reachable by the thumb. The `play-look` variant puts the stick on the left and Fire on the right.

## Data Models

```ts
// game/logic.ts
interface GameState {
  phase: "lobby" | "playing" | "over";
  paused: boolean;                      // new
  time: number; yaw: number; pitch: number;
  health: number; ammo: number; reloadLeft: number; cooldown: number;
  score: number; kills: number; headshots: number;
  wave: number; toSpawn: number; spawnIn: number; intermission: number;
  zombies: Zombie[]; nextId: number;
}
// Zombie is unchanged: id, kind, x, y, hp, maxHp, speed, radius, height, attackIn, flash, dying, walk.

// session.ts
interface Hud {
  phase; health; maxHealth; ammo; magazine; reloading; score; kills; headshots; wave; best; newBest;
  intermission; alive; yaw;
  link: LinkState;
  pause: { byPlayer: boolean; byPhone: boolean };
  steps: { scan: boolean; motion: boolean; upright: boolean; start: boolean };
  lookFallback: boolean;
  soundHint: boolean;                   // true until the first interaction
  settings: Settings;
}
// `dots` and `soundOn` are removed from Hud: the radar is read per frame and the hint uses `soundHint`.
```

Stored settings JSON (key `haunted-survival.settings`, unchanged):

```json
{ "sensitivity": 1, "invertYaw": false, "invertPitch": false, "sound": true, "haptics": true, "reducedEffects": false, "best": 0 }
```

Feedback messages sent to the phone are `FeedbackPayload` values from `@motionflow/core`: `haptic { pattern }`, `visual { effect }`, `audio { frequency, durationMs, volume }` and `radar { componentId: "radar", points }`, each with the phone's `deviceId`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Testing with generated inputs applies to the pure parts: Game_Rules, `radarUpdate`, `createRadarTimer`, `planFeedback` and the Settings parser. It does not apply to the Phone_Link, the Pairing_Screen, the layouts, the HUD or the Scene, which are side-effect or rendering code. They use example tests.

**Reflection on the prework.** The prework found these testable properties: look bounds (3.5, 3.6, 17.2), hit selection (6.3 to 6.5), ammo (6.1, 6.9 to 6.12), spawn placement and cap (7.1, 7.2, 7.7), determinism (7.10), damage and phase (8.5 to 8.7, 10.8), scoring (9.1 to 9.6), waves (10.2, 10.4 to 10.7), radar mapping (11.2 to 11.7), radar rate (11.1, 11.8), haptic priority (12.6, 12.7), pause (14.3) and settings (15.7, 15.9, 17.5, 17.6). Reflection merged these: 3.5, 3.6 and 17.2 became one look property because they hold over the same input sequence. 6.9 to 6.12 became one ammo property. 9.1 to 9.6 became one scoring property. 10.5 to 10.7 joined the wave property because they are all "difficulty never decreases with the wave". 11.3 to 11.7 became one radar mapping property. 12.7 joined 12.6 because both are statements about the haptic messages of a frame. 15.7, 15.9, 17.5 and 17.6 became one settings property. Criterion 7.7 (never closer than the attack range) is checked inside Property 1, because both run the same generated game. The result is the 13 properties that Requirement 18.4 lists.

### Property 1: Spawn placement

For any random source and any sequence of time steps in a run, every spawned Zombie lies at a distance of at least 30 and under 34 from the Player at the moment it spawns, the number of Zombie_Alive entities never exceeds 12 after any step, and no Zombie_Alive is ever closer to the Player than the Attack_Range after any step.

**Validates: Requirements 7.1, 7.2, 7.7**

### Property 2: Look bounds

For any initial yaw and pitch and any sequence of Look_Input values, including NaN, Infinity, -Infinity and values of any magnitude, after each input the pitch is within -35 to 35 inclusive, the yaw is at least 0 and under 360, and both are finite.

**Validates: Requirements 3.5, 3.6, 3.7, 17.2**

### Property 3: Hit detection

For any set of Zombies, any yaw and any pitch, an accepted Shot hits a Zombie if and only if at least one Zombie_Alive has a bearing within 90 degrees of the yaw, a lateral distance from the aim line of at most its radius, and a height at the aim line from 0 to its height inclusive. The Zombie that is hit is the nearest such Zombie, it loses 1 hit point (2 for a Headshot), and the hit points, positions and alive status of every other Zombie are unchanged.

**Validates: Requirements 6.3, 6.4, 6.5**

### Property 4: Ammo invariant

For any sequence of fire, reload and step calls with any time steps and any paused flags, the Magazine is an integer from 0 to 8 inclusive after every call, an accepted Shot reduces it by exactly 1, a Magazine that reaches 0 starts a reload, and a reload that has run for 1.3 seconds of stepped time fills it to 8.

**Validates: Requirements 6.1, 6.9, 6.10, 6.11, 6.12**

### Property 5: Damage invariant

For any random source and any sequence of time steps in a run, the health is from 0 to 100 inclusive after every step, and the Phase is `over` if and only if the health is 0 (after the run has started).

**Validates: Requirements 8.5, 8.6, 8.7, 10.8**

### Property 6: Scoring monotonicity

For any sequence of accepted Shots against any set of Zombies, the score, kills and headshots never decrease, and each Shot changes them by exactly the amounts in Requirement 9: a non-lethal Hit adds 10 points, a lethal Hit adds 100 (walker) or 300 (brute) points plus 50 for a Headshot, a kill adds 1 to the kill count once, and a Headshot kill adds 1 to the headshot count.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**

### Property 7: Wave progression

For any wave number n from 1 up, `waveSize(n + 1) = waveSize(n) + 2`, the walker base speed and the mean spawn delay satisfy `baseSpeed(n + 1) >= baseSpeed(n)` (never above 3.2) and `spawnDelay(n + 1) <= spawnDelay(n)` (always above 0), and for any run, a Wave that is cleared is followed by Wave n + 1 on the first step at which the stepped time since the clear reaches 3.5 seconds, and not on any earlier step.

**Validates: Requirements 10.2, 10.4, 10.5, 10.6, 10.7**

### Property 8: Radar mapping

For any set of Zombies (including more than 64 within range and some dying) and any yaw, `radarUpdate` returns one point for each Zombie_Alive within 26 units, at most 64 points chosen as the nearest, each with angle equal to `(bearing - yaw) mod 360` in [0, 360) and distance equal to the Zombie's distance divided by 26, and the label "B" exactly for brutes.

**Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.7**

### Property 9: Radar rate

For any sequence of frame durations (each at most the 0.05 s cap) with phase changes, at most 10 updates fall in any window of 1 second, the gap between two consecutive updates is at least 0.1 s and at most 0.15 s plus one frame duration, and no update is produced after the Phase leaves `playing`.

**Validates: Requirements 11.1, 11.8**

### Property 10: Haptic priority

For any list of events in one frame and any settings, `planFeedback` returns at most one haptic message, it returns none when haptics are off, and otherwise the message uses the pattern of the highest-priority kind present, with the order over, hurt, kill, hit, shot, wave.

**Validates: Requirements 12.6, 12.7**

### Property 11: Determinism

For any seed and any sequence of fire, reload, look and step inputs, two runs of Game_Rules that start from the same state and use random sources with the same outputs have deeply equal state after every step.

**Validates: Requirements 7.10, 18.1**

### Property 12: Settings round trip

For any valid Settings object, `parseSettings(printSettings(s))` returns an object deeply equal to `s`, and for any text of any content (including invalid JSON, wrong types and out-of-range numbers) `parseSettings` returns a Settings object without throwing and returns the defaults when the text does not satisfy the schema.

**Validates: Requirements 15.7, 15.9, 17.5, 17.6**

### Property 13: Paused invariance

For any game state and any sequence of time steps applied while `paused` is true, the Game_Rules state is deeply equal to the state before the steps, and `step` returns no events.

**Validates: Requirements 14.3**

## Error Handling

| Boundary or failure | Handling | Requirements |
| --- | --- | --- |
| `createHost` or `start()` throws or rejects | `LinkState.status = "error"`, the QR code is hidden, the message states the reason, and a "Try again" button calls `retry()`. `retry()` stops the old host, clears the error and calls `start()` once. | 1.6, 1.7 |
| Host `error` event | Same as above with a "Connection problem" message. | 1.6 |
| Pairing refresh fails | Same as a start failure. | 1.3 |
| Input from another device, or while no phone is connected | Dropped before parsing. No state changes. | 1.5, 17.3, 17.4 |
| Missing, non-numeric, NaN or infinite payload field | Zod `.catch` replaces the field with 0. Other fields in the event still apply. Extra fields are stripped. | 3.7, 17.1, 17.2 |
| Gap between gyroscope samples above 0.15 s, or negative | Capped at 0.15 s, or 0. | 3.8 |
| Layout fails the schema, has more than 16 Components or has overlap | Not registered and not sent. The previous mode stays. | 2.12 |
| `setMode` or `setLayout` throws | Caught in Phone_Link. The previous view stays. The next call retries. | 2.12 |
| Radar or feedback send throws | Caught per message. The message is dropped without retry. The next scheduled message is sent normally. | 11.9, 12.10 |
| `radarPoints` throws (non-finite value) | Caught with the send. The game state is never touched by the radar path. | 11.9 |
| Phone disconnects while `playing` | `byPhone` pause. The game state is frozen. A new QR code is shown. A reconnect resumes with the same state. | 14.2 to 14.4 |
| Stored settings missing, invalid JSON, or failing the schema | Defaults. No dialog. No invalid value is used. | 15.7, 17.5, 17.6 |
| Storage unavailable or full | Settings stay in memory and later changes still apply. | 15.8 |
| Secrets | The pairing URL, host credential and reconnect secret are never logged, stored or rendered as text. `LinkState` no longer holds the URL. Error messages come from `Error.message` of the SDK, which carries no secret. | 17.7 |

## Boundary rules

- The game imports only from `@motionflow/core`, `@motionflow/core/qr` and the declared third-party dependencies (`react`, `react-dom`, `three`, `@react-three/fiber`, `zod`). It does not import `@motionflow/protocol`, `@motionflow/sensors` or `@motionflow/controller-ui`, so `package.json` needs no new entry (Requirement 16.7).
- `Layout` and `FeedbackPayload` types come from `@motionflow/core`.
- Nothing in `packages/core`, `packages/protocol` or `services/relay` changes, so the forbidden-term check and the exports maps are untouched (Requirements 16.5, 16.6).
- All zombie and game terms stay inside `apps/haunted-survival`.
- Required checks after implementation: `pnpm lint`, `pnpm typecheck` and `pnpm test` exit 0 (Requirement 16.8).


## Testing Strategy

Both kinds of test are needed. Property tests cover the pure rules over many inputs. Example tests cover scenarios, boundaries and the stateful link and session code.

### Rules for every test

- Time moves only through `update(dt)`, `step(dt)`, the injected `now()` (the existing `FakeClock` in `tests/support/fake-clock.ts`) or Vitest fake timers (`vi.useFakeTimers()`) for the pairing countdown. No `setTimeout` sleeps and no polling on wall-clock time (Requirement 18.6).
- Randomness comes from a seeded generator passed as `random` (the `mulberry32` already in `Scene.tsx` moves to `game/rng.ts` so tests can share it) or from fast-check values.
- `pnpm test` runs `vitest run`. It must exit 0 with no skipped tests.

### Generated-input tests (fast-check)

- Library: `fast-check` 3.23.1, already a root dev dependency. Nothing is written from scratch.
- Location: `tests/properties/zombie-*.property.test.ts`, importing from `../../apps/haunted-survival/src/...` as the other property tests do for `controller` and `demo`.
- Iterations: `vitest.setup.ts` sets `numRuns: 100` globally. No property lowers it. Rule-heavy properties (1, 4, 5, 11) may raise it to 200 with a note, never lower it.
- Each property is one `fc.assert(fc.property(...))` test. It carries `// Feature: zombie-survival-game, Property N: <title>` and a `**Validates: Requirements ...**` line, using the title text from the Correctness Properties section.
- A failure prints the seed and the shrunk counterexample (fast-check default). Re-run with `fc.assert(..., { seed, path })` (Requirement 18.7).

| Property | File | Generators |
| --- | --- | --- |
| 1 Spawn placement | `zombie-spawn.property.test.ts` | seeds, step sequences of `dt` in (0, 0.05], waves 1 to 12 set directly on the state |
| 2 Look bounds | `zombie-look.property.test.ts` | initial yaw and pitch, `fc.double({ noNaN: false })` plus the specials NaN, +-Infinity, large magnitudes |
| 3 Hit detection | `zombie-hit.property.test.ts` | up to 8 Zombies of both kinds at random positions, yaw, pitch. A reference model re-implements the selection rule independently |
| 4 Ammo invariant | `zombie-ammo.property.test.ts` | command lists of `fire`, `reload`, `step(dt)`, `setPaused` |
| 5 Damage invariant | `zombie-damage.property.test.ts` | seeds, step lists, Zombies placed near the Attack_Range |
| 6 Scoring monotonicity | `zombie-score.property.test.ts` | Zombies placed on the aim line with random height (via pitch), repeated Shots, a reference score model |
| 7 Wave progression | `zombie-waves.property.test.ts` | waves 1 to 50 for the pure functions, then a run with all Zombies removed and variable `dt` after the clear |
| 8 Radar mapping | `zombie-radar.property.test.ts` | 0 to 80 Zombies (alive and dying) at random positions, yaw in [0, 360), a reference model |
| 9 Radar rate | `zombie-radar-rate.property.test.ts` | frame lists of `dt` in (0, 0.05] with Phase changes. Runs `createRadarTimer` the way `GameSession.update` does |
| 10 Haptic priority | `zombie-feedback.property.test.ts` | subsets and orders of all event types, all settings combinations |
| 11 Determinism | `zombie-determinism.property.test.ts` | seeds and command lists. Two states run in lockstep and compare with `toEqual` after every command |
| 12 Settings round trip | `zombie-settings.property.test.ts` | valid Settings via `fc.record`, arbitrary strings, `fc.json()` and JSON with wrong shapes |
| 13 Paused invariance | `zombie-paused.property.test.ts` | random mid-run states built by stepping a seeded run, then `dt` lists |

### Unit and example tests

Stored next to the code under test, as `*.test.ts` (Requirement 18.3):

- `game/logic.test.ts` (extend the existing file): walker killed by two body shots, a Headshot on a walker, a miss to the side, a dry fire (Requirement 18.5), cooldown value, reload at 1.3 s, attack timer reset when leaving range, first attack at 0.5 s then every 1.0 s, dying zombie removed at 0.9 s, separation with a feasible arrangement, `bruteChance` for waves 1 to 12, wave start values, heal capped at 100, `paused` guards on `fire`, `reload`, `look`, `step`.
- `session.test.ts` (new, with a fake host, `FakeClock`, a fake `Sfx` that records calls, a seeded `random` and an in-memory storage): restart delay of 1.2 s with the boundary at 1199 and 1200 ms, phone disconnect pausing the game and resume with equal state, the Look_Joystick fallback at exactly 5000 ms and its return on a gyroscope sample, stick turn rate and release, gyroscope sign and inversion table, dead zone at 0.6, Recenter by the phone button and key `C` with the toast restart, the tilt neutral, pause toggle by Escape or P, new best and not-new-best (including equal), sound and haptic gating by settings, frame feedback batching (one haptic for a frame with a shot and a kill), `soundHint` clearing, storage failure.
- `phone.test.ts` (new, same fake host): `start()` called once, QR after resolve, countdown with fake timers, refresh on expiry, connect and disconnect, second device ignored, payload sanitizing table (missing, NaN, Infinity, wrong type, extra fields), gap cap at 0.15 s, error then Try again, feedback with `deviceId`, a throwing `feedback` that does not stop the next message, a throwing `setMode` that keeps the previous view, secrets absent from console output and `LinkState`.
- `layouts.test.ts` (new): sizes and counts from Requirement 2 for each Layout, ids and input names, `layoutProblems` on generated overlapping, out-of-bounds and 17-Component layouts, `registerModes` rejecting a bad layout without throwing.
- `settings.test.ts` (new): defaults, old-format stored object still parses and keeps `best`, `normalizeSensitivity` table (below 0.3, above 3, 1.04, 1.05, NaN), throwing and missing storage.
- `feedback.test.ts` (new): pattern totals (1 to 50, 51 to 200, 500 to 1000), flash 100 to 500 ms, wave and over message sets, Reduced_Effects and sound off.
- `Ui.test.tsx` (new, `renderToStaticMarkup` like `controller`): title text `ZOMBIE SURVIVAL` and a zombie string on the pairing and game-over screens, four setup steps in order, the motion notice, the Try again button, and the pause overlay controls. No snapshots of styling.

Integration (`tests/integration/zombie-layouts.test.ts`, new): each of `lobby`, `play`, `over` and `PLAY_LOOK` passes `parseLayout` from `packages/protocol`, has at most 16 Components, and every Input_Name from `inputNamesOf` matches the handler names that `phone.ts` subscribes to. A second test connects the real host SDK to the controller client through `FakeNetwork` and checks that a `recenter.down`, `reload.down` and `start.down` press reaches the app handler, which confirms that no Controller_App change is needed.

### Not covered by automated tests

The 3D Scene, the CSS look, the synthesized sound and the phone's haptics on real hardware. The existing `docs/smoke-test.md` gets a short zombie-game checklist: pair, enable motion on an iPhone, turn to look, shoot, reload, recenter, fall back to the stick by denying motion, disconnect and resume, pause, and game over.
