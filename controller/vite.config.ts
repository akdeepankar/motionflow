import { existsSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const keyFile = process.env.TLS_KEY_FILE || "../.certs/server-key.pem";
const certFile = process.env.TLS_CERT_FILE || "../.certs/server.pem";
const wantTls = process.env.DEV_TLS !== "0" && existsSync(keyFile) && existsSync(certFile);

/**
 * Takes Vite's live-reload client out of the page. The controller runs on a phone, usually over
 * HTTPS with a local certificate, where the client's WebSocket often cannot connect. When that
 * happens it polls and then reloads the page, which loses the pairing code (the page removes it
 * from the address bar as soon as it has read it) and shows "scan the QR code" instead of
 * connecting. Reload the phone page by hand after a code change.
 */
function noLiveReloadClient(): Plugin {
  return {
    name: "controller-no-live-reload-client",
    apply: "serve",
    transformIndexHtml: {
      order: "post",
      handler: (html) => html.replace(/<script type="module" src="\/@vite\/client"><\/script>\s*/g, ""),
    },
  };
}

export default defineConfig({
  plugins: [noLiveReloadClient()],
  /**
   * Every dependency, bundled once when the dev server starts. Without this list Vite's startup scan
   * misses `react/jsx-dev-runtime` (esbuild adds that import while compiling JSX), finds it during
   * the first page load and bundles again. That re-bundle reloads or breaks the page that is loading:
   * the desktop page starts a new session and shows a new QR code, and the phone loses the pairing
   * token it had just read. So the first scan after `pnpm dev` would not connect.
   */
  optimizeDeps: {
    include: [
      "react",
      "react/jsx-dev-runtime",
      "react-dom/client",
      "zod",
    ],
  },
  esbuild: { jsx: "automatic" },
  server: {
    host: true,
    strictPort: true,
    port: Number(process.env.CONTROLLER_PORT || 5173),
    https: wantTls ? { key: readFileSync(keyFile), cert: readFileSync(certFile) } : undefined,
  },
});
