---
inclusion: fileMatch
fileMatchPattern: "**/*.test.{ts,tsx}"
---

# Testing

## Vitest conventions

- Run everything with `pnpm test` (`vitest run`). It must exit 0 with no failed and no skipped tests.
- Unit tests sit next to the code as `*.test.ts` or `*.test.tsx`. Property tests live in `tests/properties`. Integration tests live in `tests/integration`. Shared helpers live in `tests/support`.
- Drive time with `FakeClock` (relay core) or Vitest fake timers. Do not sleep in tests that can use a fake clock.
- Use the `FakeNetwork` helper to connect the host SDK and controller client to the pure relay core without sockets. Use `startRelay` and `TestClient` for real `ws` connections on port 0.
- Do not skip tests. Fix or delete them.

## fast-check conventions

- Every property runs at least 100 iterations. `vitest.setup.ts` sets `numRuns: 100` globally.
- Each property test carries the comment `// Feature: motionflow-core-session-pairing, Property N: <title>` and a `**Validates: Requirements ...**` line.
- A failing property prints the seed and the shrunk counterexample. Re-run it with `fc.assert(..., { seed, path })` to reproduce.
- Build generators from `tests/support/arbitraries.ts` where possible.

## Phase 1 properties

1. Protocol round trip: `decode(encode(m))` returns `m` for every valid message.
2. Decode totality: `decode` returns a result for any text and never throws.
3. Decode error classification: oversize, bad JSON, wrong version and bad fields each give the right error and field path.
4. `input.event` field constraints: name, payload size, timestamp and deviceId limits hold at their boundaries.
5. Pairing URL round trip and token placement: parsing a built URL returns the original ids, and the token is only in the fragment.
6. QR code carries the Pairing_URL: the symbol's data equals the URL's UTF-8 bytes and the SVG matches the module matrix.
7. Option and base-URL validation: bad options throw a named error, and `start()` refuses a loopback controller URL for a non-loopback relay.
8. Secret generation: every issued secret is at least 16 bytes, from its own random call, and distinct.
9. Host authority: a refresh without the host connection and credential is rejected and changes nothing.
10. Token refresh invalidates earlier tokens: only the newest unused token can join.
11. Session capacity: the session count never exceeds the limit and excess creates change nothing.
12. Join outcome matches the model: every join result equals the reference model.
13. Session isolation and unchanged forwarding: each input reaches exactly one connection, the sender's own host, unchanged.
14. Unregistered or mismatched input is discarded: nothing is forwarded and the sender gets `not_joined` or `device_mismatch`.
15. Stale connections are ignored: only the newest open connection of a device is forwarded.
16. Reconnect authentication: a reconnect succeeds if and only if session, device and secret all match.
17. Session lifecycle and cleanup: grace, TTL and sweeps close sessions, notify peers and remove all records.
18. Rate limiting: at most the configured number of messages per second are processed and the rest get `rate_limited`.
19. Invalid-message flood: invalid frames get `invalid_message` and the sixth in 10 seconds closes with 1008.
20. Handshake deadline: an unauthenticated connection is closed with 1008 after 10 seconds and not before.
21. Relay survival under arbitrary input: arbitrary frames never crash the relay or disturb other connections.
22. No secrets in logs: no log event contains an issued credential, token or reconnect secret.
23. Handler dispatch: handlers run once each, in order, and a throwing handler does not stop the rest.
24. Backoff schedule: reconnect delays are `min(base * 2^n, cap)` and the host stops after 10 attempts.
25. Host state machine: the host state is always valid and `active` exactly when a device is connected.
26. Controller status and button enablement: "Connected" and an enabled Fire button appear only when connected.
27. Device_Id persistence: the same id is returned and stored on every call.
28. Environment parsing: defaults for unset values, and named errors for invalid ones.
29. LAN address selection: only a qualifying private IPv4 address is returned, or nothing.
