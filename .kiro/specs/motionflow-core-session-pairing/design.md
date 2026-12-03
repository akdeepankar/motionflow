# Design Document

## Overview

This document designs Phase 1 of MotionFlow ("MotionFlow Core and Session Pairing"): a pnpm monorepo, a Zod-validated shared protocol, a WebSocket relay with a transport-agnostic session manager, QR-code pairing, a host SDK (`createMotion`, `motion.on/start/stop`), a phone controller web app with one "Fire" button, a desktop demo page, secure local development, tests, and docs. The covered milestone is: desktop page shows a QR code, phone scans it, controller connects, user presses Fire, desktop reacts immediately.

### Key design decisions

| # | Decision | Rationale |
|---|----------|-----------|
| D1 | Relay session logic is a **pure state machine** (`SessionManager`) that takes `(connId, input, now)` and returns a list of **effects** (`send`, `close`, `log`). Time and randomness are injected (`Clock`, `RandomSource`). The `ws` server is a thin adapter that executes effects. | Property tests drive the core deterministically with no sockets or timers (Req 7.3, 8.7, 9.8). A different transport can be added without touching session rules. |
| D2 | Every message uses one envelope `{ v, type, payload }`. A declarative **route table** in `@motionflow/protocol` states, per message kind, its allowed sender role and its destination (host, controllers, relay-only). | Later specs add a kind by adding a schema and a table row. The relay core contains no per-kind routing code for forwarded kinds. |
| D3 | `input.event` is opaque to the relay beyond schema validation: it forwards by `name` without knowing names. | Specs 2 and 3 add new input names (`joystick.move`, `motion.tilt`) with no relay change. |
| D4 | The controller-side connection logic is a framework-agnostic `ControllerClient` exported from `@motionflow/core/controller`. The host SDK and `ControllerClient` share one internal reconnecting-connection module. | Spec 2 (renderer) and spec 3 (sensors) call `client.send(...)` and subscribe to client events. React is only used for the Phase 1 UI shell in `controller`. |
| D5 | The Demo_Page is a new workspace `demo` (vanilla TypeScript + Vite, no React). | See "Demo_Page placement" below. |
| D6 | Host event typing uses an exported interface `MotionEventMap` that later specs extend by TypeScript declaration merging. | Req 10.16 holds (names outside the map fail type checking) and extension needs no change to `core`. |
| D7 | QR rendering uses the `qrcode` package's `create()` for the module matrix. MotionFlow renders the SVG itself. | One dependency, deterministic output, and the matrix can be asserted in tests. |
| D8 | No ESLint. Boundary and "no horror identifiers" checks are one dependency-free Node script (`scripts/check-boundaries.mjs`, run by `pnpm lint`). Dev tooling scripts are plain `.mjs` with JSDoc types checked by `tsc --checkJs`. | Req 1.8 limits dependencies. Plain `.mjs` runs on Node without a TS runner. |

### Demo_Page placement

The Demo_Page lives in **`demo`**, a separate workspace that depends only on the public exports of `@motionflow/core`.

- It is not framework code, so it must not live in `packages/*`. Packages are published and must stay free of demo UI.
- It must not live in `controller` (that is the phone app) or `apps/haunted-survival` (spec 5 demo, game-specific).
- Being an app, it is subject to the same "public exports only" lint rule as `apps/haunted-survival` (Req 1.10). That makes it a continuous proof that the public SDK is sufficient.
- It uses vanilla TypeScript to show that the host SDK has no React dependency. The `react` dependency is needed only by `controller`.
- Req 1.1 lists required directories and does not forbid additional ones, so adding `demo` is compatible. `pnpm-workspace.yaml` uses the globs `packages/*`, `services/*` and `apps/*`.

### Research findings and verified assumptions

Lookups were made against official documentation where possible.

| Topic | Finding | Source | Effect on design |
|-------|---------|--------|------------------|
| `ws` `maxPayload` | Option on `WebSocketServer`. Default 100 MiB. `0` disables the limit. A message beyond the limit raises error code `WS_ERR_UNSUPPORTED_MESSAGE_LENGTH`. | [ws API docs](https://github.com/websockets/ws/blob/master/doc/ws.md) | Relay sets `maxPayload` to `MAX_FRAME_BYTES` (default 1,048,576). The close code 1009 sent on overflow is standard RFC 6455 behavior of `ws`; the docs lookup did not state the number. **Assumption A1**: verified by an integration test (Req 9.11). |
| `ws` `verifyClient` | Documented as discouraged. The docs recommend authenticating in the HTTP server's `upgrade` event with `noServer: true`. | [ws API docs](https://github.com/websockets/ws/blob/master/doc/ws.md) | Origin check (Req 9.6) runs in the `upgrade` handler. A rejected request gets `HTTP/1.1 403` and the socket is destroyed. |
| `ws` close timeout | `closeTimeout` defaults to 30000 ms. | same | Graceful shutdown (Req 9.9, 5 s) cannot rely on the default. The adapter calls `terminate()` on sockets still open 2 s after `close(1001)`. |
| `ws` UTF-8 validation | `skipUTF8Validation` option exists. | same | Relay sets it to `true` and validates UTF-8 in the core with `TextDecoder({ fatal: true })`. Invalid UTF-8 then yields `invalid_message` (Req 9.1) instead of a protocol-level close by `ws`. |
| Vite HTTPS and LAN | `server.https` takes Node TLS options (`key`, `cert`); `server.host: true` listens on all addresses; host-header checking (`allowedHosts`) is skipped when HTTPS is used, and IP addresses are always allowed. | [Vite server options](https://vite.dev/config/server-options) | Controller and demo dev servers use `server: { host: true, strictPort: true, https: { key, cert } }`. **Assumption A2**: the pinned Vite major version still accepts `server.https` as TLS options; confirm at implementation time. |
| QR library | `qrcode` documents a browser API (`create`, `toCanvas`, `toDataURL`, `toString`). `create(text, options)` returns `{ modules, version, errorCorrectionLevel, maskPattern, segments }`. It supports byte-mode data and error-correction levels L/M/Q/H. | [node-qrcode README](https://github.com/soldair/node-qrcode/blob/master/README.md) | `qrcode` + `@types/qrcode` is the single QR dependency. Rendering from `create().modules` avoids canvas and DOM requirements. Alternatives (`qrcode-generator`, `uqr`) were not evaluated in depth. |

Content from the sources above was paraphrased for licensing compliance.

### Assumptions and requirement gaps (to confirm)

These are choices the design makes where the approved requirements are silent or ambiguous. `requirements.md` is not modified.

1. **G1, host token refresh and host resume have no message kinds.** Req 2.1 fixes the kind list and Req 2.9 rejects other kinds. The design overloads existing kinds:
   - Token refresh (Req 3.7) is `session.create` with `payload.refresh = { sessionId, hostCredential }`. The reply is `session.created` carrying the new token and expiry.
   - Host resume (Req 8.8, 10.10) is `session.reconnect` with `payload.role = "host"`. The reply is `session.joined` with `role: "host"` and the list of currently connected `deviceIds`.
2. **G2, `react-dom`.** Req 1.8 lists `react` but React in a browser needs `react-dom`. The design treats `react-dom` as part of "react". No `@vitejs/plugin-react` is used; Vite's esbuild transform with `jsx: "automatic"` compiles JSX.
3. **G3, secure transport vs clean clone.** Req 5.1 says "secure WebSocket", Req 15.1 requires `pnpm dev` to work on a clean clone. `DEV_TLS` is tri-state: unset means "use TLS if `.certs/` exists, otherwise plain HTTP/WS with a printed notice"; `1` requires TLS (Req 11.4 error if missing); `0` forces plain. The README tells users to run `pnpm certs` for phone use.
4. **G4, sweep timing.** Req 8.9 and 9.4 need about 1 s precision while Req 8.12 only requires a sweep every 10 s. The default sweep interval is 250 ms (configurable, never above 10 s).
5. **G5, "content unchanged" (Req 6.3).** Zod strips unknown top-level keys. A forwarded `input.event` is the validated message re-encoded, so extra keys (such as a smuggled `sessionId`, Req 7.2) are dropped.
6. **G6, QR decoding.** Req 4.4 asks that a QR code decodes to the Pairing_URL. A decoder library would breach Req 1.8. Tests instead assert that `qrcode.create(url)` carries the URL bytes in its segments and that the SVG path reproduces the module matrix. A real scan is covered by the manual smoke checklist (Req 12.9).
7. **G7, `input.event` field location.** Req 2.3 and the path example `payload.name` (Req 2.6) are read as: every message is `{ v, type, payload }`, and the `input.event` payload object holds `name`, `payload`, `timestamp`, `deviceId`. The inner `payload` (the user data) is a JSON object of at most 8192 bytes.
8. **G8, host state after the last device leaves.** Req 10.11 maps "no devices" to `waiting_for_device`. The design applies the same rule when the last device disconnects while `active`.
9. **G9, error codes beyond the Req list.** `not_joined` (input from an unjoined connection, Req 7.4) and `invalid_message` (malformed event, Req 6.4) are used; no extra code is introduced for "invalid event".
10. **G10, device records and capacity.** `session_full` (Req 5.13) counts device records, including disconnected devices that may still reconnect. A `session.join` with a Device_Id that already has a record replaces that record, rotates its reconnect secret, and closes any old connection.
11. **G11, activity.** Any valid message from an authenticated connection, including `ping`, counts as Session traffic for the Session_TTL.

## Architecture

### Monorepo layout and dependency rules

```
motionflow/
├─ packages/
│  ├─ protocol/         zod schemas, encode/decode, route table, pairing-URL helpers (isomorphic, only dep: zod)
│  ├─ core/             host SDK (motion, createMotion), ./controller (ControllerClient), ./qr (qrSvg); dep: protocol, qrcode
│  ├─ sensors/          empty in Phase 1
│  ├─ controller-ui/    empty in Phase 1
│  └─ react/            empty in Phase 1
├─ services/relay/      session core + ws adapter + config + main; deps: protocol, ws
├─ apps/
│  ├─ controller/       React + Vite phone app; deps: core/controller, protocol, react, react-dom
│  ├─ demo/             vanilla TS + Vite desktop page; deps: core
│  └─ haunted-survival/ empty in Phase 1
├─ tests/{integration,properties}/
├─ scripts/             dev.mjs, gen-certs.mjs, check-boundaries.mjs, lib/*.mjs
├─ docs/                protocol.md, smoke-test.md, dev-tls.md
└─ .kiro/{agents,hooks,steering,specs,settings,powers}/
```

Dependency direction (enforced by `pnpm lint`, Req 1.10): `apps/*` → `packages/*` public exports only; `core` → `protocol`; `relay` → `protocol`; `protocol` → `zod` only. No package imports from `apps/*`. `protocol` uses no Node-only or browser-only API (Req 2.12): it uses `TextEncoder` and `TextDecoder`, which exist in both.

### Component diagram

```mermaid
flowchart LR
  subgraph Desktop browser
    Demo[demo] --> Host["@motionflow/core\nmotion / createMotion"]
    Host --> QR["@motionflow/core/qr\nqrSvg"]
  end
  subgraph Phone browser
    Ctl[controller\nReact shell] --> CC["@motionflow/core/controller\nControllerClient"]
  end
  subgraph Relay service
    Adapter["ws adapter\n(upgrade, origin, maxPayload,\nHTTP /health, shutdown)"] --> Core["SessionManager (pure)\nGuard + Router + Sessions"]
  end
  Host -- "WSS: session.create / reconnect" --> Adapter
  CC -- "WSS: session.join / input.event" --> Adapter
  Adapter -- "input.event, device.*" --> Host
  Host --> P["@motionflow/protocol"]
  CC --> P
  Core --> P
```

### Phase 1 message flow (happy path)

```mermaid
sequenceDiagram
  participant D as Demo_Page
  participant H as Motion_Host_API
  participant R as Relay
  participant C as Controller_App
  D->>H: motion.start()
  H->>R: session.create
  R-->>H: session.created (sessionId, hostCredential, pairingToken, expiresAt)
  H-->>D: resolves Pairing_URL (token in #fragment)
  D->>D: render QR + text + countdown
  C->>C: read #s,#t; replaceState (remove fragment)
  C->>R: session.join (sessionId, pairingToken, deviceId)
  R-->>C: session.joined (reconnectSecret)
  R-->>H: device.connected (deviceId)
  H-->>D: handlers for device.connected
  C->>R: input.event name=button.fire
  R-->>H: input.event (same content)
  H-->>D: handlers for button.fire (counter +1, flash)
```

### Host state machine (Req 10.3–10.12)

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> connecting: start()
  connecting --> waiting_for_device: session.created
  connecting --> closed: timeout 10s / error
  waiting_for_device --> active: device.connected
  active --> waiting_for_device: last device.disconnected
  waiting_for_device --> reconnecting: socket drop
  active --> reconnecting: socket drop
  reconnecting --> active: resumed, devices >= 1
  reconnecting --> waiting_for_device: resumed, devices = 0
  reconnecting --> closed: 10 attempts failed / unauthorized
  waiting_for_device --> closed: stop()
  active --> closed: stop()
  reconnecting --> closed: stop()
  closed --> [*]
```

### Extension points for later specs

| Later spec | How it extends Phase 1 | Phase 1 element that makes this additive |
|-----------|------------------------|-----------------------------------------|
| 2: controller schemas/renderer, joystick, gestures | Renders layouts in `packages/controller-ui`; calls `ControllerClient.send(name, payload)`. A layout can be delivered with a new kind (`layout.set`, host→controllers). | `input.event` is name-opaque (D3); route table (D2). |
| 3: sensors, `registerMode`/`setMode` | `packages/sensors` samples sensors and calls `client.send("motion.tilt", …)`. `setMode` adds kind `mode.set` (host→controllers) and `motion.registerMode/setMode` methods on the same `Motion` object. The connection and session stay open, so no reconnect is needed. | `Motion` is a facade over a long-lived `HostSession`; adding methods and kinds touches no lifecycle code. Controller client exposes `on("message")` for new kinds. |
| 4: host→phone feedback | Adds kind `feedback.play` (host→controllers or one device) and `motion.feedback(...)`. | Route table destination `controllers` and `device` already supported by the Router. |
| 5: Haunted Survival | Uses only `@motionflow/core` exports. | Public `exports` map and lint rule (Req 1.10, 10.15). |

The route table has the shape `{ [kind]: { from: "host" | "controller" | "any" | "none", to: "relay" | "host" | "controllers" | "device", auth: "host-credential" | "pairing" | "reconnect" | "registered" | "none" } }`. Phase 1 rows: `session.create`, `session.join`, `session.reconnect`, `ping` handled by the relay; `input.event` routes `controller → host`; `device.*` and `session.*` replies originate from the relay.

## Components and Interfaces

### 1. `@motionflow/protocol`

Zod schemas, inferred types, `encode`, `decode`, constants, route table, pairing-URL helpers.

```ts
export const PROTOCOL_VERSION = 1 as const;
export const MAX_MESSAGE_BYTES = 16384;
export const MAX_INPUT_PAYLOAD_BYTES = 8192;

export const ErrorCode = z.enum([
  "invalid_message", "unauthorized", "capacity_exceeded", "token_used",
  "token_expired", "invalid_pairing", "session_full", "device_mismatch",
  "session_closed", "rate_limited", "not_joined",
]);

// Envelope: every message is { v: 1, type, payload }
export type Message = z.infer<typeof MessageSchema>;         // discriminated union on `type`
export type MessageOf<K extends MessageKind> = Extract<Message, { type: K }>;

export type DecodeError =
  | { code: "invalid_json" }
  | { code: "invalid_message"; issues: { path: string; message: string }[] }
  | { code: "unsupported_version"; version: number }
  | { code: "message_too_large"; bytes: number };
export type DecodeResult = { ok: true; message: Message } | { ok: false; error: DecodeError };

export function encode(message: Message): string;
export function decode(text: string): DecodeResult;          // never throws

export interface PairingParams { sessionId: string; pairingToken: string }
export function buildPairingUrl(controllerBaseUrl: string, p: PairingParams): string;  // #s=<id>&t=<token>
export function parsePairingUrl(url: string): PairingParams | null;
export function parsePairingFragment(hash: string): PairingParams | null;              // used by Controller_App
export const MESSAGE_ROUTES: Record<MessageKind, RouteRule>;
```

Message payloads (all objects use Zod default strip mode):

| Kind | Payload fields |
|------|----------------|
| `session.create` | `refresh?: { sessionId: string; hostCredential: string }` |
| `session.created` | `sessionId`, `hostCredential`, `pairingToken`, `pairingExpiresAt` (epoch ms) |
| `session.join` | `sessionId`, `pairingToken`, `deviceId` |
| `session.joined` | `sessionId`, `role: "controller" \| "host"`, `deviceId?`, `reconnectSecret?` (controller), `deviceIds?: string[]` (host resume) |
| `session.reconnect` | `{ role: "controller", sessionId, deviceId, reconnectSecret }` or `{ role: "host", sessionId, hostCredential }` |
| `session.error` | `code: ErrorCode`, `message?: string`, `path?: string` (never echoes secrets) |
| `device.connected` / `device.disconnected` | `deviceId` |
| `input.event` | `name`, `payload`, `timestamp`, `deviceId` (constraints per Req 2.3) |
| `ping` / `pong` | `ts: number` |

`decode` order (Req 2.5–2.9): (1) if UTF-8 byte length of the text exceeds 16384 → `message_too_large`, before parsing; (2) `JSON.parse` failure → `invalid_json`; (3) if the value is an object whose `v` is an integer other than 1 → `unsupported_version`, without validating other fields; (4) Zod validation; an unknown `type` yields `invalid_message` with path `type`; each Zod issue becomes `{ path: "payload.name", message }`.

### 2. Relay session core (`services/relay/src/core`)

Pure TypeScript with no `node:` imports.

```ts
export interface Clock { now(): number }                       // ms
export interface RandomSource { bytes(n: number): Uint8Array }  // CSPRNG in prod, seeded PRNG in tests
export type ConnId = string;                                    // assigned by the adapter

export type Effect =
  | { kind: "send"; conn: ConnId; message: Message }
  | { kind: "close"; conn: ConnId; code: number; reason: string }
  | { kind: "log"; event: LogEvent };                           // LogEvent has no field that can hold a secret

export interface RelayLimits {
  maxSessions: number;            // 1000
  maxControllersPerSession: number; // 4
  pairingTtlMs: number;           // 120_000
  sessionTtlMs: number;           // 1_800_000
  hostGraceMs: number;            // 30_000, allowed 1_000..300_000
  handshakeTimeoutMs: number;     // 10_000
  rateLimitPerSecond: number;     // 60, allowed 1..10_000
  invalidLimit: number;           // 5 per 10_000 ms
}

export class SessionManager {
  constructor(limits: RelayLimits, deps: { clock: Clock; random: RandomSource });
  openConnection(conn: ConnId): Effect[];
  receive(conn: ConnId, frame: { data: Uint8Array; isBinary: boolean }): Effect[];
  closeConnection(conn: ConnId): Effect[];     // also called when ws closes with 1009
  sweep(): Effect[];                           // expiry, grace, TTL, handshake deadlines
  readonly activeSessionCount: number;
}
```

Internal pipeline for `receive`:

1. **Guard** (per connection): rolling 1 s window of timestamps for the rate limit. If the count exceeds the limit, emit `session.error rate_limited` and stop; this does not count as invalid (Req 9.3). Binary frames and decode failures are "invalid": append to a rolling 10 s window; on the sixth, send `session.error invalid_message` and `close 1008` (Req 9.2).
2. **Decode**: `TextDecoder({ fatal: true })`, then `decode`. Failure yields `session.error invalid_message` and no state change (Req 9.1).
3. **Router**: looks up `MESSAGE_ROUTES[type]`. Checks sender role and the connection's binding. A wrong role yields `unauthorized` (host-only) or `not_joined` (controller-only from an unjoined connection).
4. **Handlers**: `handleCreate`, `handleJoin`, `handleReconnect`, `handleInput`, `handlePing`. Generic forwarding for routed kinds is done by the Router.
5. **Touch**: updates `session.lastActivityAt` for authenticated traffic (G11).

Secret handling: Session_Id, Pairing_Token and reconnect secrets are 16 or more random bytes encoded base64url; the Host_Credential is 32 bytes. Each value comes from its own `random.bytes` call. Comparisons use a constant-time XOR-accumulate compare implemented in the core (so the core needs no `node:crypto`).

Join evaluation order (Req 5.3–5.6, 5.13) so that results are identical for unknown session and wrong token:

1. Session missing, or token does not equal the active token and is not in `usedTokens` → `invalid_pairing`.
2. Token in `usedTokens` → `token_used`.
3. `now > pairing.expiresAt` → `token_expired`.
4. Device records at the limit and the Device_Id has no record → `session_full` (token not consumed).
5. Otherwise consume the token (add to `usedTokens`), register the device, reply `session.joined`, send `device.connected` to the host.

A token superseded by a refresh and never used is no longer the active token, so it is rejected as `invalid_pairing` (Req 3.7).

### 3. Relay ws adapter (`services/relay/src`)

```ts
export interface RelayOptions extends RelayConfig { clock?: Clock; random?: RandomSource; logger?: Logger }
export function createRelay(opts: RelayOptions): {
  listen(): Promise<{ host: string; port: number }>;   // rejects with named host/port on EADDRINUSE (Req 11.12)
  close(): Promise<void>;                              // 1001 to all, terminate after 2 s
  sweep(): void;                                       // manual sweep for tests (sweepIntervalMs = 0 disables the timer)
  readonly sessionCount: number;
};
```

- `http.createServer` (or `https.createServer` with `{ key, cert }` when TLS is on) + `new WebSocketServer({ noServer: true, maxPayload, skipUTF8Validation: true })`.
- `upgrade` handler: if `allowedOrigins` is non-empty and the `Origin` header is absent or not an exact match → write `HTTP/1.1 403 Forbidden` and destroy the socket (Req 9.6). Otherwise `handleUpgrade`, assign a `ConnId`, call `openConnection`.
- `message` event → `core.receive(conn, { data, isBinary })` and execute effects synchronously in order (needed for the 20 ms forward budget, Req 6.3).
- `close` event → `core.closeConnection(conn)`. A close with code 1009 caused by `maxPayload` goes through the same path; other connections are untouched (Req 9.11).
- `setInterval(sweep, sweepIntervalMs)`, default 250 ms; the timer is `unref`'d.
- `GET /health` → `200 {"activeSessions": n}`; any other path → 404.
- Signals: `main.ts` handles SIGINT/SIGTERM by calling `close()`; forced exit after 5 s.
- Logger: `Logger.log(event: LogEvent)`; `LogEvent` is `{ event: string; conn?: string; code?: string; sessionRef?: string }` where `sessionRef` is the first 6 characters of a Session_Id. The type has no field for credentials, tokens or secrets (Req 9.7).
- Close codes: 1008 (policy: handshake timeout, invalid-message flood), 1001 (shutdown), 1009 (ws, oversize frame), 1000 (normal after `session_closed`), 4001 (application code: connection replaced by newer one for the same Device_Id or host).

### 4. Host SDK (`@motionflow/core`)

```ts
export interface MotionOptions {
  relayUrl: string;                 // ws:// or wss://
  controllerUrl: string;            // absolute http(s) URL of Controller_App
  startTimeoutMs?: number;          // default 10_000
  webSocketFactory?: (url: string) => WebSocketLike;   // default: globalThis.WebSocket
}
export type MotionState = "idle" | "connecting" | "waiting_for_device" | "active" | "reconnecting" | "closed";
export type Unsubscribe = () => void;

export interface MotionEventMap {                       // extended by later specs via declaration merging
  "button.fire": InputEvent<"button.fire">;
  "device.connected": DeviceEvent;
  "device.disconnected": DeviceEvent;
  error: MotionError;
}
export interface InputEvent<N extends string = string> { name: N; payload: Record<string, JsonValue>; timestamp: number; deviceId: string }
export interface DeviceEvent { deviceId: string }

export interface Motion {
  readonly state: MotionState;
  readonly pairing: { url: string; expiresAt: number } | null;
  start(): Promise<string>;                  // resolves the Pairing_URL
  refreshPairing(): Promise<string>;         // new Pairing_Token; invalidates earlier unused ones
  stop(): Promise<void>;
  on<K extends keyof MotionEventMap>(name: K, handler: (e: MotionEventMap[K]) => void): Unsubscribe;
}
export function createMotion(options: MotionOptions): Motion;   // throws MotionError("invalid_option") synchronously
export const motion: Motion & { configure(options: MotionOptions): void };  // lazy default; configure only while idle

export class MotionError extends Error { readonly code: string; readonly cause?: unknown }
```

Internal structure (all behind the `exports` map, no deep imports; Req 10.15):

- `internal/connection.ts`: reconnecting WebSocket wrapper shared with the controller client. It takes a `WebSocketLike` factory, a backoff policy `{ baseMs, capMs, maxAttempts? }`, and emits `open`, `message(text)`, `close`. Backoff delay for attempt `n` (0-based) is `min(baseMs * 2^n, capMs)`. Host policy: 1000, 30000, 10 attempts. Controller policy: 500, 5000, unlimited.
- `internal/event-bus.ts`: ordered handler lists per name. `emit` calls each handler in registration order inside try/catch; a thrown error is re-emitted on `error`, or `console.error` when no `error` handler exists (Req 6.6, 10.13). Unsubscribe is idempotent.
- `internal/host-session.ts`: owns state, credential, device set, pairing info. Implements start/stop/refresh/resume.
- `validate.ts`: `validateOptions` (syntactic, throws) and `assertPairingBase(relayUrl, controllerUrl)`. If the relay host is not loopback (`localhost`, `127.0.0.1`, `::1`) and the controller host is `localhost` or `127.0.0.1`, `start()` rejects with `MotionError("invalid_controller_url")` before connecting, leaves state `idle`, and no QR is produced (Req 4.8, 4.9). The Demo_Page shows the error.
- Subpath `@motionflow/core/qr`: `qrSvg(text: string, opts?: { margin?: number; ecc?: "M" | "Q" }): string` builds one `<path>` from `QRCode.create(text, { errorCorrectionLevel }).modules`. `qrcode` is imported only here.
- Subpath `@motionflow/core/controller`: see next section.

`on(name, …)` for unknown runtime names still works at runtime (a handler list is created) so that later specs and untyped hosts do not break, but TypeScript rejects names outside the map (Req 10.16).

### 5. Controller client (`@motionflow/core/controller`)

```ts
export type ControllerStatus = "idle" | "connecting" | "joining" | "connected" | "reconnecting" | "failed";
export interface ControllerClientOptions {
  relayUrl: string; sessionId: string; pairingToken: string; deviceId: string;
  webSocketFactory?: (url: string) => WebSocketLike;
}
export interface ControllerClient {
  readonly status: ControllerStatus;
  readonly lastError: { code: ErrorCode | "connection_lost" } | null;
  connect(): void;                                       // opens socket; sends session.join within 2 s of open
  retry(): void;                                         // fresh socket, one session.join with original params
  send(name: string, payload?: Record<string, JsonValue>): boolean;   // false if not connected; sends nothing
  onStatus(handler: (s: ControllerStatus) => void): Unsubscribe;
  onMessage(handler: (m: Message) => void): Unsubscribe; // hook for later specs (mode.set, feedback.play)
  close(): void;
}
export function getOrCreateDeviceId(storage: Pick<Storage, "getItem" | "setItem">, random: () => Uint8Array): string;
```

- After `session.joined` the client keeps `reconnectSecret` in memory. On an unexpected close it reconnects with backoff 500 ms, 1 s, 2 s, 4 s, 5 s, 5 s, … and sends `session.reconnect`. It stops on `unauthorized` or `session_closed` and moves to `failed`.
- `session.error` with `token_used`, `token_expired`, `invalid_pairing`, `session_full` moves to `failed` with `lastError.code` set; the UI shows the retry action. `retry()` sends `session.join` once, using the original URL params held in memory.
- `getOrCreateDeviceId` uses `crypto.randomUUID()` when available, otherwise 16 bytes from `crypto.getRandomValues` as hex. This matters because `randomUUID` needs a secure context and Phase 1 may run over plain HTTP on a LAN address. Key: `motionflow.deviceId`.

### 6. Controller_App (`controller`)

React shell with three parts: `App` (reads the fragment with `parsePairingFragment`, then immediately `history.replaceState(null, "", pathname + search)`; renders the "scan the QR code" message and opens no socket when params are missing), `useControllerClient` hook, and presentational `StatusBar` and `FireButton`.

- Status text: `Connected` when `connected`; `Disconnected` when `reconnecting` or `failed`; `Connecting…` for `connecting` and `joining`. Retry button shown for `failed` and for an initial connection failure.
- `FireButton`: one button labelled "Fire", minimum 96 × 96 CSS px, `disabled` unless status is `connected`. Press handler calls `client.send("button.fire", {})` once (use `onPointerDown` guarded against double fire from the following click).
- Plain-language error text per code (Req 5.8).
- Relay URL comes from `import.meta.env.VITE_RELAY_URL`, injected by the dev launcher. Fallback: `${wss|ws}://${location.hostname}:${VITE_RELAY_PORT}`.

### 7. Demo_Page (`demo`)

Vanilla TS module with a small `render()` function and DOM nodes: QR container, Pairing_URL text, countdown, device list, counter, flash overlay, error panel with retry.

- On load: `createMotion({ relayUrl, controllerUrl })` from `VITE_RELAY_URL` and `VITE_CONTROLLER_URL`, `start()`, then `qrSvg(url)`.
- 1 s `setInterval` updates the remaining whole seconds from `motion.pairing.expiresAt`. On expiry, call `refreshPairing()` and re-render within 2 s; if it fails or takes more than 5 s, show "could not refresh the pairing code" with a Retry button (Req 4.5–4.7).
- `motion.on("button.fire", …)` increments the counter by 1 and toggles a CSS class for 200 ms. `device.connected` and `device.disconnected` update the device list (Req 15.2).
- If `start()` fails or no QR appears within 3 s, show an error with the reason; the page stays responsive, counter 0 (Req 15.6).

### 8. Dev tooling (`scripts/`)

| Script | Responsibility |
|--------|----------------|
| `lib/lan.mjs` | `pickLanIPv4(interfaces)`: first non-internal IPv4 in a private range (10/8, 172.16/12, 192.168/16) whose interface name does not start with `docker`, `br-`, `veth`, `utun`, `vmnet`. Returns `undefined` when none. |
| `lib/env.mjs` | `parseDevEnv(env)` returns `{ ok: true, config } \| { ok: false, errors: [{ variable, value, reason }] }`. Delegates relay variables to `parseRelayConfig` from `services/relay`. Defaults: `RELAY_HOST=0.0.0.0`, `RELAY_PORT=8787`, `CONTROLLER_PORT=5173`, `DEMO_PORT=5174`, `PAIRING_TTL_SECONDS=120`, `SESSION_TTL_SECONDS=1800`, `HOST_GRACE_SECONDS=30`, `MAX_SESSIONS=1000`, `MAX_CONTROLLERS=4`, `RATE_LIMIT_PER_SECOND=60`, `MAX_FRAME_BYTES=1048576`, `SWEEP_INTERVAL_MS=250`, `ALLOWED_ORIGINS` (default: the controller and demo origins), `DEV_TLS` (tri-state). Empty or unset means default. |
| `gen-certs.mjs` (`pnpm certs`) | Uses the system `openssl` to create `.certs/ca.pem` (local CA), and `.certs/server.pem` and `.certs/server-key.pem` signed by it, with SANs `DNS:localhost`, `IP:127.0.0.1` and the detected LAN IPv4. Leaf has EKU `serverAuth` and validity of at most 825 days (iOS requirement). **Assumption A3**: `openssl` (OpenSSL or LibreSSL 3.1+) is on `PATH`. `docs/dev-tls.md` documents mkcert as an alternative and the iOS/Android CA install steps. |
| `dev.mjs` (`pnpm dev`) | Validates env; checks TLS files when `DEV_TLS=1` (error names the file and `pnpm certs`, exit 1, nothing started); runs `pnpm build` for `protocol`, `core` and `relay`; spawns relay (`node services/relay/dist/main.js`), controller (`vite`), demo (`vite`) with `VITE_RELAY_URL`, `VITE_CONTROLLER_URL`, `VITE_RELAY_PORT`; polls TCP ports until listening (30 s limit); prints LAN IPv4 and the full Controller_App URL within 5 s of the last server being ready; prints a warning and uses `localhost` when no LAN address exists; if any child exits non-zero, prints its name and exit code, sends SIGTERM to the rest (SIGKILL after 5 s), exits non-zero. |
| `check-boundaries.mjs` (`pnpm lint`) | Walks `apps/*/src/**` and reports any import specifier that reaches into another workspace's `src` (patterns `../…/packages/*/src`, `@motionflow/*/src`, any deep path not in the package `exports`). Also scans `packages/core`, `packages/protocol`, `services/relay` source for the horror terms (Req 1.11). Prints file and import path, exits 1. |

Vite config for controller and demo: `server: { host: true, port, strictPort: true, https }` where `https` is set only when TLS is active, and `esbuild: { jsx: "automatic" }` for the controller. In dev, an alias maps `@motionflow/protocol` and `@motionflow/core` to their `src` for hot reload. **Assumption A4**: relay code changes need a manual `pnpm dev` restart (no `tsc --watch` process; keeps the launcher at three processes, Req 11.1).

### 9. Docs and steering

- `docs/protocol.md`: every kind with direction, fields (type, required) and error codes. `tests/integration/docs-drift.test.ts` fails if a kind, payload field or error code from the schemas is absent from the file (Req 13.7).
- `docs/smoke-test.md`, `docs/dev-tls.md`, root `README.md` as specified in Req 11.5, 12.9, 13.
- `.kiro/steering/{product,architecture,coding-standards,testing,browser-compatibility}.md`: plain Markdown. `testing.md` lists the Phase 1 properties by name. Front matter, if used, only `inclusion: always|fileMatch|manual` plus `fileMatchPattern` for `fileMatch` (Req 14.2, 14.3).

## Data Models

### Relay state

```ts
type Role = "host" | "controller";

interface Pairing {
  token: string;
  issuedAt: number;
  expiresAt: number;            // issuedAt + pairingTtlMs
}

interface DeviceRecord {
  deviceId: string;
  reconnectSecret: string;
  conn: ConnId | null;          // null while disconnected
}

interface SessionRecord {
  sessionId: string;
  hostCredential: string;
  hostConn: ConnId | null;      // null during host grace
  hostLostAt: number | null;
  pairing: Pairing;
  usedTokens: Set<string>;      // consumed tokens, to answer token_used
  devices: Map<string, DeviceRecord>;
  createdAt: number;
  lastActivityAt: number;
}

interface ConnectionRecord {
  conn: ConnId;
  openedAt: number;
  binding: null | { sessionId: string; role: "host" } | { sessionId: string; role: "controller"; deviceId: string };
  recentMessageTimes: number[]; // rolling 1 s window (rate limit)
  recentInvalidTimes: number[]; // rolling 10 s window
}

interface SessionManagerState {
  sessions: Map<string, SessionRecord>;
  connections: Map<ConnId, ConnectionRecord>;
}
```

Invariants: a `ConnectionRecord.binding` and the matching `SessionRecord.hostConn` or `DeviceRecord.conn` always agree; deleting a session removes every record that mentions it (Req 8.11); a closed or replaced connection has no binding and therefore cannot forward events (Req 8.7).

### Relay config (`RelayConfig`)

`host`, `port`, `tls?: { key: Buffer; cert: Buffer }`, `allowedOrigins: string[]`, `maxFrameBytes`, `sweepIntervalMs`, plus `RelayLimits`. `parseRelayConfig(env)` returns the same `{ ok, config } | { ok: false, errors }` shape as the dev env parser. Validation: ports in 1..65535, TTL and limit values positive integers, `HOST_GRACE_SECONDS` in 1..300, `RATE_LIMIT_PER_SECOND` in 1..10000, `MAX_FRAME_BYTES` at least 16384, each allowed origin parses as an origin (`new URL(x).origin === x`).

### Host SDK state

```ts
interface HostSessionState {
  state: MotionState;
  sessionId: string | null;
  hostCredential: string | null;      // memory only, never in URLs or logs
  pairing: { url: string; expiresAt: number } | null;
  devices: Set<string>;               // connected Device_Ids
  reconnectAttempt: number;           // 0..10
}
```

### Pairing URL

`<controllerBaseUrl>#s=<sessionId>&t=<pairingToken>`. Built with the `URL` API: the base's path and query are preserved and only `hash` is set, using `URLSearchParams` so values are percent-encoded. The Pairing_Token never appears in path or query, and the Host_Credential is not an input to the builder (Req 4.2, 4.3).

### Wire examples

```json
{ "v": 1, "type": "input.event",
  "payload": { "name": "button.fire", "payload": {}, "timestamp": 1735689600000, "deviceId": "d-7f3a" } }
```

```json
{ "v": 1, "type": "session.error", "payload": { "code": "token_used" } }
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

PBT applies to the protocol, the relay session core, the pairing-URL and QR helpers, the host event bus and state machine, backoff policy, and config parsing. These are pure or deterministic once the clock and random source are injected. It does not apply to the ws adapter I/O, Vite/TLS tooling, docs, steering files, or React/DOM rendering; those use example, integration, and smoke tests (see Testing Strategy).

**Property reflection.** The prework listed about 75 testable criteria. They were consolidated as follows:
- 2.1, 2.2, 2.4 are implied by the round trip (Property 1).
- 2.5 is implied by totality plus classification (Properties 2 and 3).
- 3.5 and 7.5 merge into 3.6 (Property 9).
- 6.3, 7.1, 7.2, 7.6 merge into one isolation property (Property 13); 6.4, 6.13, 7.4 merge into one discard property (Property 14).
- 5.3 to 5.6 and 5.13 merge into one model-based join property (Property 12). Identical responses for unknown session and wrong token (5.6) stay inside it as a stated clause.
- 8.1 and 8.8 to 8.11 merge into one lifecycle property (Property 17).
- 9.1, 9.2, 9.5 merge into the invalid-flood property (Property 19).
- 6.5, 6.6, 6.7, 6.8, 6.10 (SDK part), 10.6, 10.13 merge into the dispatch property (Property 23).
- 6.11, 6.12, 5.10, 5.11 merge into one status property (Property 26).
- 8.3 and 10.10 merge into one backoff property (Property 24).

### Property 1: Protocol round trip

For any valid Message of any of the eleven kinds, `decode(encode(message))` returns `ok: true` with a message deeply equal to the original, and the original has `v = 1` and a `type` from the kind list.

**Validates: Requirements 2.1, 2.2, 2.4, 2.10**

### Property 2: Decode totality

For any string (including empty, binary-looking, and very long strings), `decode` returns a result object and does not throw.

**Validates: Requirements 2.11**

### Property 3: Decode error classification

For any input, `decode` classifies it as follows: text longer than 16384 UTF-8 bytes gives `message_too_large` before parsing, while text of exactly 16384 bytes proceeds to parsing; non-JSON text gives `invalid_json`; a JSON object with integer `v` other than 1 gives `unsupported_version` regardless of its other fields; a valid-version object with a `type` outside the kind list gives `invalid_message` with path `type`; a valid message with one field corrupted gives `invalid_message` whose issues include the path of that field.

**Validates: Requirements 2.5, 2.6, 2.7, 2.8, 2.9**

### Property 4: input.event field constraints

For any combination of `name`, `payload`, `timestamp` and `deviceId` (generated around the boundaries: name length 0, 1, 64, 65 and pattern violations; payload sizes 8191, 8192, 8193 bytes; timestamp -1, 0, 8.64e15, 8.64e15+1, non-integers; deviceId length 0, 1, 64, 65), an `input.event` message decodes successfully if and only if every constraint of Req 2.3 holds.

**Validates: Requirements 2.3**

### Property 5: Pairing URL round trip and token placement

For any absolute controller base URL (http or https, with optional path and query), Session_Id and Pairing_Token of base64url characters, `parsePairingUrl(buildPairingUrl(base, params))` returns the original Session_Id and Pairing_Token; the Pairing_Token appears only in the URL fragment (not in pathname or search); and no Host_Credential generated alongside appears anywhere in the URL.

**Validates: Requirements 4.1, 4.2, 4.3, 4.10**

### Property 6: QR code carries the Pairing_URL

For any Pairing_URL, the QR symbol created for it has segment data equal to the UTF-8 bytes of the URL, and the SVG produced by `qrSvg` contains a dark cell for exactly the modules set in the symbol's module matrix.

**Validates: Requirements 4.4**

### Property 7: Option and base-URL validation

For any pair of strings `(relayUrl, controllerUrl)`, `createMotion` throws a `MotionError` naming the invalid option if either is missing or not a valid absolute URL of the expected scheme; and for any valid pair, `start()` refuses to produce a Pairing_URL (rejects with `invalid_controller_url`) if and only if the relay host is not loopback and the controller host is `localhost` or `127.0.0.1`.

**Validates: Requirements 4.8, 4.9, 10.2**

### Property 8: Secret generation

For any seed of the injected random source and any sequence of session creations and joins, every Session_Id, Host_Credential, Pairing_Token and reconnect secret is at least 16 bytes when decoded, and all such values issued by one relay run are pairwise distinct (each drawn from a separate `random.bytes` call).

**Validates: Requirements 3.3, 3.4, 8.2**

### Property 9: Host authority

For any Session and any host-only message (token refresh) sent with a wrong, missing, or empty Host_Credential, or sent from a connection other than the Session's authenticated host connection, the relay replies `session.error unauthorized`, the full relay state is unchanged, and the host connection stays open.

**Validates: Requirements 3.5, 3.6, 7.5**

### Property 10: Token refresh invalidates earlier tokens

For any Session and any sequence of k ≥ 1 token refreshes by the host, a join using any earlier unused token is rejected, and a join using the most recent token succeeds if it is unexpired; each refresh reply carries a new token and its expiry.

**Validates: Requirements 3.7**

### Property 11: Session capacity

For any `maxSessions` limit and any sequence of `session.create` messages, the active session count never exceeds the limit; every create beyond it is answered with `session.error capacity_exceeded` and leaves all existing sessions unchanged.

**Validates: Requirements 3.8**

### Property 12: Join outcome matches the model

For any session, clock time and `session.join` attempt, the outcome equals the reference model: `invalid_pairing` for an unknown Session_Id or a token that is not the session's active or used token (and the response bytes are identical for those two causes); `token_used` for a consumed token; `token_expired` for an active token past its expiry; `session_full` when the device-record limit is reached, in which case the token stays unconsumed; otherwise the device is registered, `session.joined` goes to the controller and `device.connected` to the host, and a second join with the same token yields `token_used`.

**Validates: Requirements 3.1, 5.3, 5.4, 5.5, 5.6, 5.13**

### Property 13: Session isolation and unchanged forwarding

For any set of 2 to 20 concurrent sessions and any sequence of 1 to 200 `input.event` messages from registered controllers (including messages whose body carries an unrelated session identifier), each event is delivered to exactly one connection, the host of the sender's own session, and the delivered message equals the validated sent message.

**Validates: Requirements 6.3, 7.1, 7.2, 7.3, 7.6**

### Property 14: Unregistered or mismatched input is discarded

For any `input.event` sent from a connection that has not joined, whose connection is closed or replaced, or whose `deviceId` differs from the Device_Id registered for the connection, nothing is forwarded to any host, the sender receives `session.error` (`not_joined` or `device_mismatch`), and the connection remains open unless a rate or invalid-message limit applies.

**Validates: Requirements 6.4, 6.13, 7.4**

### Property 15: Stale connections are ignored

For any sequence of joins, reconnects (which replace an older connection for the same Device_Id), closes and sends, any `input.event` arriving on a closed or replaced connection is not forwarded, and events from the newest connection of that device are forwarded.

**Validates: Requirements 8.6, 8.7**

### Property 16: Reconnect authentication

For any session and any `session.reconnect`, the device registration is restored (reply `session.joined`, `device.connected` to host) if and only if the Session_Id exists, the Device_Id was registered, and the reconnect secret matches; otherwise the reply is `session.error unauthorized`, existing registrations are unchanged and no `device.connected` is sent.

**Validates: Requirements 8.4, 8.5**

### Property 17: Session lifecycle and cleanup

For any timeline of activity, connection closes, host resumes and sweeps on an injected clock: a controller close produces `device.disconnected` to the host; a host close keeps the session until the grace period ends and allows resume with the Host_Credential before then; when grace elapses without resume, or the Session_TTL elapses without traffic, the next sweep sends `session_closed`, closes the connections and deletes the session; and after deletion every earlier Host_Credential, Pairing_Token and reconnect secret is rejected with `unauthorized` and no record referencing the session remains.

**Validates: Requirements 8.1, 8.8, 8.9, 8.10, 8.11**

### Property 18: Rate limiting

For any timeline of messages on one connection and any configured limit L in 1..10,000, within every 1-second window at most L messages are processed, each excess message is answered with `session.error rate_limited` and not processed, and rate-limited messages do not count toward the invalid-message limit.

**Validates: Requirements 9.3**

### Property 19: Invalid-message flood

For any timeline of frames on one connection, each frame that is binary or fails decode is answered with `session.error invalid_message` and leaves session state unchanged; and the connection is closed with code 1008 on the sixth invalid frame within any rolling 10-second window, and not before.

**Validates: Requirements 9.1, 9.2, 9.5**

### Property 20: Handshake deadline

For any connection that has not completed `session.create`, `session.join` or `session.reconnect`, and any elapsed time t, a sweep closes it with code 1008 if and only if t exceeds 10 seconds.

**Validates: Requirements 9.4**

### Property 21: Relay survival under arbitrary input

For any byte sequence of 0 up to 1,048,576 bytes sent as a text or binary frame, the relay (core and adapter) keeps running, other connections stay open, and subsequent `session.create`, `session.join` and `input.event` flows for valid sessions still succeed.

**Validates: Requirements 9.8**

### Property 22: No secrets in logs

For any sequence of operations including malformed and rejected messages, no log event contains the text of any issued Host_Credential, Pairing_Token or reconnect secret.

**Validates: Requirements 9.7**

### Property 23: Handler dispatch

For any sequence of `on`, unsubscribe and event emissions, and any set of handlers of which some throw, each event invokes every currently subscribed handler for that event name exactly once in registration order, a throwing handler does not prevent later handlers from running, thrown errors are delivered to `error` handlers (or `console.error` when none are registered), and calling an unsubscribe function more than once has no further effect.

**Validates: Requirements 6.5, 6.6, 6.7, 6.8, 10.6, 10.13**

### Property 24: Backoff schedule

For any attempt index n ≥ 0, the controller reconnect delay is `min(500 · 2^n, 5000)` ms, the host reconnect delay is `min(1000 · 2^n, 30000)` ms, and the host policy permits at most 10 attempts.

**Validates: Requirements 8.3, 10.10**

### Property 25: Host state machine

For any sequence of host API calls (`start`, `stop`, `refreshPairing`) and relay events (session created, device connected or disconnected, socket drop, resume success or failure, timeout), `motion.state` is always one of the six defined states; `start` outside `idle` rejects and changes nothing; the state is `active` exactly when at least one device is connected after a session exists and the socket is up; `stop` from any state ends in `closed` and a second `stop` also resolves; and after 10 failed reconnect attempts the state is `closed` and an `error` is emitted.

**Validates: Requirements 10.3, 10.5, 10.7, 10.8, 10.9, 10.11, 10.12, 10.14**

### Property 26: Controller status and button enablement

For any sequence of controller client status events (open, joined, close, error, reconnect), the displayed status text is `Connected` if and only if the status is `connected`, the Fire button is enabled if and only if the status is `connected`, and `send` called while not connected transmits nothing.

**Validates: Requirements 5.10, 5.11, 6.11, 6.12**

### Property 27: Device_Id persistence

For any initial storage state (empty or holding a Device_Id) and any number of calls, `getOrCreateDeviceId` returns the same Device_Id on every call, stores it, and returns an existing stored value without replacing it.

**Validates: Requirements 5.12**

### Property 28: Environment parsing

For any environment map, `parseDevEnv` returns the documented default for each variable that is unset or empty, accepts every valid value, and for each invalid value (port outside 1 to 65535, non-integer or non-positive TTL, invalid origin) returns an error naming the variable and the value, with no config produced.

**Validates: Requirements 11.9, 11.10**

### Property 29: LAN address selection

For any list of network interfaces, `pickLanIPv4` returns either `undefined` or a non-internal IPv4 address in a private range belonging to a non-excluded interface, and returns `undefined` when no interface qualifies.

**Validates: Requirements 11.7, 11.8**

## Error Handling

### Relay error responses

All errors reach clients as `session.error` with a stable `code`. Messages and logs never contain Host_Credentials, Pairing_Tokens or reconnect secrets.

| Code | Trigger | Recipient | Connection after |
|------|---------|-----------|------------------|
| `invalid_message` | Decode failure (bad JSON, bad schema, unsupported version, oversize text, invalid UTF-8), binary frame, malformed `session.create` | Sender | Open, unless the 6th invalid frame in 10 s (then 1008) |
| `unauthorized` | Wrong or missing Host_Credential, host-only message from a non-host connection, bad reconnect secret, unknown device or session on reconnect, use of secrets after deletion | Sender | Open |
| `capacity_exceeded` | `session.create` at `maxSessions` | Sender | Open |
| `invalid_pairing` | Unknown Session_Id, token not matching (identical response) | Sender | Open |
| `token_used` | Token already consumed | Sender | Open |
| `token_expired` | Active token past expiry | Sender | Open |
| `session_full` | Device-record limit reached | Sender | Open, token not consumed |
| `device_mismatch` | `input.event.deviceId` differs from registered Device_Id | Sender | Open |
| `not_joined` | `input.event` from a connection with no controller binding | Sender | Open |
| `rate_limited` | More than the per-second limit | Sender (per excess message) | Open |
| `session_closed` | Host grace expired or Session_TTL elapsed | All connections of the session | Closed (1000) |

Other termination paths: handshake timeout and invalid flood close with 1008; oversize frame closes with 1009 (by `ws`); shutdown closes with 1001; a replaced connection closes with 4001; a failed Origin check is an HTTP 403 before any WebSocket exists.

Rules:
- The core never throws on input. Unexpected internal exceptions are caught in the adapter's message handler, logged as `internal_error` without payload, and answered with `session.error invalid_message`; the process stays up.
- A failing send to a closed socket is ignored (the close event cleans state).
- Host disconnect is not an error: the session enters the grace period.
- Input arriving while the host is in grace is discarded silently.

### Host SDK errors

| Situation | Behavior |
|-----------|----------|
| Invalid option | `createMotion` / `configure` throw `MotionError("invalid_option")` naming the option |
| `start` not in `idle` | Promise rejects with `MotionError("invalid_state")` including the current state; nothing changes |
| Controller URL is localhost while relay is LAN | `start` rejects `MotionError("invalid_controller_url")`; state stays `idle`; no QR |
| Connect or create fails or exceeds 10 s | Reject with the cause, state `closed`, socket released |
| Relay `session.error` during start or refresh | Reject with `MotionError(code)` |
| Socket drop while not `closed` | State `reconnecting`, backoff 1 s to 30 s, at most 10 attempts, resume with Host_Credential |
| Resume rejected with `unauthorized` or `session_closed` | Stop retrying, state `closed`, `error` event |
| 10 failed attempts | State `closed`, `error` event "reconnection exhausted" |
| Handler throws | Caught, emitted on `error` (or `console.error` when no handler), remaining handlers still run |

### Controller errors

| Situation | UI behavior |
|-----------|-------------|
| No Session_Id or Pairing_Token in the URL | Message "Scan the QR code on the desktop page"; no socket |
| `token_used`, `token_expired`, `invalid_pairing`, `session_full` | Plain-language message naming the code; Retry button |
| Socket fails to open or closes unexpectedly | Status "Disconnected" within 2 s, button disabled, Retry button for a failed first connection; automatic backoff reconnect after a successful join |
| `unauthorized` or `session_closed` on reconnect | Stop reconnecting; status "Disconnected" with explanation |

### Dev tooling errors

The launcher prints the failed process name and exit code, stops the others within 5 s and exits non-zero. Invalid env values print the variable name and value and exit before starting any server. Missing TLS files (with `DEV_TLS=1`) print the file name and `pnpm certs`. A bind failure in the relay prints host and port and exits non-zero.

## Testing Strategy

### Approach

Dual testing: property tests for universal behavior over the pure layers, example and integration tests for I/O, UI, and tooling.

**Libraries.** Vitest as the runner, `fast-check` for property tests (already in the dependency allowlist, Req 1.8). No custom property-testing code.

**Property tests** (`tests/properties`):
- One fast-check test per Correctness Property above (Properties 1 to 29), each a single `fc.assert(fc.property(...))`.
- Global config in a Vitest setup file: `fc.configureGlobal({ numRuns: 100 })`. Heavy properties (21 at adapter level) may lower `numRuns` only down to 100 with a size-biased generator. A failing run prints the seed and the shrunk counterexample, which is fast-check's default failure output (Req 12.8). A one-time check on a deliberately failing sample confirms it.
- Each test carries a tag comment: `// Feature: motionflow-core-session-pairing, Property N: <property text>`.
- Relay properties (8 to 22) drive `SessionManager` directly with a `FakeClock` and a seeded `RandomSource`; no sockets. Multi-step properties (12, 13, 15, 17) compare the core against a small reference model written in the test, using `fc.commands` or an arbitrary operation list.
- Property 21 has two layers: a core-level test with arbitrary `Uint8Array` input, and an adapter-level test over a real in-process relay on port 0 with `ws` clients and a size-biased generator (most inputs small, a few near 1 MiB).
- Host SDK properties (7, 23, 25) use a `FakeWebSocket` injected via `webSocketFactory` and Vitest fake timers.

**Unit and example tests**:
- Dev/lint scripts: fixture trees for `check-boundaries.mjs` (Req 1.10, 1.11), launcher with fake child processes (Req 11.2, 11.4, 11.6), `parseRelayConfig` examples.
- Controller app: render tests for the Fire button size and label, status text, per-code error messages, missing-params message and the fragment removal using a fake `history` (Req 5.2, 5.7 to 5.9, 6.1, 6.2).
- Demo page logic with fake timers: countdown, auto-refresh within 2 s, refresh failure panel, counter and 200 ms flash (Req 4.5 to 4.7, 6.9, 15.6).
- Type tests: `// @ts-expect-error` lines proving `motion.on("not.in.map", …)` fails type checking (Req 10.16).
- Docs drift test: every message kind, payload field and error code in the schemas and `ErrorCode` appears in `docs/protocol.md` (Req 13.6, 13.7).

**Integration tests** (`tests/integration`, in-process relay on an ephemeral port):
- End to end (Req 12.4): create session via `createMotion` with Node `ws` as the WebSocket implementation, join a simulated controller with the Pairing_URL, send `button.fire`, assert the host handler runs exactly once.
- Fake-timer cases (Req 12.5): token reuse, token expiry, reconnect with valid secret, reconnect with invalid secret, host grace expiry, session expiry. The relay is created with `sweepIntervalMs: 0` and a fake clock, and the test calls `sweep()`.
- Latency (Req 6.10, 12.6): 200 sequential `button.fire` events on loopback, median under 50 ms and p95 under 100 ms.
- Adapter behavior: Origin 403 (Req 9.6, only when an allowlist is set), `/health` count (Req 9.10), frame over `maxFrameBytes` closes with 1009 and other connections stay open (Req 9.11, verifies assumption A1), shutdown closes with 1001 within 5 s (Req 9.9), bind failure message (Req 11.12).
- Dev TLS: run `pnpm certs` into a temp directory, inspect the certificate SANs with `openssl x509 -text` (Req 11.3; skipped with a visible notice if `openssl` is missing, which counts as a skip, so CI must provide it for Req 15.5).

**Smoke and config tests**: directory structure, workspace globs, shared strict tsconfig, dependency allowlist, empty workspaces, `exports` maps blocking deep imports (a deep import fails to resolve), `.gitignore` covering `.certs/` (Req 1.x, 10.15, 11.13), README and steering file content checks (Req 13, 14).

**Manual**: `docs/smoke-test.md` covers the real-phone milestone, including QR scanning (the part G6 leaves out of automated tests), network interruption and session expiry (Req 12.9, 15.1 to 15.4).

### Requirement coverage

| Area | Covered by |
|------|-----------|
| Req 1, 10.15, 11.13, 13, 14 | Smoke/config tests, lint script tests |
| Req 2 | Properties 1 to 4 |
| Req 3 | Properties 8 to 11 |
| Req 4 | Properties 5 to 7, demo example tests |
| Req 5 | Properties 12, 26, 27, controller example tests |
| Req 6 | Properties 13, 14, 23, 26, latency integration test |
| Req 7 | Properties 9, 13, 14 |
| Req 8 | Properties 15 to 17, 24 |
| Req 9 | Properties 18 to 22, adapter integration tests |
| Req 10 | Properties 7, 23 to 25, type tests |
| Req 11 | Properties 28, 29, launcher and TLS tests |
| Req 12 | Test layout above |
| Req 15 | End-to-end integration test and manual smoke checklist |
