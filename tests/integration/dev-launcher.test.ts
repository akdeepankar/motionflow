import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs scripts have no type declarations here
import { runDev } from "../../scripts/dev.mjs";
// @ts-expect-error plain .mjs scripts have no type declarations here
import { generateCerts } from "../../scripts/gen-certs.mjs";
import { parseRelayConfig } from "../../services/relay/src/config";

class FakeChild {
  handlers: Record<string, ((...a: any[]) => void)[]> = {};
  signals: string[] = [];
  ignoreTerm = false;
  on(event: string, cb: (...a: any[]) => void) {
    (this.handlers[event] ??= []).push(cb);
  }
  kill(signal = "SIGTERM") {
    this.signals.push(signal);
    if (signal === "SIGKILL" || !this.ignoreTerm) queueMicrotask(() => this.exit(null, signal));
  }
  exit(code: number | null, signal?: string) {
    for (const h of this.handlers.exit ?? []) h(code, signal);
  }
}

function setup(over: Record<string, unknown> = {}) {
  const children = new Map<string, FakeChild>();
  const spawned: { name: string; env: Record<string, string | undefined>; cwd: string }[] = [];
  const out = { log: [] as string[], warn: [] as string[], error: [] as string[] };
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  let signalCb: () => void = () => {};
  const deps = {
    root: "/repo",
    env: { DEV_TLS: "0" } as Record<string, string | undefined>,
    interfaces: () => ({ en0: [{ address: "192.168.1.50", family: "IPv4", internal: false }] }),
    exists: () => false,
    loadRelayParser: async () => parseRelayConfig,
    spawn: (name: string, _c: string, _a: string[], opts: { cwd: string; env: Record<string, string | undefined> }) => {
      const child = new FakeChild();
      children.set(name, child);
      spawned.push({ name, env: opts.env, cwd: opts.cwd });
      return child;
    },
    waitForPort: async () => true,
    log: (l: string) => out.log.push(l),
    warn: (l: string) => out.warn.push(l),
    error: (l: string) => out.error.push(l),
    onSignal: (cb: () => void) => void (signalCb = cb),
    setTimer: (fn: () => void, ms: number) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (h: { cleared: boolean }) => void (h.cleared = true),
    ...over,
  };
  return { deps, children, spawned, out, timers, signal: () => signalCb() };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("dev launcher", () => {
  it("rejects invalid env naming the variable and value, without starting anything", async () => {
    const s = setup({ env: { RELAY_PORT: "70000", DEMO_PORT: "abc" } });
    expect(await runDev(s.deps)).toBe(1);
    expect(s.spawned).toEqual([]);
    expect(s.out.error.join("\n")).toContain('RELAY_PORT="70000"');
    expect(s.out.error.join("\n")).toContain('DEMO_PORT="abc"');
  });

  it("with DEV_TLS=1 and missing files, names the file and 'pnpm certs' and starts nothing", async () => {
    const s = setup({ env: { DEV_TLS: "1" } });
    expect(await runDev(s.deps)).toBe(1);
    expect(s.spawned).toEqual([]);
    const text = s.out.error.join("\n");
    expect(text).toContain("server-key.pem");
    expect(text).toContain("pnpm certs");
  });

  it("starts relay, controller, demo and game with VITE variables and prints the phone URL", async () => {
    const s = setup();
    const done = runDev(s.deps);
    await flush();
    expect(s.spawned.map((p) => p.name)).toEqual(["relay", "controller", "demo", "game", "product"]);
    const controller = s.spawned.find((p) => p.name === "controller")!;
    expect(controller.env.VITE_RELAY_URL).toBe("ws://192.168.1.50:8787");
    expect(controller.env.VITE_CONTROLLER_URL).toBe("http://192.168.1.50:5173/");
    expect(controller.env.VITE_RELAY_PORT).toBe("8787");
    const relay = s.spawned.find((p) => p.name === "relay")!;
    expect(relay.env.ALLOWED_ORIGINS).toContain("http://192.168.1.50:5173");
    expect(relay.env.ALLOWED_ORIGINS).toContain("http://localhost:5174");
    expect(relay.env.ALLOWED_ORIGINS).toContain("http://192.168.1.50:5175");
    expect(s.spawned.find((p) => p.name === "game")!.env.DEMO_PORT).toBe("5175");
    expect(s.out.log.join("\n")).toContain("http://192.168.1.50:5175/");
    expect(relay.env.ALLOWED_ORIGINS).toContain("http://192.168.1.50:5176");
    expect(s.spawned.find((p) => p.name === "product")!.env.DEMO_PORT).toBe("5176");
    expect(s.out.log.join("\n")).toContain("http://192.168.1.50:5176/");
    expect(s.out.log.join("\n")).toContain("192.168.1.50");
    expect(s.out.log.join("\n")).toContain("http://192.168.1.50:5173/");

    s.signal();
    expect(await done).toBe(0);
    for (const c of s.children.values()) expect(c.signals).toEqual(["SIGTERM"]);
  });

  it("warns and uses localhost when there is no LAN address", async () => {
    const s = setup({ interfaces: () => ({ lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true }] }) });
    const done = runDev(s.deps);
    await flush();
    expect(s.out.warn.join("\n")).toContain("no LAN IPv4");
    expect(s.out.log.join("\n")).toContain("http://localhost:5173/");
    s.signal();
    await done;
  });

  it("when a child exits non-zero, names it and its code, stops the rest, and exits non-zero", async () => {
    const s = setup();
    const done = runDev(s.deps);
    await flush();
    s.children.get("controller")!.exit(3);
    expect(await done).toBe(1);
    expect(s.out.error.join("\n")).toContain("controller exited with code 3");
    expect(s.children.get("relay")!.signals).toEqual(["SIGTERM"]);
    expect(s.children.get("demo")!.signals).toEqual(["SIGTERM"]);
  });

  it("sends SIGKILL to children that ignore SIGTERM after 5 s", async () => {
    const s = setup();
    const done = runDev(s.deps);
    await flush();
    s.children.get("demo")!.ignoreTerm = true;
    s.children.get("relay")!.exit(1);
    await flush();
    const kill = s.timers.find((t) => t.ms === 5000)!;
    expect(kill).toBeDefined();
    kill.fn();
    expect(await done).toBe(1);
    expect(s.children.get("demo")!.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("fails and names the process when a port never starts listening", async () => {
    const s = setup({ waitForPort: async (port: number) => port !== 5174 });
    const done = runDev(s.deps);
    expect(await done).toBe(1);
    expect(s.out.error.join("\n")).toContain("demo was not listening on port 5174");
  });
});

describe("certificates", () => {
  it("lists localhost, 127.0.0.1 and the LAN IP, has serverAuth and at most 825 days", () => {
    const dir = mkdtempSync(join(tmpdir(), "mf-certs-"));
    try {
      generateCerts({ outDir: dir, lanIp: "192.168.1.77" });
      const text = execFileSync("openssl", ["x509", "-in", join(dir, "server.pem"), "-noout", "-text"]).toString();
      expect(text).toContain("DNS:localhost");
      expect(text).toContain("IP Address:127.0.0.1");
      expect(text).toContain("IP Address:192.168.1.77");
      expect(text).toContain("TLS Web Server Authentication");
      const dates = execFileSync("openssl", ["x509", "-in", join(dir, "server.pem"), "-noout", "-startdate", "-enddate"]).toString();
      const [from, to] = dates.match(/=(.*)/g)!.map((s) => Date.parse(s.slice(1)));
      expect((to! - from!) / 86_400_000).toBeLessThanOrEqual(825);
      const verify = execFileSync("openssl", ["verify", "-CAfile", join(dir, "ca.pem"), join(dir, "server.pem")]).toString();
      expect(verify).toContain("OK");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
