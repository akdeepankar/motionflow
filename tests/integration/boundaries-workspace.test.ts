// Tests for the boundary lint and workspace configuration.
// Validates: Requirements 1.1, 1.2, 1.3, 1.10, 1.11, 11.13
// controller-input-modes: Requirements 16.4, 16.5, 16.6, 16.9
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain .mjs script without type declarations
import * as lint from "../../scripts/check-boundaries.mjs";

type Violation = { rule: string; file: string; message: string; importPath?: string; line?: number };
const checkBoundaries = lint.checkBoundaries as (root: string) => Violation[];
const run = lint.run as (root: string) => number;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tmpRoots: string[] = [];

function write(root: string, rel: string, content: string): void {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "mf-boundary-"));
  tmpRoots.push(root);
  // Library workspace with a restricted exports map.
  write(
    root,
    "packages/core/package.json",
    JSON.stringify({
      name: "@motionflow/core",
      exports: { ".": "./src/index.ts", "./controller": "./src/controller.ts", "./qr": "./src/qr.ts" },
    }),
  );
  write(root, "packages/core/src/index.ts", "export {};\n");
  write(root, "apps/demo/package.json", JSON.stringify({ name: "@motionflow/demo" }));
  for (const [rel, content] of Object.entries(files)) write(root, rel, content);
  return root;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tmpRoots.length) rmSync(tmpRoots.pop()!, { recursive: true, force: true });
});

describe("boundary lint: import boundaries", () => {
  it("passes for imports through the package root and exported subpaths", () => {
    const root = fixture({
      "apps/demo/src/main.ts":
        'import a from "@motionflow/core";\nimport b from "@motionflow/core/controller";\nimport c from "./local";\nimport z from "zod";\n',
    });
    expect(checkBoundaries(root)).toEqual([]);
  });

  it("reports an import into another workspace's src with file and import path", () => {
    const root = fixture({ "apps/demo/src/main.ts": 'import x from "@motionflow/core/src/index";\n' });
    const v = checkBoundaries(root);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({
      rule: "import-boundary",
      file: "apps/demo/src/main.ts",
      importPath: "@motionflow/core/src/index",
      line: 1,
    });
    expect(v[0]!.message).toContain("apps/demo/src/main.ts");
    expect(v[0]!.message).toContain("@motionflow/core/src/index");
  });

  it("reports a deep import outside the exports map", () => {
    const root = fixture({ "apps/demo/src/main.ts": 'const m = await import("@motionflow/core/internal");\n' });
    const v = checkBoundaries(root);
    expect(v.map((x) => x.importPath)).toEqual(["@motionflow/core/internal"]);
  });

  it("reports a relative import that escapes into another workspace", () => {
    const root = fixture({ "apps/demo/src/main.ts": 'import x from "../../../packages/core/src/index";\n' });
    const v = checkBoundaries(root);
    expect(v).toHaveLength(1);
    expect(v[0]!.rule).toBe("import-boundary");
  });

  it("ignores commented-out imports", () => {
    const root = fixture({
      "apps/demo/src/main.ts": '// import x from "@motionflow/core/src/index";\n/* import y from "@motionflow/core/internal"; */\n',
    });
    expect(checkBoundaries(root)).toEqual([]);
  });

  it("does not restrict imports made from packages (only apps)", () => {
    const root = fixture({ "packages/core/src/other.ts": 'import x from "@motionflow/core/src/index";\n' });
    expect(checkBoundaries(root)).toEqual([]);
  });
});

describe("boundary lint: horror terms", () => {
  it.each(["haunted", "Ghost", "HORROR", "spooky", "Monster", "survival"])(
    "reports %s in packages/core, packages/protocol and services/relay",
    (term) => {
      const root = fixture({
        "packages/core/src/a.ts": `export const x = "${term}";\n`,
        "packages/protocol/src/b.ts": `// ${term}\n`,
        "services/relay/src/c.ts": `const ${term.toLowerCase()}Level = 1;\n`,
      });
      const v = checkBoundaries(root).filter((x) => x.rule === "horror-term");
      expect(v.map((x) => x.file).sort()).toEqual([
        "packages/core/src/a.ts",
        "packages/protocol/src/b.ts",
        "services/relay/src/c.ts",
      ]);
      expect(v[0]!.line).toBe(1);
    },
  );

  it("allows horror terms in apps and other packages", () => {
    const root = fixture({
      "apps/demo/src/main.ts": "export const t = 'haunted ghost';\n",
      "packages/sensors/src/x.ts": "export const t = 'monster';\n",
    });
    expect(checkBoundaries(root)).toEqual([]);
  });

  it("passes on a clean tree", () => {
    const root = fixture({
      "packages/core/src/a.ts": "export const x = 1;\n",
      "services/relay/src/c.ts": "export const y = 2;\n",
    });
    expect(checkBoundaries(root)).toEqual([]);
  });
});

describe("boundary lint: packages must not import apps", () => {
  it.each([
    ["relative path", 'import x from "../../../apps/demo/src/main";\n', "../../../apps/demo/src/main"],
    ["app package name", 'export * from "@motionflow/demo";\n', "@motionflow/demo"],
    ["dynamic import of an app subpath", 'await import("@motionflow/demo/src/main");\n', "@motionflow/demo/src/main"],
  ])("reports a %s import with file and specifier", (_label, source, spec) => {
    const root = fixture({ "packages/sensors/src/a.ts": source });
    const v = checkBoundaries(root);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({
      rule: "package-imports-app",
      file: "packages/sensors/src/a.ts",
      importPath: spec,
      line: 1,
    });
    expect(v[0]!.message).toContain("packages/sensors/src/a.ts");
    expect(v[0]!.message).toContain(spec);
  });

  it("does not flag package-to-package imports", () => {
    const root = fixture({ "packages/sensors/src/a.ts": 'import x from "@motionflow/core";\n' });
    expect(checkBoundaries(root)).toEqual([]);
  });
});

describe("boundary lint: documented exports", () => {
  it("reports an exports entry that is not a documented entry point", () => {
    const root = fixture({
      "packages/sensors/package.json": JSON.stringify({
        name: "@motionflow/sensors",
        exports: { ".": "./src/index.ts", "./internal": "./src/internal.ts" },
      }),
    });
    const v = checkBoundaries(root);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({
      rule: "undocumented-export",
      file: "packages/sensors/package.json",
      importPath: "./internal",
    });
    expect(v[0]!.message).toContain("./internal");
  });

  it("reports an extra subpath on packages/core", () => {
    const root = fixture({
      "packages/core/package.json": JSON.stringify({
        name: "@motionflow/core",
        exports: { ".": "./src/index.ts", "./controller": "./src/controller.ts", "./src/*": "./src/*.ts" },
      }),
    });
    expect(checkBoundaries(root).map((x) => [x.rule, x.importPath])).toEqual([["undocumented-export", "./src/*"]]);
  });

  it("accepts a single root entry for packages without documented subpaths", () => {
    const root = fixture({
      "packages/sensors/package.json": JSON.stringify({ name: "@motionflow/sensors", exports: { ".": "./src/index.ts" } }),
    });
    expect(checkBoundaries(root)).toEqual([]);
  });
});

describe("boundary lint: run()", () => {
  it("returns 0 for a clean tree and non-zero with messages for violations", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(run(fixture({}))).toBe(0);
    const bad = fixture({ "packages/core/src/a.ts": "export const ghost = 1;\n" });
    expect(run(bad)).not.toBe(0);
    expect(err.mock.calls.flat().join("\n")).toContain("packages/core/src/a.ts");
  });

  it("passes on the real repository", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(checkBoundaries(repoRoot)).toEqual([]);
  });
});

describe("workspace configuration", () => {
  const dirs = [
    "packages/core",
    "packages/protocol",
    "packages/sensors",
    "packages/controller-ui",
    "packages/react",
    "services/relay",
    "controller",
    "demo",
    "apps/haunted-survival",
    "apps/midnight-wrap",
  ];

  it.each(dirs)("%s has package.json and tsconfig.json", (d) => {
    expect(existsSync(path.join(repoRoot, d, "package.json"))).toBe(true);
    expect(existsSync(path.join(repoRoot, d, "tsconfig.json"))).toBe(true);
  });

  it("declares the packages/*, services/* and apps/* workspace globs, and the controller and demo apps", () => {
    const yaml = readFileSync(path.join(repoRoot, "pnpm-workspace.yaml"), "utf8");
    for (const glob of ["packages/*", "services/*", "apps/*", "controller", "demo"]) {
      expect(yaml).toMatch(new RegExp(`^\\s*-\\s*["']?${glob.replace("*", "\\*")}["']?\\s*$`, "m"));
    }
  });

  it("root package.json defines the required scripts", () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    for (const s of ["build", "typecheck", "test", "dev", "lint", "certs"]) {
      expect(pkg.scripts[s]).toBeTypeOf("string");
    }
  });

  it("shared tsconfig enables strict mode and workspaces extend it", () => {
    const base = JSON.parse(readFileSync(path.join(repoRoot, "tsconfig.base.json"), "utf8"));
    expect(base.compilerOptions.strict).toBe(true);
    for (const d of dirs) {
      const ts = JSON.parse(readFileSync(path.join(repoRoot, d, "tsconfig.json"), "utf8"));
      expect(ts.extends).toMatch(/tsconfig\.base\.json$/);
      expect(ts.compilerOptions?.strict).not.toBe(false);
    }
  });

  it(".gitignore covers .certs/", () => {
    const lines = readFileSync(path.join(repoRoot, ".gitignore"), "utf8").split(/\r?\n/).map((l) => l.trim());
    expect(lines.some((l) => l === ".certs/" || l === ".certs" || l === "/.certs/")).toBe(true);
  });
});

describe("boundary lint: apps at the top of the repository", () => {
  const rootAppFixture = (files: Record<string, string>): string =>
    fixture({ "controller/package.json": JSON.stringify({ name: "@motionflow/app-controller" }), ...files });

  it("checks controller and demo like the apps under apps/", () => {
    const root = rootAppFixture({
      "controller/src/main.ts": 'import x from "@motionflow/core/src/index";\n',
      "demo/package.json": JSON.stringify({ name: "@motionflow/app-demo" }),
      "demo/src/main.ts": 'import y from "../../packages/core/src/index";\n',
    });
    const v = checkBoundaries(root).filter((x) => x.rule === "import-boundary");
    expect(v.map((x) => x.file).sort()).toEqual(["controller/src/main.ts", "demo/src/main.ts"]);
  });

  it("allows controller to use a public export", () => {
    const root = rootAppFixture({ "controller/src/main.ts": 'import x from "@motionflow/core/controller";\n' });
    expect(checkBoundaries(root)).toEqual([]);
  });

  it("reports a package that imports a root app", () => {
    const root = rootAppFixture({ "packages/sensors/src/x.ts": 'import a from "../../../controller/src/main";\n' });
    const v = checkBoundaries(root);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ rule: "package-imports-app", file: "packages/sensors/src/x.ts" });
  });
});
