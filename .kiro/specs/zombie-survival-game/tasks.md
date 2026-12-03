# Implementation Plan: Zombie Survival Game

## Overview

This plan completes the game in `apps/haunted-survival` in TypeScript. The order is: pure game rules, settings, radar and feedback helpers, phone layouts and phone link, session logic, HUD/UI and stylesheet, theme rename and boundary checks, integration tests, final checkpoint. Each step builds on the previous one and ends with wiring, so no code is left unused.

Notes for the implementer:

- `pnpm` may not be on PATH. Use `corepack pnpm` for every command, for example `corepack pnpm test`, `corepack pnpm typecheck` and `corepack pnpm lint` from the repository root.
- Run tests once, not in watch mode: `corepack pnpm exec vitest run <path>`.
- Do not change `packages/*`, `services/relay`, `controller` or `demo`. Keep the folder name `apps/haunted-survival` and the settings storage key unchanged.
- Add no dependencies. The game imports only from `@motionflow/core`, `@motionflow/core/qr` and its declared third-party dependencies.
- Tests advance time only through `update(dt)`, `step(dt)`, the injected clock (`tests/support/fake-clock.ts`) or Vitest fake timers. Never use real-time waits.
- Every property test lives in `tests/properties/`, runs at least 100 iterations, and carries the comment `// Feature: zombie-survival-game, Property N: <title>` and a `**Validates: Requirements ...**` line, using the property title from the design.

## Tasks

- [x] 1. Pure game rules (`apps/haunted-survival/src/game/`)
  - [x] 1.1 Move the seeded random generator into `game/rng.ts`
    - Move `mulberry32` out of `Scene.tsx` into `game/rng.ts` and export it
    - Update the import in `Scene.tsx`
    - _Requirements: 18.1, 18.2_

  - [x] 1.2 Add pause, recenter and difficulty helpers to `game/logic.ts`
    - Add `paused: boolean` to `GameState` (set `false` in `createGame`) and export `setPaused(state, paused)`
    - Make `look`, `fire`, `reload` and `step` return without changing state (and `[]` for events) while `paused`
    - Keep `look` finite-checking each value per axis, wrapping yaw into [0, 360) and clamping pitch to [-35, 35]
    - Export `recenter(state)`: pitch to 0, yaw unchanged
    - Export `bruteChance(wave)` (0 for waves 1 and 2, else `min(0.4, 0.15 + 0.03 * (wave - 3))`), `baseSpeed(kind, wave)` (walker capped at 3.2) and `spawnDelay(wave)` (`max(0.35, 1.6 - 0.1 * wave)`)
    - Extend `CONFIG` with `spawnRing { min: 30, max: 34 }`, `firstAttackDelay`, `attackInterval`, `attackEpsilon`, `maxWalkerSpeed`, replacing `spawnRadius`
    - _Requirements: 3.5, 3.6, 3.7, 3.11, 4.3, 6.6, 7.3, 7.4, 10.6, 10.7, 14.3_

  - [x] 1.3 Update `step` in `game/logic.ts` for spawning, attacks, movement and removal
    - Spawn at bearing `random() * 2 * PI` and distance in the Spawn_Ring; create no Zombie while 12 or more are alive, keep the spawn timer counting, and use `bruteChance`, `baseSpeed` and `spawnDelay`
    - Add the attack timer: decrement while within the attack range, apply damage at or below 0 and add `attackInterval`, reset to `firstAttackDelay` when out of range or dead
    - Move living Zombies by `min(speed * dt, dist - attackRange)`; run up to 4 separation passes that never push a Zombie inside the attack range
    - Count down `deathTime` (0.9 s) for dying Zombies and remove them at 0; dying Zombies do not move, attack or separate
    - Clamp health to 0..100, set Phase `over` and emit `over` when health reaches 0, and return `[]` unchanged when the Phase is not `playing`
    - _Requirements: 7.1, 7.2, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.6, 10.1, 10.2, 10.3, 10.4, 10.5, 10.8_

  - [x] 1.4 Write property test for spawn placement
    - Create `tests/properties/zombie-spawn.property.test.ts`
    - **Property 1: Spawn placement**
    - **Validates: Requirements 7.1, 7.2, 7.7**

  - [x] 1.5 Write property test for look bounds
    - Create `tests/properties/zombie-look.property.test.ts`
    - **Property 2: Look bounds**
    - **Validates: Requirements 3.5, 3.6, 3.7, 17.2**

  - [x] 1.6 Write property test for hit detection
    - Create `tests/properties/zombie-hit.property.test.ts` with an independent reference model of the selection rule
    - **Property 3: Hit detection**
    - **Validates: Requirements 6.3, 6.4, 6.5**

  - [x] 1.7 Write property test for the ammo invariant
    - Create `tests/properties/zombie-ammo.property.test.ts`
    - **Property 4: Ammo invariant**
    - **Validates: Requirements 6.1, 6.9, 6.10, 6.11, 6.12**

  - [x] 1.8 Write property test for the damage invariant
    - Create `tests/properties/zombie-damage.property.test.ts`
    - **Property 5: Damage invariant**
    - **Validates: Requirements 8.5, 8.6, 8.7, 10.8**

  - [x] 1.9 Write property test for scoring monotonicity
    - Create `tests/properties/zombie-score.property.test.ts`
    - **Property 6: Scoring monotonicity**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**

  - [x] 1.10 Write property test for wave progression
    - Create `tests/properties/zombie-waves.property.test.ts`
    - **Property 7: Wave progression**
    - **Validates: Requirements 10.2, 10.4, 10.5, 10.6, 10.7**

  - [x] 1.11 Write property test for determinism
    - Create `tests/properties/zombie-determinism.property.test.ts`
    - **Property 11: Determinism**
    - **Validates: Requirements 7.10, 18.1**

  - [x] 1.12 Write property test for paused invariance
    - Create `tests/properties/zombie-paused.property.test.ts`
    - **Property 13: Paused invariance**
    - **Validates: Requirements 14.3**

  - [x] 1.13 Extend `game/logic.test.ts` with example tests
    - Walker killed by two body shots, headshot on a walker, miss to the side, dry fire that starts a reload without a Shot (Requirement 18.5)
    - Cooldown 0.28 s, reload completes at 1.3 s, attack timer reset when leaving range, first attack at 0.5 s then every 1.0 s, dying Zombie removed at 0.9 s, separation with a feasible arrangement
    - `bruteChance` for waves 1 to 12, wave start values, heal capped at 100, `paused` guards on `fire`, `reload`, `look` and `step`
    - _Requirements: 6.1, 6.2, 6.4, 6.5, 6.8, 6.11, 7.8, 7.9, 8.1, 8.2, 8.3, 10.1, 10.3, 18.5_

- [x] 2. Settings (`apps/haunted-survival/src/settings.ts`)
  - [x] 2.1 Extend the Settings schema and helpers
    - Add `sound` (default true), `haptics` (default true) and `reducedEffects` (default false) with Zod `.default`, so older stored objects still parse and keep `best`
    - Export `parseSettings(text)` (never throws, defaults on any failure), `printSettings(settings)` and `normalizeSensitivity(value, previous)` (round to 0.1, clamp to 0.3..3, keep `previous` when not finite)
    - Make `loadSettings` use `parseSettings`, and make `saveSettings` swallow storage errors and clamp `best` to 1e9
    - _Requirements: 15.3, 15.7, 15.8, 15.9, 17.5, 17.6_

  - [x] 2.2 Write property test for the settings round trip
    - Create `tests/properties/zombie-settings.property.test.ts`
    - **Property 12: Settings round trip**
    - **Validates: Requirements 15.7, 15.9, 17.5, 17.6**

  - [x] 2.3 Write unit tests in `settings.test.ts`
    - Defaults, old-format object keeps `best`, `normalizeSensitivity` table (below 0.3, above 3, 1.04, 1.05, NaN), throwing and missing storage
    - _Requirements: 15.3, 15.7, 15.8, 18.3_

- [x] 3. Radar and feedback helpers
  - [x] 3.1 Create `radar.ts`
    - Export `radarUpdate(state)` that calls `radarPoints` with origin (0, 0), `CONFIG.radarRange` and heading `state.yaw`, using `radarTargets(state)` (alive Zombies only, brutes labelled "B")
    - Export `createRadarTimer(periodS = 0.1)` returning `{ tick(dt): boolean, reset() }`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.10_

  - [x] 3.2 Write property test for radar mapping
    - Create `tests/properties/zombie-radar.property.test.ts` with a reference model
    - **Property 8: Radar mapping**
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.7**

  - [x] 3.3 Write property test for radar rate
    - Create `tests/properties/zombie-radar-rate.property.test.ts`, driving `createRadarTimer` the way `GameSession.update` does (dt capped at 0.05, reset when the Phase leaves `playing`)
    - **Property 9: Radar rate**
    - **Validates: Requirements 11.1, 11.8**

  - [x] 3.4 Create `feedback.ts`
    - Export `HAPTIC_PRIORITY` (over, hurt, kill, hit, shot, wave), `HAPTIC_PATTERNS` (shot 18 ms, hit 35 ms, kill 90 ms, hurt 150 ms, wave 80 ms, over 700 ms) and `FeedbackSettings`
    - Export `planFeedback(events, settings)`: at most one haptic for the highest-priority kind, none when haptics are off; red flash 250 ms on hurt unless Reduced_Effects; wave text and audio; game-over text and audio; audio omitted when sound is off
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

  - [x] 3.5 Write property test for haptic priority
    - Create `tests/properties/zombie-feedback.property.test.ts`
    - **Property 10: Haptic priority**
    - **Validates: Requirements 12.6, 12.7**

  - [x] 3.6 Write unit tests in `feedback.test.ts`
    - Pattern totals (1 to 50, 51 to 200, 500 to 1000), flash 100 to 500 ms, wave and over message sets, Reduced_Effects and sound off
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.8, 12.9, 18.3_

- [x] 4. Phone layouts and phone link
  - [x] 4.1 Rewrite `layouts.ts`
    - Define `lobby`, `play`, `over` and `PLAY_LOOK` with the ids, input names and rectangles from the design (gyroscope `look` in all, `tilt` in `lobby` only, `start`, `again`, `button.fire`, `reload`, `recenter`, `radar`, `stick`)
    - Export `MODE_NAMES`, `MODES`, `layoutProblems(layout)` (more than 16 Components, out-of-bounds, overlapping area) and `registerModes(host)` that registers only valid layouts, catches `MotionError` and returns `{ rejected }`
    - _Requirements: 2.1, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 5.5_

  - [x] 4.2 Write unit tests in `layouts.test.ts`
    - Sizes, counts, ids and input names per Layout; `layoutProblems` on overlapping, out-of-bounds and 17-Component layouts; `registerModes` rejects a bad layout without throwing
    - _Requirements: 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.12, 18.3_

  - [x] 4.3 Rewrite `phone.ts` as the Phone_Link
    - Add `PhoneDeps`, `LinkState` (no `pairingUrl`; add `motionLive`, `everConnected`, `upright`) and `PhoneHandlers` as in the design
    - Call `start()` once, build the QR, run the 1 s countdown with `setInterval`, refresh on expiry, support `retry()` and show errors with the SDK message
    - Add `setView({ mode } | { layout })`, re-apply the wanted view on `device.connected`, and keep the previous view when a call throws
    - Sanitize every payload with Zod `.catch(0)` schemas, strip unknown fields, check `deviceId` before parsing, drop input when no phone is connected, cap gyroscope gaps to 0.15 s, treat a bad timestamp as gap 0
    - Subscribe to `look`, `tilt`, `stick`, `button.fire`, `start.down`, `reload.down`, `recenter.down`, `again.down`
    - Add `send(messages)` that adds the `deviceId`, wraps each send in its own `try`, and keep `sendRadar` failure-safe
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.2, 2.3, 2.12, 3.7, 3.8, 3.10, 11.9, 12.10, 12.11, 17.1, 17.2, 17.3, 17.4, 17.7_

  - [x] 4.4 Write unit tests in `phone.test.ts`
    - Use a fake host, `FakeClock` and `vi.useFakeTimers()`
    - `start()` called once, QR after resolve, countdown and refresh, connect and disconnect, second device ignored, payload sanitizing table (missing, NaN, Infinity, wrong type, extra fields), gap cap, error then Try again, feedback carries `deviceId`, a throwing send does not stop the next message, a throwing `setMode` keeps the previous view, no secrets in console output or `LinkState`
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 2.12, 3.7, 3.8, 11.9, 12.10, 12.11, 17.1, 17.2, 17.3, 17.4, 17.7, 18.3, 18.6_

- [x] 5. Checkpoint - Rules, settings, helpers, layouts and link
  - Run `corepack pnpm typecheck` and `corepack pnpm exec vitest run` for the files written so far. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Session logic (`apps/haunted-survival/src/session.ts`)
  - [x] 6.1 Rework the session core: dependencies, update loop, pause, run start and run end
    - Accept `SessionDeps` (`createHost`, `qrSvg`, `random`, `now`, `sfx`, optional `storage`) and use no other clock or random source
    - `update(rawDt)` clamps dt to [0, 0.05], computes `paused = byPlayer || byPhone`, calls `setPaused`, runs `step`, and skips `step` and radar while paused
    - Add `startRun()` (lobby only), `playAgain()` (ignored until `now() - overAt >= 1200`), `togglePause()`, `resume()`, `byPhone` pause on disconnect after `everConnected` and resume on reconnect with state unchanged
    - Switch Phone mode on Phase change (`play` on run start, `over` on game over); on `over` record `overAt`, compare the score with the best stored before the run, set `newBest` only when strictly greater, and store it
    - Send radar updates through `createRadarTimer` only while playing, not paused and a phone is connected, reset the timer when the Phase leaves `playing`
    - _Requirements: 2.2, 2.3, 9.7, 9.8, 11.1, 11.8, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11, 18.2_

  - [x] 6.2 Add look, stick, recenter and fallback handling to `session.ts`
    - `lookRate(rate, seconds)`: dead zone below 0.6 deg/s (exactly 0.6 applies), per-axis sign and inversion, only while playing and not paused
    - `setLookStick(x, y)` and per-frame stick turning at 90 deg/s times sensitivity; reset the stick on disconnect, Phase change and return to the standard `play` layout
    - `recenter()`: call the rules `recenter`, set the "View recentered" toast to 1000 ms (restart on repeat, single toast), store the tilt neutral from a tilt sample within the last 1000 ms; ignore phone-button recenter when no phone is connected
    - `lookPixels(dx, dy)` for mouse look, `pressFire()` and `reloadNow()` wrappers
    - Look fallback: track `lastMotionAt`, and after 5000 ms with no motion while playing, connected and not paused, call `phone.setView({ layout: PLAY_LOOK })`; on the next motion sample call `phone.setView({ mode: "play" })`; clear the flag on a new run, `over` and disconnect
    - Track `steps` (`scan`, `motion`, `upright` when tilt pitch >= 60, `start`)
    - _Requirements: 1.8, 1.10, 3.1, 3.2, 3.3, 3.4, 3.8, 3.9, 3.10, 3.11, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 5.1, 5.2, 5.3, 5.4, 5.6, 5.7, 6.10_

  - [x] 6.3 Add feedback flushing, desktop effects, settings and snapshot to `session.ts`
    - Collect `frameEvents` from `fire`, `reload` and `step`, call `planFeedback(frameEvents, settings)` once per `update`, send via `phone.send`, then clear
    - Maintain `fx` (muzzle, recoil, hurt vignette decaying at 1.6/s, hit, kill, headshot, shake, wave banner 2.4 s, cleared banner 2.6 s, toast, kill feed of at most 4 entries for 3 s each); no shake or flash under Reduced_Effects and a lower vignette peak (0.35 instead of 0.85)
    - Gate desktop sound by the `sound` setting; add `noteInteraction()` (clears `soundHint`, unlocks audio) and `updateSettings(patch)` (normalize, store, apply at once, keep working when storage fails)
    - Add `snapshot()` (with `pause`, `steps`, `lookFallback`, `soundHint`, `settings`, `link`, `newBest`, `intermission`, `alive`) and `radarDots()` built from `radarUpdate`; remove `dots` and `soundOn` from the Hud
    - _Requirements: 9.7, 9.8, 11.10, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 13.3, 13.6, 13.7, 13.8, 13.9, 13.11, 13.13, 15.2, 15.4, 15.5, 15.6, 15.8_

  - [x] 6.4 Write unit tests in `session.test.ts`
    - Use a fake host, `FakeClock`, a recording fake `Sfx`, a seeded `random` and in-memory storage
    - Restart delay of 1.2 s with the boundary at 1199 ms and 1200 ms, phone disconnect pauses the game and a reconnect resumes with equal state, Look_Joystick fallback at exactly 5000 ms and its return on a gyroscope sample (Requirement 18.5)
    - Stick turn rate and release, gyroscope sign and inversion table, dead zone at 0.6, recenter by phone button and key `C` with toast restart and tilt neutral, pause toggle, new best and equal-not-new-best, sound and haptic gating, one haptic per frame, `soundHint` clearing, storage failure
    - _Requirements: 3.2, 3.3, 3.4, 3.9, 4.1, 4.4, 4.5, 4.6, 4.7, 5.1, 5.2, 5.3, 5.4, 9.7, 9.8, 12.6, 14.2, 14.4, 14.8, 14.9, 15.4, 15.6, 15.8, 18.2, 18.3, 18.5, 18.6_

- [x] 7. Checkpoint - Session logic
  - Run `corepack pnpm typecheck` and `corepack pnpm exec vitest run`. Ensure all tests pass, ask the user if questions arise.

- [x] 8. HUD, UI and stylesheet
  - [x] 8.1 Rework `Ui.tsx`
    - `PairingOverlay`: title "ZOMBIE SURVIVAL", zombie tagline, QR or error with "Try again", countdown, "Phone connected" status, motion notice (iPhone "Enable motion" and HTTPS), four setup steps in order with done marks, and the disconnect message with a new QR when paused by the phone
    - `PauseOverlay` with a "Resume" button, `GameOverOverlay` (title, zombie line "The zombies overran you.", final score, best, wave, kills, headshots, "NEW BEST!"), `SoundHint`, and a shared `SettingsPanel` (sensitivity 0.3 to 3.0 step 0.1, flip switches, sound, haptics, Reduced_Effects)
    - `PlayHud`: health bar and number with a "LOW" warning color below 30 percent, score, best, wave, alive count, ammo pips, "RELOADING", intermission countdown, crosshair, hit, kill and headshot markers, kill feed, wave and cleared banners, "View recentered" toast, damage vignette
    - `RadarCanvas` drawing `session.radarDots()` in a `requestAnimationFrame` loop
    - _Requirements: 1.2, 1.4, 1.6, 1.7, 1.8, 1.9, 1.10, 11.10, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 14.2, 14.5, 14.6, 14.7, 15.1, 15.5, 16.1, 16.2_

  - [x] 8.2 Update `App.tsx` input handling and overlay selection
    - Keys: Space or click fires, `R` reloads, `C` recenters, Enter starts or restarts, Escape or P toggles pause; any first pointer, key or touch calls `session.noteInteraction()`
    - Pointer drag turns the view and a drag under 5 px counts as a click
    - Choose overlays: pairing overlay wins over the pause overlay when both pause reasons are set
    - _Requirements: 4.2, 5.6, 5.7, 14.1, 14.5, 14.8, 15.6_

  - [x] 8.3 Create `apps/haunted-survival/src/styles.css`
    - Define the tokens from the design (`--panel`, `--text`, `--muted`, `--ok`, `--warn`, `--danger`, `--accent`), the HUD layout, markers, vignette, banners, cards, radar and sound hint, using `clamp()` and `env(safe-area-inset-*)`
    - Disable CSS-only animations under `prefers-reduced-motion: reduce`; do not add shake or flash when Reduced_Effects is on
    - _Requirements: 13.3, 13.10, 13.13_

  - [x] 8.4 Update `Scene.tsx` and `main.tsx`
    - Make `Scene.tsx` read `fx` and apply camera shake only when Reduced_Effects is off
    - In `main.tsx`, construct `GameSession` with `Math.random`, `Date.now`, `createSfx()`, the real `createMotion` and `qrSvg`, and keep the `./styles.css` import
    - _Requirements: 13.13, 18.2_

  - [x] 8.5 Write tests in `Ui.test.tsx` using `renderToStaticMarkup`
    - Title "ZOMBIE SURVIVAL" and a "zombie" string on the pairing and game-over screens, four setup steps in order, the motion notice, "Try again", pause overlay controls, settings slider bounds
    - _Requirements: 1.6, 1.8, 1.9, 14.5, 15.1, 16.1, 16.2, 18.3_

- [x] 9. Theme rename and boundary checks
  - [x] 9.1 Apply the zombie theme to remaining player-facing text
    - Set the `<title>` in `apps/haunted-survival/index.html` to "ZOMBIE SURVIVAL" and replace any remaining "Haunted Survival" text in `src` copy; leave the folder name and storage key unchanged
    - _Requirements: 16.1, 16.2_

  - [x] 9.2 Verify framework boundaries and fix violations
    - Confirm `apps/haunted-survival/src` imports only from `@motionflow/core`, `@motionflow/core/qr` and declared third-party packages, and that `package.json` has no new entries
    - Run `corepack pnpm lint`, `corepack pnpm typecheck` and `corepack pnpm test`, and fix any forbidden term, disallowed import or type error in the app
    - _Requirements: 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9_

- [x] 10. Integration tests
  - [x] 10.1 Write `tests/integration/zombie-layouts.test.ts`
    - Each of `lobby`, `play`, `over` and `PLAY_LOOK` passes `parseLayout` from `packages/protocol`, has at most 16 Components, and every Input_Name from `inputNamesOf` matches a handler subscribed by `phone.ts`
    - _Requirements: 2.1, 2.9, 2.10, 2.11, 5.5, 17.1_

  - [x] 10.2 Write `tests/integration/zombie-phone-inputs.test.ts`
    - Connect the real host SDK to the controller client through `FakeNetwork` and check that `start.down`, `reload.down` and `recenter.down` presses reach the app handlers
    - _Requirements: 4.1, 6.10, 14.1, 17.3_

- [x] 11. Final checkpoint - Full suite
  - Run `corepack pnpm lint`, `corepack pnpm typecheck` and `corepack pnpm test` from the repository root. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP; do not implement them unless asked.
- Use `corepack pnpm` for every command, because `pnpm` may not be on PATH.
- Each task references specific requirements for traceability.
- Property tests validate the 13 correctness properties; unit tests cover the example cases of Requirement 18.5 and the stateful session and link code.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.4", "4.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "2.3", "3.1", "3.5", "3.6", "4.2", "4.3"] },
    { "id": 2, "tasks": ["1.3", "3.2", "3.3", "4.4"] },
    { "id": 3, "tasks": ["1.4", "1.5", "1.6", "1.7", "1.8", "1.9", "1.10", "1.11", "1.12", "1.13", "6.1"] },
    { "id": 4, "tasks": ["6.2"] },
    { "id": 5, "tasks": ["6.3"] },
    { "id": 6, "tasks": ["6.4", "8.1", "8.4"] },
    { "id": 7, "tasks": ["8.2", "8.3", "8.5", "9.1"] },
    { "id": 8, "tasks": ["9.2", "10.1", "10.2"] }
  ]
}
```
