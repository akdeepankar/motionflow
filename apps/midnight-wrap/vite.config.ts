import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";

const keyFile = process.env.TLS_KEY_FILE || "../../.certs/server-key.pem";
const certFile = process.env.TLS_CERT_FILE || "../../.certs/server.pem";
const wantTls = process.env.DEV_TLS !== "0" && existsSync(keyFile) && existsSync(certFile);

export default defineConfig({
  esbuild: { jsx: "automatic" },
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
      "@react-three/fiber",
      "three",
      "three/examples/jsm/controls/OrbitControls.js",
      "three/examples/jsm/environments/RoomEnvironment.js",
      "qrcode",
      "zod",
    ],
  },
  server: {
    host: true,
    strictPort: true,
    port: Number(process.env.DEMO_PORT || 5174),
    https: wantTls ? { key: readFileSync(keyFile), cert: readFileSync(certFile) } : undefined,
  },
});
