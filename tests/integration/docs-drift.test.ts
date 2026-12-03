import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ErrorCode, MESSAGE_KINDS, MessageSchema } from "../../packages/protocol/src";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

/** Collects every field name reachable in a payload schema (including nested objects and unions). */
function fieldNames(schema: z.ZodTypeAny, out = new Set<string>()): Set<string> {
  if (schema instanceof z.ZodObject) {
    for (const [key, value] of Object.entries(schema.shape as Record<string, z.ZodTypeAny>)) {
      out.add(key);
      fieldNames(value, out);
    }
  } else if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    fieldNames(schema.unwrap(), out);
  } else if (schema instanceof z.ZodArray) {
    fieldNames(schema.element, out);
  } else if (schema instanceof z.ZodEffects) {
    fieldNames(schema.innerType(), out);
  } else if (schema instanceof z.ZodDiscriminatedUnion || schema instanceof z.ZodUnion) {
    for (const option of schema.options as z.ZodTypeAny[]) fieldNames(option, out);
  }
  return out;
}

function sections(markdown: string, level: string): Map<string, string> {
  const map = new Map<string, string>();
  const parts = markdown.split(new RegExp(`^${level} `, "m")).slice(1);
  for (const part of parts) {
    const [title = "", ...rest] = part.split("\n");
    // The README marks its sections with a leading ꩜, like DEVPOST.md. The title is the text after it.
    map.set(title.trim().replace(/^꩜\s*/, ""), rest.join("\n"));
  }
  return map;
}

describe("docs/protocol.md matches the protocol source", () => {
  const doc = read("docs/protocol.md");
  const kindSections = sections(doc, "###");

  it("documents every message kind with direction, fields and error codes", () => {
    for (const kind of MESSAGE_KINDS) {
      const body = kindSections.get(`\`${kind}\``);
      expect(body, `section for ${kind}`).toBeDefined();
      expect(body, `${kind} direction`).toMatch(/\*\*Direction:\*\*/);
      expect(body, `${kind} error codes`).toMatch(/Error codes/);
    }
    // No section for a kind that no longer exists.
    for (const title of kindSections.keys()) {
      const name = title.replace(/`/g, "");
      if (/^[a-z]+(\.[a-z]+)?$/.test(name) && !name.includes(" ")) {
        expect(MESSAGE_KINDS as readonly string[], `${name} is not a protocol kind`).toContain(name);
      }
    }
  });

  it("documents every payload field of every kind", () => {
    for (const option of MessageSchema.options) {
      const kind = option.shape.type.value as string;
      const body = kindSections.get(`\`${kind}\``) ?? "";
      for (const name of fieldNames(option.shape.payload)) {
        const re = new RegExp("`([\\w.]*\\.)?" + name.replace(/\./g, "\\.") + "`");
        expect(body, `field ${kind}.${name}`).toMatch(re);
      }
    }
  });

  it("documents the envelope fields", () => {
    const envelope = doc.split("## Message kinds")[0]!;
    for (const field of ["v", "type", "payload"]) expect(envelope).toContain(`\`${field}\``);
  });

  it("lists every error code with a meaning, and only real codes", () => {
    const table = sections(doc, "##").get("Error codes") ?? "";
    for (const code of ErrorCode.options) {
      expect(table, `error code ${code}`).toMatch(new RegExp("\\|\\s*`" + code + "`\\s*\\|\\s*\\S+"));
    }
    const listed = [...table.matchAll(/^\|\s*`([a-z_]+)`\s*\|/gm)].map((m) => m[1]);
    for (const code of listed) expect(ErrorCode.options as readonly string[]).toContain(code);
    // Codes named in per-kind lists must exist.
    for (const body of kindSections.values()) {
      const errorPart = body.split("Error codes")[1] ?? "";
      for (const m of errorPart.matchAll(/^- `([a-z_]+)`:/gm)) {
        expect(ErrorCode.options as readonly string[]).toContain(m[1]);
      }
    }
  });
});

describe("README.md", () => {
  const readme = read("README.md");
  const lines = readme.split("\n");
  const h2 = sections(readme, "##");

  it("starts with the name and a tagline of 1 to 120 characters, then describes the project and what you can build", () => {
    expect(lines[0]).toMatch(/^# (꩜ )?MotionFlow$/);
    const intro = readme.split("\n---\n")[0]!;
    const blocks = intro
      .split("\n")
      .slice(1)
      .join("\n")
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);
    expect(blocks[0]).toBe("One Device. Infinite Interactions.");
    expect(blocks[0]!.length).toBeLessThanOrEqual(120);
    expect(blocks.some((b) => b.startsWith("MotionFlow is an open-source framework"))).toBe(true);
    for (const heading of ["Get started", "Build your own app", "How it works", "Built with Kiro", "Roadmap"]) {
      expect(readme, heading).toMatch(new RegExp(`^##+ (꩜ )?${heading}`, "m"));
    }
    expect(readme).toMatch(/^### \d\. Haunted Survival/m);
    expect(readme).toMatch(/^### \d\. Midnight Wrap/m);
  });
  it("lists prerequisites and one command each for install, dev, build and test", () => {
    const prereq = h2.get("Prerequisites") ?? "";
    expect(prereq).toMatch(/Node\.js \d+/);
    expect(prereq).toMatch(/pnpm \d+/);
    const commands = h2.get("Commands") ?? "";
    for (const cmd of ["pnpm install", "pnpm dev", "pnpm build", "pnpm test"]) expect(commands).toContain(cmd);
  });

  it("describes the five pairing steps in order", () => {
    const steps = h2.get("Pair a phone") ?? "";
    const numbered = [...steps.matchAll(/^(\d+)\. (.+)$/gm)];
    expect(numbered.map((m) => m[1])).toEqual(["1", "2", "3", "4", "5"]);
    expect(numbered[0]![2]).toMatch(/pnpm dev/);
    expect(numbered[1]![2]).toMatch(/Demo page/);
    expect(numbered[2]![2]).toMatch(/QR code/);
    expect(numbered[3]![2]).toMatch(/Fire/);
  });

  it("has a troubleshooting entry with a symptom for each required problem, naming the ports", () => {
    const t = h2.get("Troubleshooting") ?? "";
    const entries = t.split(/\n\s*\n/).map((e) => e.trim()).filter((e) => e.startsWith("**"));
    expect(entries).toHaveLength(7);
    const title = (e: string) => /^\*\*(.+?)\*\*/.exec(e)?.[1] ?? "";
    const find = (re: RegExp) => entries.find((e) => re.test(title(e)));
    const required: [string, RegExp][] = [
      ["different networks", /different networks/i],
      ["firewall", /firewall/i],
      ["certificate", /certificate/i],
      ["expired", /expired/i],
      ["session_full", /session_full/],
      ["websocket", /WebSocket/i],
    ];
    for (const [name, re] of required) {
      const entry = find(re);
      expect(entry, `troubleshooting entry: ${name}`).toBeDefined();
      expect(entry).toMatch(/Symptom:/);
    }
    for (const re of [/firewall/i, /WebSocket/i]) {
      const entry = find(re)!;
      for (const port of ["8787"]) expect(entry).toContain(port);
    }
    expect(find(/firewall/i)).toMatch(/5173/);
    expect(find(/firewall/i)).toMatch(/5174/);
  });

  it("gives each of the six phases a status in the roadmap", () => {
    const roadmap = h2.get("Roadmap") ?? "";
    for (const n of [1, 2, 3, 4, 5, 6]) {
      expect(roadmap).toMatch(new RegExp(`^- Phase ${n}, [^\\n]*: (done|partly done|not started)`, "m"));
    }
  });
});
describe("steering files", () => {
  const files = ["product", "architecture", "coding-standards", "testing", "browser-compatibility"];

  it("exist, have content, and use only documented front matter", () => {
    for (const name of files) {
      const path = `.kiro/steering/${name}.md`;
      expect(existsSync(join(root, path)), path).toBe(true);
      const text = read(path);
      expect(text.split("\n").filter((l) => l.trim() !== "").length).toBeGreaterThanOrEqual(1);
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
      if (!fm) continue;
      const keys = Object.fromEntries(
        fm[1]!.split("\n").map((l) => {
          const i = l.indexOf(":");
          return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")];
        }),
      );
      expect(Object.keys(keys).every((k) => ["inclusion", "fileMatchPattern", "name", "description"].includes(k))).toBe(true);
      expect(["always", "fileMatch", "manual", "auto"]).toContain(keys.inclusion);
      if (keys.inclusion === "fileMatch") expect(keys.fileMatchPattern, `${name} fileMatchPattern`).toBeTruthy();
    }
  });

  it("product.md has purpose, tagline, the no-horror statement and a numbered roadmap", () => {
    const t = read(".kiro/steering/product.md");
    expect(t).toContain("One Device. Infinite Interactions.");
    expect(t).toMatch(/no horror-specific logic/);
    const roadmap = t.split("## Roadmap")[1] ?? "";
    expect([...roadmap.matchAll(/^(\d+)\. Phase \d+/gm)].map((m) => m[1])).toEqual(["1", "2", "3", "4", "5", "6"]);
    const purpose = (t.split("## Purpose")[1] ?? "").split("##")[0]!.trim();
    expect(purpose.split(/(?<=[.!?])\s+/).filter(Boolean).length).toBeLessThanOrEqual(3);
  });

  it("architecture.md lists every package, the import rule and the ordered flow", () => {
    const t = read(".kiro/steering/architecture.md");
    for (const pkg of ["packages/protocol", "packages/core", "packages/sensors", "packages/controller-ui", "packages/react", "services/relay", "controller", "demo", "apps/haunted-survival"]) {
      expect(t, pkg).toContain(`\`${pkg}\``);
    }
    expect(t).toMatch(/import only from the public exports/i);
    const flow = t.split("## Phase 1 message flow")[1] ?? "";
    expect([...flow.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("coding-standards.md requires strict mode, Zod validation and restrained dependencies", () => {
    const t = read(".kiro/steering/coding-standards.md");
    expect(t).toMatch(/strict mode is required/i);
    expect(t).toMatch(/Zod at every trust boundary/);
    expect(t).toMatch(/new dependency only when no existing dependency or platform API/i);
  });

  it("testing.md states both conventions and names all 29 properties", () => {
    const t = read(".kiro/steering/testing.md");
    expect(t).toMatch(/## Vitest conventions/);
    expect(t).toMatch(/## fast-check conventions/);
    const list = t.split("## Phase 1 properties")[1] ?? "";
    expect([...list.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))).toEqual(Array.from({ length: 29 }, (_, i) => i + 1));
  });

  it("browser-compatibility.md states the secure-context rule and lists browsers with versions", () => {
    const t = read(".kiro/steering/browser-compatibility.md");
    expect(t).toMatch(/secure context/);
    expect(t).toMatch(/HTTPS or `localhost`/);
    const items = [...t.matchAll(/^- (.+): (\d+)/gm)];
    expect(items.length).toBeGreaterThanOrEqual(2);
  });
});

describe("docs/smoke-test.md", () => {
  it("has numbered steps, each with an expected result, covering the full milestone", () => {
    const t = read("docs/smoke-test.md");
    const rows = [...t.matchAll(/^\| (\d+) \| (.+?) \| (.+) \|$/gm)];
    expect(rows.length).toBeGreaterThanOrEqual(6);
    rows.forEach((r, i) => {
      expect(Number(r[1])).toBe(i + 1);
      expect(r[3]!.trim().length).toBeGreaterThan(0);
    });
    for (const topic of [/session creation/i, /scan/i, /Connected/, /Fire/, /Wi-Fi/i, /session ends|expire/i]) {
      expect(t).toMatch(topic);
    }
  });
});

describe("docs/dev-tls.md", () => {
  it("covers iOS, Android, verification and mkcert", () => {
    const t = read("docs/dev-tls.md");
    for (const heading of ["## iOS", "## Android", "## Alternative: mkcert"]) expect(t).toContain(heading);
    expect(t).toMatch(/Verify/);
  });
});
