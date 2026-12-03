# Architecture

## Packages

- `packages/protocol` (`@motionflow/protocol`): Zod schemas, `encode` and `decode`, the route table and the pairing-URL helpers. Runs in browsers and Node. Its only dependency is `zod`.
- `packages/core` (`@motionflow/core`): the host SDK (`createMotion`, `motion`), the controller client (`@motionflow/core/controller`) and QR rendering (`@motionflow/core/qr`).
- `packages/sensors`: sensor sampling. Empty in Phase 1.
- `packages/controller-ui`: controller rendering. Empty in Phase 1.
- `packages/react`: React bindings. Empty in Phase 1.
- `services/relay` (`@motionflow/relay`): the WebSocket relay. A pure `SessionManager` holds all session rules, and a thin `ws` adapter executes its effects.
- `controller` (at the repository root): the phone web app (React and Vite) with one Fire button.
- `demo` (at the repository root): the desktop page (vanilla TypeScript and Vite) that shows the QR code and reacts to input.
- `apps/haunted-survival`: the later game demo. Empty in Phase 1.
- `scripts/`: dev launcher, certificate generation and the boundary lint.

## Import rule

Apps import only from the public exports of packages (`@motionflow/core`, `@motionflow/core/controller`, `@motionflow/core/qr`, `@motionflow/protocol`). They never import from another workspace's `src` directory or from a deep path outside its `exports` map. `pnpm lint` enforces this. No package imports from `apps/*`, `controller` or `demo`.

## Design rules

- The relay core takes a clock and a random source as inputs and returns effects (`send`, `close`, `log`). It does no I/O and has no timers, so tests drive it directly.
- The relay forwards `input.event` by name without interpreting it. New input names need no relay change.
- Secrets (Host_Credential, Pairing_Token, reconnect secrets) never appear in logs or URLs. The Pairing_Token is only in the URL fragment.

## Phase 1 message flow

1. The desktop page calls `motion.start()`, which sends `session.create` to the relay.
2. The relay replies `session.created` with the session id, host credential, pairing token and expiry.
3. The host SDK builds the Pairing_URL (token in the `#` fragment) and the page renders it as a QR code.
4. The phone opens the URL. The controller app reads the fragment, removes it from the address bar, and sends `session.join`.
5. The relay validates the token, registers the device, replies `session.joined` to the phone and sends `device.connected` to the host.
6. The user presses Fire. The controller client sends `input.event` with name `button.fire`.
7. The relay checks the connection is registered and the `deviceId` matches, then forwards the validated message to the host of that session only.
8. The host SDK invokes every handler registered with `motion.on("button.fire", ...)`, in registration order.
