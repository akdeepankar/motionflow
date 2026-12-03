---
inclusion: fileMatch
fileMatchPattern: "controller/**/*"
---

# Browser compatibility

Sensor APIs (DeviceMotion and DeviceOrientation, used in later phases) require a secure context: HTTPS or `localhost`. On iOS they also need a user-granted permission. Phone pairing over a LAN address therefore needs the dev TLS certificate (`pnpm certs`, see `docs/dev-tls.md`).

Target mobile browsers and minimum versions:

- Safari on iOS: 15.4 or later
- Chrome on Android: 100 or later
- Samsung Internet: 18 or later
- Firefox on Android: 100 or later

Phase 1 relies on `WebSocket`, `localStorage`, `history.replaceState`, pointer events and `crypto.getRandomValues`. `crypto.randomUUID` is used only when available, because it needs a secure context.
