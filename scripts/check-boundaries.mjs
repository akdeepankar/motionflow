#!/usr/bin/env node
// Boundary lint (Req 1.10, 1.11). Dependency-free.
//  1. Source files under apps/*, controller and demo may import other workspaces only through their public `exports`.
//  2. packages/core, packages/protocol and services/relay contain no horror-specific terms.
//  3. No file under packages/* imports from an app: apps/*, controller or demo (Req 16.9).
//  4. Each packages/* `exports` map contains only documented entry points (Req 16.4).
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * @typedef {{ rule: "import-boundary" | "horror-term" | "package-imports-app" | "undocumented-export", file: string, message: string, importPath?: string, line?: number }} Violation
 */

const WORKSPACE_PARENTS = ["packages", "services", "apps"];
/** Apps that sit at the top of the repository instead of under `apps/`. */
const ROOT_APPS = ["controller", "demo"];
const SOURCE_EXT = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", ".turbo", ".vite", ".certs"]);
const FORBIDDEN_TERMS = ["haunted", "ghost", "horror", "spooky", "monster", "survival"];
/** Documented entry points per package directory name. Packages not listed may only export ".". */
const DOCUMENTED_EXPORTS = {
  core: [".", "./controller", "./qr"],
};
const HORROR_FREE_DIRS = ["packages/core", "packages/protocol", "services/relay"];

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  /** @type {string[]} */
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...walk(path.join(dir, entry.name)));
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

/** @param {string} p */
function toPosix(p) {
  return p.split(path.sep).join("/");
}

/** @param {string} file @returns {any} */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * @param {string} root
 * @returns {{ dir: string, name: string, exports: unknown, hasExports: boolean }[]}
 */
function listWorkspaces(root) {
  const result = [];
  for (const parent of WORKSPACE_PARENTS) {
    const parentDir = path.join(root, parent);
    if (!existsSync(parentDir)) continue;
    for (const entry of readdirSync(parentDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue;
      const dir = path.join(parentDir, entry.name);
      const pkg = readJson(path.join(dir, "package.json"));
      result.push({
        dir,
        name: typeof pkg?.name === "string" ? pkg.name : `@motionflow/${entry.name}`,
        exports: pkg?.exports,
        hasExports: pkg !== undefined && pkg.exports !== undefined,
      });
    }
  }
  for (const name of ROOT_APPS) {
    const dir = path.join(root, name);
    if (!existsSync(dir)) continue;
    const pkg = readJson(path.join(dir, "package.json"));
    result.push({
      dir,
      name: typeof pkg?.name === "string" ? pkg.name : `@motionflow/${name}`,
      exports: pkg?.exports,
      hasExports: pkg !== undefined && pkg.exports !== undefined,
    });
  }
  return result;
}

/**
 * The apps among `workspaces`: everything under `apps/` and the root apps.
 * @param {string} root
 * @param {ReturnType<typeof listWorkspaces>} workspaces
 */
function appWorkspaces(root, workspaces) {
  const appsDir = path.join(root, "apps");
  const rootApps = new Set(ROOT_APPS.map((n) => path.join(root, n)));
  return workspaces.filter((w) => path.dirname(w.dir) === appsDir || rootApps.has(w.dir));
}

/** Remove comments so commented-out imports are ignored. Keeps line count. @param {string} text */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\/|(^|[^:\\'"`])\/\/[^\n]*/g, (m, pre) =>
    (pre ?? "") + m.slice((pre ?? "").length).replace(/[^\n]/g, " "),
  );
}

/** @param {string} text @returns {{ spec: string, line: number }[]} */
export function extractImportSpecifiers(text) {
  const src = stripComments(text);
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[\w*${}\s,]*?\s+from\s+)?(["'])([^"'\n]+)\1/g,
    /\bimport\s*\(\s*(["'])([^"'\n]+)\1\s*\)/g,
    /\brequire\s*\(\s*(["'])([^"'\n]+)\1\s*\)/g,
  ];
  /** @type {{ spec: string, line: number }[]} */
  const found = [];
  for (const re of patterns) {
    for (const m of src.matchAll(re)) {
      const line = src.slice(0, m.index).split("\n").length;
      found.push({ spec: String(m[2]), line });
    }
  }
  return found;
}

/**
 * Does the `exports` field of a package allow `./subpath`?
 * @param {unknown} exportsField @param {string} subpath e.g. "./client"
 */
function exportsAllows(exportsField, subpath) {
  if (exportsField === null || typeof exportsField !== "object" || Array.isArray(exportsField)) {
    return false;
  }
  const keys = Object.keys(exportsField).filter((k) => k.startsWith("."));
  for (const key of keys) {
    if (key === subpath) return true;
    const star = key.indexOf("*");
    if (star >= 0) {
      const prefix = key.slice(0, star);
      const suffix = key.slice(star + 1);
      if (
        subpath.length >= key.length - 1 &&
        subpath.startsWith(prefix) &&
        subpath.endsWith(suffix)
      ) {
        return true;
      }
    }
  }
  return false;
}

/** @param {string} root @returns {Violation[]} */
export function checkImportBoundaries(root) {
  /** @type {Violation[]} */
  const violations = [];
  const workspaces = listWorkspaces(root);
  for (const app of appWorkspaces(root, workspaces)) {
    for (const file of walk(app.dir)) {
      if (!SOURCE_EXT.has(path.extname(file))) continue;
      const rel = toPosix(path.relative(root, file));
      const text = readFileSync(file, "utf8");
      for (const { spec, line } of extractImportSpecifiers(text)) {
        const reason = classifyImport(spec, file, app, workspaces);
        if (reason) {
          violations.push({
            rule: "import-boundary",
            file: rel,
            line,
            importPath: spec,
            message: `${rel}:${line}: forbidden import "${spec}" (${reason})`,
          });
        }
      }
    }
  }
  return violations;
}

/**
 * @param {string} spec @param {string} file
 * @param {{ dir: string }} app
 * @param {ReturnType<typeof listWorkspaces>} workspaces
 * @returns {string | undefined}
 */
function classifyImport(spec, file, app, workspaces) {
  if (spec.startsWith(".") || path.isAbsolute(spec)) {
    const target = path.resolve(path.dirname(file), spec);
    const owner = workspaces.find(
      (w) => w.dir !== app.dir && (target === w.dir || target.startsWith(w.dir + path.sep)),
    );
    return owner ? `reaches into workspace ${toPosix(path.basename(owner.dir))} by relative path` : undefined;
  }
  // Bare specifier: match against workspace package names.
  for (const w of workspaces) {
    if (w.dir === app.dir) continue;
    if (spec !== w.name && !spec.startsWith(w.name + "/")) continue;
    if (spec === w.name) return undefined;
    const sub = "./" + spec.slice(w.name.length + 1);
    if (/^\.\/src(\/|$)/.test(sub)) return `reaches into ${w.name} src`;
    if (!exportsAllows(w.exports, sub)) return `deep import not in ${w.name} exports`;
    return undefined;
  }
  return undefined;
}

/** @param {string} root @returns {Violation[]} */
export function checkHorrorTerms(root) {
  /** @type {Violation[]} */
  const violations = [];
  const re = new RegExp(FORBIDDEN_TERMS.join("|"), "i");
  for (const d of HORROR_FREE_DIRS) {
    for (const file of walk(path.join(root, d))) {
      if (!SOURCE_EXT.has(path.extname(file))) continue;
      const rel = toPosix(path.relative(root, file));
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((text, i) => {
        const m = re.exec(text);
        if (m) {
          violations.push({
            rule: "horror-term",
            file: rel,
            line: i + 1,
            message: `${rel}:${i + 1}: horror-specific term "${m[0].toLowerCase()}" is not allowed in ${d}`,
          });
        }
      });
    }
  }
  return violations;
}

/** @param {string} root @returns {Violation[]} */
export function checkPackagesDoNotImportApps(root) {
  /** @type {Violation[]} */
  const violations = [];
  const workspaces = listWorkspaces(root);
  const apps = appWorkspaces(root, workspaces);
  const appDirs = [path.join(root, "apps"), ...ROOT_APPS.map((n) => path.join(root, n))];
  for (const pkg of workspaces.filter((w) => path.dirname(w.dir) === path.join(root, "packages"))) {
    for (const file of walk(pkg.dir)) {
      if (!SOURCE_EXT.has(path.extname(file))) continue;
      const rel = toPosix(path.relative(root, file));
      for (const { spec, line } of extractImportSpecifiers(readFileSync(file, "utf8"))) {
        let hit = false;
        if (spec.startsWith(".") || path.isAbsolute(spec)) {
          const target = path.resolve(path.dirname(file), spec);
          hit = appDirs.some((dir) => target === dir || target.startsWith(dir + path.sep));
        } else {
          hit =
            /^(\.\/)?(apps|controller|demo)(\/|$)/.test(spec) ||
            apps.some((a) => spec === a.name || spec.startsWith(a.name + "/"));
        }
        if (hit) {
          violations.push({
            rule: "package-imports-app",
            file: rel,
            line,
            importPath: spec,
            message: `${rel}:${line}: packages must not import from apps: "${spec}"`,
          });
        }
      }
    }
  }
  return violations;
}

/** @param {string} root @returns {Violation[]} */
export function checkPackageExports(root) {
  /** @type {Violation[]} */
  const violations = [];
  const packagesDir = path.join(root, "packages");
  for (const w of listWorkspaces(root).filter((x) => path.dirname(x.dir) === packagesDir)) {
    if (!w.hasExports) continue;
    const dirName = path.basename(w.dir);
    const rel = `packages/${dirName}/package.json`;
    /** @type {string[]} */
    const documented = Object.hasOwn(DOCUMENTED_EXPORTS, dirName)
      ? DOCUMENTED_EXPORTS[/** @type {keyof typeof DOCUMENTED_EXPORTS} */ (dirName)]
      : ["."];
    const field = w.exports;
    const keys =
      field !== null && typeof field === "object" && !Array.isArray(field) ? Object.keys(field) : ["."];
    for (const key of keys) {
      if (!documented.includes(key)) {
        violations.push({
          rule: "undocumented-export",
          file: rel,
          importPath: key,
          message: `${rel}: exports entry "${key}" is not a documented entry point`,
        });
      }
    }
  }
  return violations;
}

/** @param {string} root @returns {Violation[]} */
export function checkBoundaries(root) {
  return [
    ...checkImportBoundaries(root),
    ...checkHorrorTerms(root),
    ...checkPackagesDoNotImportApps(root),
    ...checkPackageExports(root),
  ];
}

/** @param {string} root @returns {number} exit code */
export function run(root) {
  const violations = checkBoundaries(root);
  for (const v of violations) console.error(`boundary lint: ${v.message}`);
  if (violations.length > 0) {
    console.error(`boundary lint failed with ${violations.length} violation(s)`);
    return 1;
  }
  console.log("boundary lint passed");
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  statSync(process.argv[1]).isFile() &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  process.exitCode = run(root);
}
