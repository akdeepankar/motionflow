# Product

## Purpose

MotionFlow is an open-source framework that turns smartphones into customizable, wireless controllers for desktop and browser applications. A desktop page shows a QR code, a phone scans it and becomes a controller, and the page reacts to what the user does on the phone.

## Tagline

One Device. Infinite Interactions.

## Scope rule

The framework contains no horror-specific logic. Anything specific to a game or theme belongs in an app under `apps/` (or the root `controller` and `demo` apps), never in `packages/core`, `packages/protocol` or `services/relay`. `pnpm lint` fails when those workspaces contain the terms `haunted`, `ghost`, `horror`, `spooky`, `monster` or `survival`.

## Roadmap

1. Phase 1, Core and Session Pairing: monorepo, shared protocol, session relay, QR pairing, host SDK, and one "Fire" button that triggers an action on a desktop page. This is the current release.
2. Phase 2, Controller Renderer and Input Engine: layout-driven controller rendering, joystick, gestures and input normalization.
3. Phase 3, Motion Sensors and Adaptive Modes: DeviceMotion and DeviceOrientation sampling, `registerMode` and `setMode`.
4. Phase 4, Bidirectional Feedback: host-to-controller haptics, visuals and audio.
5. Phase 5, Haunted Survival demo: a React Three Fiber game in `apps/haunted-survival`, built only on public package exports.
6. Phase 6, Testing and Developer Experience: full property suite, CI, docs site and generators.
