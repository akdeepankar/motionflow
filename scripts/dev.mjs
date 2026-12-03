import { spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defaultOrigins, parseDevEnv } from "./lib/env.mjs";
import { pickLanIPv4 } from "./lib/lan.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const READY_TIMEOUT_MS = 30_000;
const KILL_AFTER_MS = 5_000;

/**
 * @typedef {{
 *   on(event: "exit" | "error", cb: (...args: any[]) => void): unknown,
 *   kill(signal?: any): unknown,
 * }} ChildLike
 *
 * @typedef {{
 *   root: string,
 *   env: Record<string, string | undefined>,
 *   interfaces: () => any,
 *   exists: (path: string) => boolean,
 *   loadRelayParser: () => Promise<(env: Record<string, string | undefined>) => any>,
 *   spawn: (name: string, command: string, args: string[], opts: { cwd: string, env: Record<string, string | undefined> }) => ChildLike,
 *   waitForPort: (port: number, timeoutMs: number) => Promise<boolean>,
 *   log: (line: string) => void,
 *   warn: (line: string) => void,
 *   error: (line: string) => void,
 *   onSignal: (cb: () => void) => void,
 *   setTimer: (fn: () => void, ms: number) => any,
 *   clearTimer: (handle: any) => void,
 * }} DevDeps
 */

/**
 * Starts relay, controller, demo, game and product viewer together. Resolves with the process exit code.
 * @param {DevDeps} deps
 * @returns {Promise<number>}
 */
export async function runDev(deps) {
  const { root, env } = deps;

  // 1. Environment (relay variables are validated by the relay's own parser).
  let parseRelayConfig;
  try {
    parseRelayConfig = await deps.loadRelayParser();
  } catch (error) {
    deps.error(`Could not build the relay: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const parsed = parseDevEnv(env, { parseRelayConfig });
  if (!parsed.ok) {
    for (const e of parsed.errors) deps.error(`Invalid ${e.variable}="${e.value}": ${e.reason}`);
    return 1;
  }
  const { relay, controllerPort, demoPort, gamePort, productPort } = parsed.config;

  // 2. TLS: DEV_TLS unset = use it when the files exist, 1 = required, 0 = off.
  const keyFile = env.TLS_KEY_FILE?.trim() || join(root, ".certs", "server-key.pem");
  const certFile = env.TLS_CERT_FILE?.trim() || join(root, ".certs", "server.pem");
  let tls = false;
  if (relay.tlsMode !== "off") {
    const missing = [keyFile, certFile].filter((f) => !deps.exists(f));
    if (missing.length === 0) tls = true;
    else if (relay.tlsMode === "on") {
      deps.error(`DEV_TLS=1 but this file is missing or unreadable: ${missing.join(", ")}. Run "pnpm certs" to create it.`);
      return 1;
    } else {
      deps.log('No TLS certificates found in .certs/; using plain HTTP and WS. Run "pnpm certs" for phone use.');
    }
  }

  // 3. Host name phones should use.
  const lanIp = pickLanIPv4(deps.interfaces());
  if (!lanIp) {
    deps.warn("Warning: no LAN IPv4 address was found, so phones cannot connect. Using localhost.");
  }
  const host = lanIp ?? "localhost";
  const scheme = tls ? "https" : "http";
  const wsScheme = tls ? "wss" : "ws";
  const relayUrl = `${wsScheme}://${host}:${relay.port}`;
  const controllerUrl = `${scheme}://${host}:${controllerPort}/`;
  const allowedOrigins =
    relay.allowedOrigins.length > 0
      ? relay.allowedOrigins
      : defaultOrigins({
          scheme,
          hosts: [...new Set([host, "localhost", "127.0.0.1"])],
          controllerPort,
          demoPort,
          gamePort,
          productPort,
        });

  // 4. Spawn the three processes.
  const common = {
    ...env,
    DEV_TLS: tls ? "1" : "0",
    TLS_KEY_FILE: keyFile,
    TLS_CERT_FILE: certFile,
    VITE_RELAY_URL: relayUrl,
    VITE_RELAY_PORT: String(relay.port),
    VITE_CONTROLLER_URL: controllerUrl,
    CONTROLLER_PORT: String(controllerPort),
    DEMO_PORT: String(demoPort),
  };
  const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");
  const procs = [
    {
      name: "relay",
      port: relay.port,
      command: process.execPath,
      args: [join(root, "services", "relay", "dist", "main.js")],
      cwd: root,
      env: { ...common, ALLOWED_ORIGINS: allowedOrigins.join(",") },
    },
    { name: "controller", port: controllerPort, command: process.execPath, args: [viteBin], cwd: join(root, "controller"), env: common },
    { name: "demo", port: demoPort, command: process.execPath, args: [viteBin], cwd: join(root, "demo"), env: common },
    {
      name: "game",
      port: gamePort,
      command: process.execPath,
      args: [viteBin],
      cwd: join(root, "apps", "haunted-survival"),
      env: { ...common, DEMO_PORT: String(gamePort) },
    },
    {
      name: "product",
      port: productPort,
      command: process.execPath,
      args: [viteBin],
      cwd: join(root, "apps", "midnight-wrap"),
      env: { ...common, DEMO_PORT: String(productPort) },
    },
  ];

  return new Promise((resolveExit) => {
    /** @type {{ name: string, child: ChildLike, exited: boolean, onExitCheck?: () => void }[]} */
    const running = [];
    let finished = false;
    let stopping = false;

    /** @param {number} code */
    const finish = (code) => {
      if (finished) return;
      finished = true;
      resolveExit(code);
    };

    /** SIGTERM everything, SIGKILL after 5 s, then finish with `code`. */
    /** @param {number} code */
    const stopAll = (code) => {
      if (stopping) return;
      stopping = true;
      const alive = running.filter((r) => !r.exited);
      if (alive.length === 0) return finish(code);
      for (const r of alive) r.child.kill("SIGTERM");
      const timer = deps.setTimer(() => {
        for (const r of running) if (!r.exited) r.child.kill("SIGKILL");
        finish(code);
      }, KILL_AFTER_MS);
      const check = () => {
        if (running.every((r) => r.exited)) {
          deps.clearTimer(timer);
          finish(code);
        }
      };
      for (const r of alive) r.onExitCheck = check;
    };

    for (const p of procs) {
      const child = deps.spawn(p.name, p.command, p.args, { cwd: p.cwd, env: p.env });
      /** @type {{ name: string, child: ChildLike, exited: boolean, onExitCheck?: () => void }} */
      const entry = { name: p.name, child, exited: false };
      running.push(entry);
      child.on("exit", (/** @type {number | null} */ code, /** @type {string | null} */ signal) => {
        entry.exited = true;
        if (!stopping) {
          deps.error(`${p.name} exited with code ${code ?? signal ?? "unknown"}.`);
          stopAll(1);
        } else {
          entry.onExitCheck?.();
        }
      });
      child.on("error", (/** @type {unknown} */ error) => {
        if (entry.exited) return;
        entry.exited = true;
        if (!stopping) {
          deps.error(`${p.name} failed to start: ${error instanceof Error ? error.message : String(error)}`);
          stopAll(1);
        }
      });
    }

    deps.onSignal(() => stopAll(0));

    // 5. Wait for every port, then print the phone URL.
    Promise.all(
      procs.map(async (p) => ({ p, ok: await deps.waitForPort(p.port, READY_TIMEOUT_MS) })),
    ).then((results) => {
      if (stopping) return;
      const failed = results.filter((r) => !r.ok);
      if (failed.length > 0) {
        for (const f of failed) deps.error(`${f.p.name} was not listening on port ${f.p.port} within 30 seconds.`);
        stopAll(1);
        return;
      }
      deps.log(`LAN address: ${lanIp ?? "none (using localhost)"}`);
      deps.log(`Controller app (open on your phone): ${controllerUrl}`);
      deps.log(`Demo page (open on your desktop):    ${scheme}://${host}:${demoPort}/`);
      deps.log(`GAME (open on your desktop):       ${scheme}://${host}:${gamePort}/`);
      deps.log(`MIDNIGHT WRAP (your desktop):     ${scheme}://${host}:${productPort}/`);
      deps.log(`Relay:                               ${relayUrl}`);
    });
  });
}

/** @param {number} port @param {number} timeoutMs */
function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolveWait) => {
    const attempt = () => {
      const socket = connect({ port, host: "127.0.0.1" });
      socket.once("connect", () => {
        socket.destroy();
        resolveWait(true);
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() >= deadline) resolveWait(false);
        else setTimeout(attempt, 150);
      });
    };
    attempt();
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const code = await runDev({
    root: ROOT,
    env: process.env,
    interfaces: networkInterfaces,
    exists: existsSync,
    loadRelayParser: async () => {
      const { buildRelay } = await import("./build-relay.mjs");
      await buildRelay();
      const mod = await import(pathToFileURL(join(ROOT, "services", "relay", "dist", "config.js")).href);
      return mod.parseRelayConfig;
    },
    spawn: (name, command, args, opts) => {
      const child = nodeSpawn(command, args, { cwd: opts.cwd, env: opts.env, stdio: ["ignore", "pipe", "pipe"] });
      /** @param {import("node:stream").Readable | null} stream @param {(line: string) => void} out */
      const prefix = (stream, out) =>
        stream?.on("data", (/** @type {Buffer} */ chunk) => {
          for (const line of String(chunk).split("\n")) if (line.trim()) out(`[${name}] ${line}`);
        });
      prefix(child.stdout, console.log);
      prefix(child.stderr, console.error);
      return /** @type {ChildLike} */ (/** @type {unknown} */ (child));
    },
    waitForPort,
    log: console.log,
    warn: console.warn,
    error: console.error,
    onSignal: (cb) => {
      process.on("SIGINT", cb);
      process.on("SIGTERM", cb);
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h),
  });
  process.exit(code);
}
