import { existsSync, readFileSync } from "node:fs";
import { parseRelayConfig } from "./config";
import { createRelay } from "./relay";

const parsed = parseRelayConfig(process.env);
if (!parsed.ok) {
  for (const e of parsed.errors) console.error(`Invalid ${e.variable}="${e.value}": ${e.reason}`);
  process.exit(1);
}
const config = parsed.config;

const keyFile = process.env.TLS_KEY_FILE?.trim() || ".certs/server-key.pem";
const certFile = process.env.TLS_CERT_FILE?.trim() || ".certs/server.pem";
let tls: { key: Buffer; cert: Buffer } | undefined;
if (config.tlsMode !== "off") {
  const present = existsSync(keyFile) && existsSync(certFile);
  if (present) {
    tls = { key: readFileSync(keyFile), cert: readFileSync(certFile) };
  } else if (config.tlsMode === "on") {
    const missing = [keyFile, certFile].filter((f) => !existsSync(f));
    console.error(`DEV_TLS=1 but missing: ${missing.join(", ")}. Run "pnpm certs" to create them.`);
    process.exit(1);
  } else {
    console.log("No TLS certificates found; serving plain HTTP/WS. Run \"pnpm certs\" for phone use.");
  }
}

const relay = createRelay({ ...config, tls });

try {
  const addr = await relay.listen();
  console.log(`Relay listening on ${tls ? "wss" : "ws"}://${addr.host}:${addr.port}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

let shuttingDown = false;
const shutdown = (): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  const force = setTimeout(() => process.exit(1), 5000);
  force.unref();
  relay.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
