# Implementation Plan: MotionFlow Core and Session Pairing

## Overview

The implementation language is TypeScript (strict), as fixed by the design. Dev scripts are plain `.mjs` with JSDoc, checked by `tsc --checkJs`. The order reaches the milestone (QR on the desktop page, phone joins, Fire press, desktop reacts) early. The sequence is: scaffold, protocol, pure `SessionManager`, ws adapter, host SDK and `ControllerClient`, controller app, demo page, end-to-end test and checkpoint. After that come the dev launcher and TLS, the remaining integration tests, and docs. Property tests live in `tests/properties` and use Vitest plus fast-check with `numRuns >= 100`. Each carries the tag comment `// Feature: motionflow-core-session-pairing, Property N: <text>`.

## Tasks

- [x] 1. Monorepo scaffold, shared tsconfig and boundary lint
  - [x] 1.1 Create root workspace configuration
    - Add `pnpm-workspace.yaml` with globs `packages/*`, `services/*`, `apps/*`
    - Add root `package.json` with `build`, `typecheck`, `test`, `dev`, `lint` and `certs` scripts
    - Add `tsconfig.base.json` with `strict: true`, and `vitest.config` and a setup file calling `fc.configureGlobal({ numRuns: 100 })`
    - Add `.gitignore` that excludes `.certs/`, `node_modules` and build output
    - Create the directories `docs`, `tests/integration`, `tests/properties` and `.kiro/{agents,hooks,steering,specs,settings,powers}`
    - Pin dependencies to the allowlist only: `zod`, `ws`, `vitest`, `fast-check`, `react`, `react-dom`, `vite`, `qrcode`, plus TypeScript tooling and `@types/*`
    - _Requirements: 1.1, 1.2, 1.3, 1.8, 11.13, 12.7_
  - [x] 1.2 Create all workspace package skeletons
    - Add `package.json` and `tsconfig.json` (extending the base) for `packages/{core,protocol,sensors,controller-ui,react}`, `services/relay`, `apps/{controller,demo,haunted-survival}`
    - Give `sensors`, `controller-ui`, `react` and `haunted-survival` an entry file that exports nothing
    - Add `exports` maps that block deep imports
    - Make workspaces without tests not fail `pnpm test`
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6, 1.7, 1.9, 10.15_
  - [x] 1.3 Implement `scripts/check-boundaries.mjs` (run by `pnpm lint`)
    - Fail with file name and import path for any `apps/*` import that reaches into another workspace's `src` or a deep path outside its `exports`
    - Scan `packages/core`, `packages/protocol` and `services/relay` sources for the case-insensitive terms `haunted`, `ghost`, `horror`, `spooky`, `monster`, `survival`
    - Exit non-zero on any violation
    - _Requirements: 1.10, 1.11_
  - [x] 1.4 Write tests for the boundary lint and workspace config
    - Use fixture trees for violations and clean cases
    - Smoke-check the directory structure, workspace globs, shared strict tsconfig and `.gitignore` coverage of `.certs/`
    - _Requirements: 1.1, 1.2, 1.3, 1.10, 1.11, 11.13_

- [x] 2. Protocol package
  - [x] 2.1 Implement schemas, constants and `encode`/`decode`
    - Add Zod schemas and inferred types for the eleven message kinds, the envelope `{ v, type, payload }`, `ErrorCode`, `PROTOCOL_VERSION`, `MAX_MESSAGE_BYTES` (16384) and `MAX_INPUT_PAYLOAD_BYTES` (8192)
    - Add the `input.event` constraints (name regex and length, payload size, timestamp range, deviceId length)
    - Add the overloads for token refresh in `session.create` and host resume in `session.reconnect`
    - `decode` order: size check, JSON parse, version check, Zod validation. It never throws and reports field paths such as `payload.name`
    - Use only `TextEncoder`/`TextDecoder`, with no Node-only or browser-only APIs. The only dependency is `zod`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.12_
  - [x] 2.2 Implement the route table and pairing-URL helpers
    - Add `MESSAGE_ROUTES` with sender role, destination and auth per kind
    - Add `buildPairingUrl`, `parsePairingUrl` and `parsePairingFragment`, using `#s=<id>&t=<token>`, preserving the base path and query, with the token only in the fragment
    - Export everything from the package entry point
    - _Requirements: 4.1, 4.2, 4.3, 4.10_
  - [x] 2.3 Write property tests for round trip and totality
    - **Property 1: Protocol round trip**
    - **Property 2: Decode totality**
    - **Validates: Requirements 2.1, 2.2, 2.4, 2.10, 2.11**
  - [x] 2.4 Write property tests for decode errors and `input.event` constraints
    - **Property 3: Decode error classification**
    - **Property 4: input.event field constraints**
    - Cover the boundary values listed in the design, including exactly 16384 bytes
    - **Validates: Requirements 2.3, 2.5, 2.6, 2.7, 2.8, 2.9**
  - [x] 2.5 Write property test for the pairing URL
    - **Property 5: Pairing URL round trip and token placement**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.10**

- [x] 3. Relay session core (pure `SessionManager`)
  - [x] 3.1 Define core types, config parsing, secrets and test support
    - Add `Clock`, `RandomSource`, `ConnId`, `Effect`, `LogEvent` (no secret-bearing fields), `RelayLimits` and the state types from the design
    - Add base64url secret generation (each value from its own `random.bytes` call; 16 bytes or more, host credential 32) and a constant-time compare, with no `node:` imports
    - Add `parseRelayConfig(env)` returning `{ ok, config } | { ok: false, errors }` with the documented defaults and ranges
    - Add test support in `tests/support`: `FakeClock`, seeded `RandomSource`, and a reference-model helper skeleton
    - _Requirements: 3.3, 3.4, 8.2, 9.7, 11.9, 11.10_
  - [x] 3.2 Implement the receive pipeline, session creation, join and token refresh
    - Guard: rolling 1 s rate window, rolling 10 s invalid window (binary frames and decode failures), 1008 close on the sixth invalid frame
    - Decode with `TextDecoder({ fatal: true })`, then route using `MESSAGE_ROUTES`
    - `session.create` with `maxSessions` capacity, `session.created` reply, and host authentication by Host_Credential
    - Token refresh through `session.create.refresh`: it requires the host connection and credential, and supersedes earlier unused tokens
    - Join evaluated in the design order: `invalid_pairing`, `token_used`, `token_expired`, `session_full`, then success, with identical responses for unknown session and wrong token
    - Handshake deadline tracking, and the `openConnection` and `closeConnection` entry points
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 3.7, 3.8, 5.3, 5.4, 5.5, 5.6, 5.13, 7.5, 9.1, 9.2, 9.3, 9.5_
  - [x] 3.3 Implement input routing, reconnect, device lifecycle and sweep
    - `input.event` forwarding to the host of the sender's own session. Re-encode the validated message, ignore body session ids, reject unjoined connections (`not_joined`) and mismatched device ids (`device_mismatch`), and discard input on closed or replaced connections
    - `session.reconnect` for controllers (secret check, replace older connection with close 4001, `device.connected`) and for the host (resume within grace, `session.joined` with `deviceIds`)
    - `device.disconnected` on controller close, host grace handling, and `waiting_for_device` when the last device leaves
    - `sweep()`: pairing and handshake deadlines, host grace expiry, Session_TTL (any valid authenticated message counts as activity), `session_closed` with close 1000, and full record removal
    - `ping`/`pong` handling and the `activeSessionCount` getter
    - _Requirements: 6.3, 6.4, 6.13, 7.1, 7.2, 7.4, 8.1, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 9.4_
  - [x] 3.4 Write property tests for secrets, host authority, refresh and capacity
    - **Property 8: Secret generation**
    - **Property 9: Host authority**
    - **Property 10: Token refresh invalidates earlier tokens**
    - **Property 11: Session capacity**
    - **Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 7.5, 8.2**
  - [x] 3.5 Write property test for join outcomes against a reference model
    - **Property 12: Join outcome matches the model**
    - **Validates: Requirements 3.1, 5.3, 5.4, 5.5, 5.6, 5.13**
  - [x] 3.6 Write property tests for isolation, discard rules and stale connections
    - **Property 13: Session isolation and unchanged forwarding**
    - **Property 14: Unregistered or mismatched input is discarded**
    - **Property 15: Stale connections are ignored**
    - **Validates: Requirements 6.3, 6.4, 6.13, 7.1, 7.2, 7.3, 7.4, 7.6, 8.6, 8.7**
  - [x] 3.7 Write property tests for reconnect authentication and lifecycle
    - **Property 16: Reconnect authentication**
    - **Property 17: Session lifecycle and cleanup**
    - **Validates: Requirements 8.1, 8.4, 8.5, 8.8, 8.9, 8.10, 8.11**
  - [x] 3.8 Write property tests for rate limit, invalid flood, handshake and log secrecy
    - **Property 18: Rate limiting**
    - **Property 19: Invalid-message flood**
    - **Property 20: Handshake deadline**
    - **Property 22: No secrets in logs**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.7**
  - [x] 3.9 Write core-level property test for survival under arbitrary input
    - **Property 21: Relay survival under arbitrary input** (core layer, arbitrary `Uint8Array` frames)
    - **Validates: Requirements 9.8**

- [x] 4. Checkpoint - Protocol and relay core
  - Run `pnpm typecheck` and `pnpm test`. Ensure all tests pass, ask the user if questions arise.

- [x] 5. Relay ws adapter
  - [x] 5.1 Implement `createRelay`, `/health`, shutdown and `main.ts`
    - `http`/`https` server plus `WebSocketServer({ noServer: true, maxPayload, skipUTF8Validation: true })`
    - `upgrade` handler with exact Origin match when an allowlist is set (otherwise `HTTP/1.1 403` and destroy the socket)
    - Execute core effects synchronously in order. Catch internal exceptions, log `internal_error` without payload, and answer `invalid_message`
    - Sweep timer (default 250 ms, `unref`'d, disabled when `sweepIntervalMs` is 0) and a manual `sweep()`
    - `GET /health` returns `{"activeSessions": n}`. Other paths return 404
    - `close()` sends 1001 and terminates sockets still open after 2 s. `main.ts` handles SIGINT/SIGTERM with a forced exit after 5 s. Bind failure names host and port and exits non-zero. Print the bound address on start
    - _Requirements: 9.6, 9.8, 9.9, 9.10, 9.11, 11.11, 11.12_

- [x] 6. Host SDK and controller client (`@motionflow/core`)
  - [x] 6.1 Implement shared internals and package exports
    - `internal/connection.ts`: reconnecting WebSocket wrapper with a `WebSocketLike` factory and a backoff policy `min(baseMs * 2^n, capMs)` with optional `maxAttempts`
    - `internal/event-bus.ts`: ordered handlers, try/catch around each, errors re-emitted on `error` or sent to `console.error`, idempotent unsubscribe
    - `package.json` `exports` for `.`, `./controller` and `./qr` only
    - _Requirements: 6.5, 6.6, 6.7, 6.8, 8.3, 10.10, 10.13, 10.15_
  - [x] 6.2 Implement `createMotion`, the `motion` default and the host session
    - `MotionOptions`, `MotionState`, `MotionEventMap` (open to declaration merging), `Motion`, `MotionError`
    - `validateOptions` (synchronous throw naming the option) and the `assertPairingBase` rule (non-loopback relay with a `localhost` or `127.0.0.1` controller URL rejects with `invalid_controller_url` and stays `idle`)
    - Host state machine: `start` (10 s timeout), `refreshPairing`, `stop` (resolves within 5 s, idempotent), `device.*` handling, reconnect with host credential (1 s base, 30 s cap, 10 attempts) and `closed` plus `error` when exhausted
    - `motion` lazy default with `configure` allowed only while idle
    - _Requirements: 3.7, 4.1, 4.8, 4.9, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.14, 10.16_
  - [x] 6.3 Implement `qrSvg` in `@motionflow/core/qr`
    - Render one `<path>` from `QRCode.create(text, { errorCorrectionLevel }).modules`
    - Import `qrcode` only in this file
    - _Requirements: 4.4_
  - [x] 6.4 Implement `ControllerClient` and `getOrCreateDeviceId`
    - Statuses `idle`, `connecting`, `joining`, `connected`, `reconnecting`, `failed`
    - Send `session.join` within 2 s of the socket opening. `retry()` opens a fresh socket and sends one join with the original params
    - Reconnect with `session.reconnect` using backoff 500 ms doubling to 5 s. Stop on `unauthorized` or `session_closed`
    - `send` returns false and transmits nothing when not connected. Expose `onStatus` and `onMessage`
    - `getOrCreateDeviceId` using `crypto.randomUUID()` or a `getRandomValues` hex fallback, with key `motionflow.deviceId`
    - _Requirements: 5.1, 5.8, 5.9, 5.10, 5.11, 5.12, 6.2, 6.11, 6.12, 8.3_
  - [x] 6.5 Write property tests for handler dispatch and backoff
    - **Property 23: Handler dispatch**
    - **Property 24: Backoff schedule**
    - **Validates: Requirements 6.5, 6.6, 6.7, 6.8, 8.3, 10.6, 10.10, 10.13**
  - [x] 6.6 Write property tests and type tests for the host SDK
    - **Property 7: Option and base-URL validation**
    - **Property 25: Host state machine**
    - Use a `FakeWebSocket` via `webSocketFactory` and Vitest fake timers
    - Add `@ts-expect-error` type tests showing `motion.on("not.in.map", ...)` fails type checking
    - **Validates: Requirements 4.8, 4.9, 10.2, 10.3, 10.5, 10.7, 10.8, 10.9, 10.11, 10.12, 10.14, 10.16**
  - [x] 6.7 Write property test for the QR code
    - **Property 6: QR code carries the Pairing_URL**
    - **Validates: Requirements 4.4**
  - [x] 6.8 Write property test for Device_Id persistence
    - **Property 27: Device_Id persistence**
    - Add example tests for `ControllerClient.send` while not connected and for retry behavior
    - **Validates: Requirements 5.9, 5.12, 6.12**

- [x] 7. Controller app with the Fire button
  - [x] 7.1 Implement `controller`
    - React and Vite shell with `esbuild: { jsx: "automatic" }`, `App`, `useControllerClient`, `StatusBar` and `FireButton`
    - Read the fragment with `parsePairingFragment`, then call `history.replaceState` to remove it within 1 s. With missing params, show the "scan the QR code" message and open no socket
    - Fire button labelled "Fire", at least 96 by 96 CSS px, disabled unless `connected`, sending one `button.fire` per press (`onPointerDown` guarded against the following click)
    - Status text `Connected`, `Disconnected` or `Connecting…`, plain-language per-code errors and a retry action
    - Relay URL from `VITE_RELAY_URL`, falling back to the host name plus `VITE_RELAY_PORT`
    - _Requirements: 5.1, 5.2, 5.7, 5.8, 5.9, 5.10, 5.11, 6.1, 6.2, 6.11, 6.12_
  - [x] 7.2 Write tests for the controller app
    - **Property 26: Controller status and button enablement**
    - Render tests for button label and size, status text, per-code messages, the missing-params message and fragment removal with a fake `history`
    - **Validates: Requirements 5.2, 5.7, 5.8, 5.10, 5.11, 6.1, 6.11, 6.12**

- [x] 8. Demo page with QR code
  - [x] 8.1 Implement `demo` (vanilla TypeScript and Vite)
    - Use `createMotion` and `start()` from `VITE_RELAY_URL` and `VITE_CONTROLLER_URL`, render `qrSvg`, the Pairing_URL text, and a countdown updated every 1 s
    - On expiry call `refreshPairing()` and re-render within 2 s. After a failure or 5 s without a reply, show an error with a Retry button
    - Handle `button.fire` (counter +1 and a 200 ms flash) and `device.connected`/`device.disconnected` (device list)
    - Show an error panel and stay responsive when `start()` fails, no QR appears within 3 s, or the controller base URL is invalid
    - Import only from public `@motionflow/core` exports
    - _Requirements: 4.5, 4.6, 4.7, 4.9, 6.9, 11.7, 15.1, 15.2, 15.3, 15.6_
  - [x] 8.2 Write tests for the demo page logic
    - Use fake timers for the countdown, auto-refresh within 2 s, the refresh-failure panel, the counter and 200 ms flash, the device list, and the error panel with counter 0
    - _Requirements: 4.5, 4.6, 4.7, 6.9, 15.6_

- [x] 9. Milestone: end-to-end pairing test
  - [x] 9.1 Write the end-to-end integration test
    - Start the relay in-process on port 0, create a session with `createMotion` using Node `ws`, join a simulated controller from the Pairing_URL, send `button.fire`, and assert the host handler runs exactly once
    - Assert a second join with the same token yields `token_used` and leaves the counter unchanged
    - _Requirements: 12.4, 15.2, 15.3, 15.4_

- [x] 10. Checkpoint - Milestone reachable
  - Run `pnpm typecheck` and `pnpm test`. Ensure all tests pass, ask the user if questions arise.

- [x] 11. Dev launcher, LAN detection and TLS
  - [x] 11.1 Implement `scripts/lib/lan.mjs` and `scripts/lib/env.mjs`
    - `pickLanIPv4(interfaces)`: first non-internal private-range IPv4 from a non-excluded interface, otherwise `undefined`
    - `parseDevEnv(env)`: documented defaults for unset or empty values, delegating relay variables to `parseRelayConfig`. Invalid values return errors naming the variable and value. `DEV_TLS` is tri-state (unset auto, `1` required, `0` off)
    - _Requirements: 11.7, 11.8, 11.9, 11.10_
  - [x] 11.2 Implement `gen-certs.mjs`, `dev.mjs` and the Vite dev configs
    - `pnpm certs` uses `openssl` to create a local CA and a leaf with SANs `localhost`, `127.0.0.1` and the LAN IPv4, EKU `serverAuth`, validity of at most 825 days, written to `.certs/`
    - `pnpm dev` validates env, errors with the missing file name and `pnpm certs` when `DEV_TLS=1` and files are missing, builds `protocol`, `core` and `relay`, and spawns relay, controller and demo with the `VITE_*` variables
    - Wait up to 30 s for the ports, print the LAN IPv4 and the Controller_App URL within 5 s, warn and fall back to `localhost` when no LAN address exists
    - On a child failure, print its name and exit code, stop the others within 5 s (SIGTERM, then SIGKILL) and exit non-zero
    - Vite configs for controller and demo use `host: true`, `strictPort: true` and optional `https`, with dev aliases to package sources
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.6, 11.7, 11.8, 15.1_
  - [x] 11.3 Write tests for environment parsing, LAN selection, launcher and certificates
    - **Property 28: Environment parsing**
    - **Property 29: LAN address selection**
    - Launcher tests with fake child processes. Certificate SAN test through `openssl x509 -text` in a temp directory
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.7, 11.8, 11.9, 11.10**

- [x] 12. Remaining integration tests
  - [x] 12.1 Write fake-timer integration tests
    - Relay with `sweepIntervalMs: 0`, a fake clock and manual `sweep()`
    - Cover token reuse rejection, token expiry, reconnect with a valid secret, reconnect with an invalid secret, host grace expiry and session expiry
    - _Requirements: 12.5, 5.4, 5.5, 8.4, 8.5, 8.9, 8.10_
  - [x] 12.2 Write the latency integration test
    - 200 sequential `button.fire` events on loopback, median under 50 ms and p95 under 100 ms
    - _Requirements: 6.10, 12.6_
  - [x] 12.3 Write adapter behavior integration tests
    - **Property 21: Relay survival under arbitrary input** (adapter layer, real `ws` clients, size-biased generator up to 1 MiB)
    - Origin 403 when an allowlist is set, `/health` count, oversize frame closes with 1009 while other connections stay open (verifies assumption A1), shutdown closes with 1001 and exits within 5 s, and bind failure message
    - **Validates: Requirements 9.6, 9.8, 9.9, 9.10, 9.11, 11.12**

- [x] 13. Steering documents and documentation
  - [x] 13.1 Write the five steering files in `.kiro/steering/`
    - `product.md`, `architecture.md`, `coding-standards.md`, `testing.md` (listing the Phase 1 properties by name) and `browser-compatibility.md`
    - Plain Markdown. Use front matter only with documented `inclusion` values, and `fileMatchPattern` for `fileMatch`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9_
  - [x] 13.2 Write `README.md`
    - Name, tagline (1 to 120 characters), one-paragraph description and Phase 1 status note, in that order
    - Prerequisites with minimum Node and pnpm versions. Copy-pasteable install, dev, build and test commands. The numbered pairing steps
    - Troubleshooting entries for different networks, firewall (naming the ports), untrusted certificate, expired QR code, `session_full` and WebSocket failures (naming the ports)
    - Section listing later phases labelled "out of scope for the current release"
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.8_
  - [x] 13.3 Write `docs/protocol.md`
    - Each message kind with direction, fields (type, required) and error codes with a one-line meaning
    - Document the refresh and host-resume overloads
    - _Requirements: 13.6, 13.7_
  - [x] 13.4 Write `docs/smoke-test.md`
    - Numbered real-phone steps with expected results: session creation, QR or URL scan, join, `button.fire` delivery, reconnect after network interruption, session expiry
    - _Requirements: 12.9, 15.1, 15.2, 15.3, 15.4_
  - [x] 13.5 Write `docs/dev-tls.md`
    - Step-by-step CA install and trust on iOS and Android, how to verify there is no certificate warning, and mkcert as an alternative
    - _Requirements: 11.3, 11.5_
  - [x] 13.6 Write the docs drift test
    - Fail if any message kind, payload field or error code from the schemas is missing from `docs/protocol.md`
    - Add content checks for the README and steering files
    - _Requirements: 13.6, 13.7, 14.1, 14.4, 14.5, 14.6, 14.7, 14.8_

- [x] 14. Final checkpoint - Phase 1 complete
  - Run `pnpm typecheck`, `pnpm lint` and `pnpm test`, and confirm 0 failed and 0 skipped tests. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate universal correctness properties, and unit and integration tests validate specific examples and edge cases
- The real-phone QR scan is covered only by the manual checklist in `docs/smoke-test.md` (design assumption G6)
- Design assumptions A1 (ws close code 1009), A2 (Vite `server.https`) and A3 (`openssl` on `PATH`) must be confirmed during implementation

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "2.1"] },
    { "id": 3, "tasks": ["2.2", "2.3", "2.4"] },
    { "id": 4, "tasks": ["2.5", "3.1", "6.1", "6.3"] },
    { "id": 5, "tasks": ["3.2", "6.2", "6.4", "6.7"] },
    { "id": 6, "tasks": ["3.3", "6.5", "6.6", "6.8", "7.1", "8.1"] },
    { "id": 7, "tasks": ["3.4", "3.5", "3.6", "3.7", "3.8", "3.9", "5.1", "7.2", "8.2", "11.1", "13.1", "13.3", "13.4"] },
    { "id": 8, "tasks": ["9.1", "11.2", "12.1", "12.2", "12.3"] },
    { "id": 9, "tasks": ["11.3", "13.2", "13.5"] },
    { "id": 10, "tasks": ["13.6"] }
  ]
}
```
