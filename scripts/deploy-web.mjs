#!/usr/bin/env node
// Builds the phone controller and the desktop apps and deploys each to Cloud Run as an nginx
// container. Usage: node scripts/deploy-web.mjs [controller] [haunted-survival] [midnight-wrap]
// With no names it deploys all three, the controller first, since the games put its URL in their QR codes.
//
// Environment (all optional):
//   GCP_PROJECT (default insight-live-app), GCP_REGION (default asia-south1, Mumbai),
//   GCP_PROJECT_NUMBER (looked up with gcloud when unset),
//   RELAY_URL (default: the motionflow-relay service in the same project and region).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** @typedef {{ dir: string, service: string, needsController: boolean }} WebApp */

/** @type {Record<string, WebApp>} */
const APPS = {
  controller: { dir: "controller", service: "motionflow-controller", needsController: false },
  "haunted-survival": { dir: "apps/haunted-survival", service: "haunted-survival", needsController: true },
  "midnight-wrap": { dir: "apps/midnight-wrap", service: "midnight-wrap", needsController: true },
};

/**
 * Runs a command and stops the script if it fails.
 * @param {string} cmd @param {string[]} args @param {{ cwd?: string, env?: NodeJS.ProcessEnv }} [opts]
 * @returns {string}
 */
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: opts.cwd ?? root, env: opts.env ?? process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (r.status !== 0) {
    console.error(`${cmd} ${args.join(" ")} failed${r.stdout ? `:\n${r.stdout}` : ""}`);
    process.exit(1);
  }
  return r.stdout ?? "";
}

const project = process.env.GCP_PROJECT || "insight-live-app";
const region = process.env.GCP_REGION || "asia-south1";
const number =
  process.env.GCP_PROJECT_NUMBER ||
  run("gcloud", ["projects", "describe", project, "--format=value(projectNumber)"]).trim();

/** Cloud Run's address for a service in this project and region. @param {string} service */
const serviceUrl = (service) => `https://${service}-${number}.${region}.run.app`;

const relayUrl = process.env.RELAY_URL || serviceUrl("motionflow-relay").replace(/^https:/, "wss:");
const controllerUrl = `${serviceUrl("motionflow-controller")}/`;

const wanted = process.argv.slice(2);
const names = wanted.length > 0 ? wanted : Object.keys(APPS);
for (const name of names) {
  if (!APPS[name]) {
    console.error(`Unknown app "${name}". Choose from: ${Object.keys(APPS).join(", ")}`);
    process.exit(1);
  }
}

const vite = join(root, "node_modules", "vite", "bin", "vite.js");

for (const name of names) {
  const app = /** @type {WebApp} */ (APPS[name]);
  const appDir = join(root, app.dir);
  console.log(`\n== ${name}: building with relay ${relayUrl}${app.needsController ? ` and controller ${controllerUrl}` : ""}`);
  run(process.execPath, [vite, "build"], {
    cwd: appDir,
    env: {
      ...process.env,
      VITE_RELAY_URL: relayUrl,
      ...(app.needsController ? { VITE_CONTROLLER_URL: controllerUrl } : {}),
    },
  });
  const dist = join(appDir, "dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.error(`${name}: the build produced no dist/index.html`);
    process.exit(1);
  }

  // The upload is the nginx Dockerfile plus this app's dist/.
  const stage = mkdtempSync(join(tmpdir(), `deploy-${name}-`));
  try {
    cpSync(join(root, "deploy", "static"), stage, { recursive: true });
    cpSync(dist, join(stage, "dist"), { recursive: true });
    console.log(`== ${name}: deploying to Cloud Run service ${app.service}`);
    run("gcloud", [
      "run", "deploy", app.service,
      "--source", stage,
      "--project", project,
      "--region", region,
      "--allow-unauthenticated",
      "--port=8080",
      "--min-instances=0",
      "--max-instances=3",
      "--cpu=1",
      "--memory=256Mi",
      "--quiet",
    ]);
    console.log(`== ${name}: ${serviceUrl(app.service)}`);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
