# Coding standards

- TypeScript strict mode is required in every workspace. All `tsconfig.json` files extend `tsconfig.base.json`, which sets `strict: true`.
- Validate data with Zod at every trust boundary: anything that arrives over a WebSocket, from the URL, from storage or from environment variables is untrusted until parsed.
- Add a new dependency only when no existing dependency or platform API satisfies the need. The allowed runtime and test dependencies are `zod`, `ws`, `vitest`, `fast-check`, `react`, `react-dom`, `vite` and one QR library (`qrcode`), plus TypeScript tooling.
- Keep relay session logic pure: inject the clock and the random source, return effects, and use no `node:` imports in `services/relay/src/core`.
- Never log or echo secrets. Log events have no field that can hold a credential, token or reconnect secret.
- Compare secrets in constant time.
- Public entry points export only documented symbols. Do not add deep-import paths to `exports` maps.
- Dev scripts are plain `.mjs` files with JSDoc types, checked by `tsc --checkJs` in `scripts/tsconfig.json`.
- Keep framework code free of game or theme names (see `product.md`).
