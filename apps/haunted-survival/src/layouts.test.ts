import { describe, expect, it } from "vitest";
import type { Layout } from "@motionflow/core";
import { MODES, PLAY_LOOK, PLAY_LOOK_BOW, layoutProblems, registerModes } from "./layouts";

type Comp = Layout["components"][number];

function find(layout: Layout, id: string): Comp {
  const c = layout.components.find((x) => x.id === id);
  if (!c) throw new Error(`missing ${id}`);
  return c;
}

function size(c: Comp): { width: number; height: number } {
  if (c.type === "motion") throw new Error("motion has no size");
  return { width: c.width, height: c.height };
}

function box(id: string, x: number, y: number, width: number, height: number): Comp {
  return { type: "button", id, label: id, x, y, width, height };
}

describe("layouts", () => {
  it("lobby has look, tilt and a large START (2.4)", () => {
    const ids = MODES.lobby.components.map((c) => c.id);
    expect(ids).toEqual(["look", "tilt", "start"]);
    const s = size(find(MODES.lobby, "start"));
    expect(s.width).toBeGreaterThanOrEqual(0.8);
    expect(s.height).toBeGreaterThanOrEqual(0.5);
  });

  it("over has look and a large PLAY AGAIN with input name again (2.5)", () => {
    expect(MODES.over.components.map((c) => c.id)).toEqual(["look", "again"]);
    const s = size(find(MODES.over, "again"));
    expect(s.width).toBeGreaterThanOrEqual(0.8);
    expect(s.height).toBeGreaterThanOrEqual(0.5);
  });

  it("gun screens have the weapon dial along the bottom and the gun controls with Fire, Reload, Recenter sizes (2.6-2.8)", () => {
    expect(MODES.pistol.components.map((c) => c.id)).toEqual([
      "look", "tilt", "radar", "recenter", "reload", "move", "button.fire", "weapon",
    ]);
    for (const w of ["pistol", "shotgun", "rifle", "bow"] as const) {
      const dial = find(MODES[w], "weapon");
      expect(dial.type).toBe("slider");
      if (dial.type === "slider") {
        expect(dial.variant).toBe("dial");
        expect(dial.labels).toEqual(["PISTOL", "SHOTGUN", "RIFLE", "BOW"]);
        // The wheel starts on the weapon in hand and sits in the bottom fifth of the screen.
        expect(dial.value).toBe(["pistol", "shotgun", "rifle", "bow"].indexOf(w));
        expect(dial.y).toBeGreaterThan(0.75);
      }
    }
    const fire = size(find(MODES.pistol, "button.fire"));
    expect(fire.width).toBeGreaterThanOrEqual(0.4);
    expect(fire.height).toBeGreaterThanOrEqual(0.3);
    for (const id of ["recenter", "reload"]) {
      const s = size(find(MODES.pistol, id));
      expect(s.width).toBeGreaterThanOrEqual(0.25);
      expect(s.height).toBeGreaterThanOrEqual(0.1);
    }
  });

  it("PLAY_LOOK has the weapon dial and both joysticks", () => {
    expect(PLAY_LOOK.components.map((c) => c.id)).toEqual([
      "look", "tilt", "radar", "recenter", "reload", "stick", "move", "button.fire", "weapon",
    ]);
    expect(find(PLAY_LOOK, "stick").type).toBe("joystick");
    const fire = size(find(PLAY_LOOK, "button.fire"));
    expect(fire.width).toBeGreaterThanOrEqual(0.4);
    expect(fire.height).toBeGreaterThanOrEqual(0.3);
  });

  it("every layout is valid and has at most 10 components (2.9, 2.10)", () => {
    for (const layout of [...Object.values(MODES), PLAY_LOOK, PLAY_LOOK_BOW]) {
      expect(layoutProblems(layout)).toEqual([]);
      expect(layout.components.length).toBeLessThanOrEqual(10);
    }
  });
});

describe("layoutProblems", () => {
  it("reports overlapping components", () => {
    const problems = layoutProblems({ components: [box("a", 0, 0, 0.5, 0.5), box("b", 0.4, 0.4, 0.5, 0.5)] });
    expect(problems.some((p) => p.includes("overlaps"))).toBe(true);
  });

  it("allows touching edges", () => {
    expect(layoutProblems({ components: [box("a", 0, 0, 0.5, 0.5), box("b", 0.5, 0, 0.5, 0.5)] })).toEqual([]);
  });

  it("reports out-of-bounds components", () => {
    const problems = layoutProblems({ components: [box("a", 0.6, 0, 0.5, 0.5)] });
    expect(problems.some((p) => p.includes("outside"))).toBe(true);
  });

  it("reports more than 16 components", () => {
    const motion: Comp[] = Array.from({ length: 17 }, (_, i) => ({
      type: "motion",
      id: `m${i}`,
      source: "gyroscope",
      rate: 10,
    }));
    const problems = layoutProblems({ components: motion });
    expect(problems.some((p) => p.includes("17 Components"))).toBe(true);
  });
});

describe("registerModes", () => {
  it("registers every mode on a valid host", () => {
    const names: string[] = [];
    const result = registerModes({ registerMode: (name) => void names.push(name) });
    expect(result.rejected).toEqual([]);
    expect(names).toEqual(["lobby", "pistol", "shotgun", "rifle", "bow", "over"]);
  });

  it("rejects an invalid layout without throwing or registering it (2.12)", () => {
    const original = MODES.pistol;
    const names: string[] = [];
    MODES.pistol = { components: [box("a", 0, 0, 0.6, 0.6), box("b", 0.3, 0.3, 0.6, 0.6)] };
    try {
      let result: ReturnType<typeof registerModes> | undefined;
      expect(() => {
        result = registerModes({ registerMode: (name) => void names.push(name) });
      }).not.toThrow();
      expect(result?.rejected).toEqual(["pistol"]);
      expect(names).toEqual(["lobby", "shotgun", "rifle", "bow", "over"]);
    } finally {
      MODES.pistol = original;
    }
  });
});
