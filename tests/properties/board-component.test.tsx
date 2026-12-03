import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Board } from "../../packages/controller-ui/src";
import { checkInputAgainstLayout, parseLayout, type Layout } from "../../packages/protocol/src";
import { createInputBridge } from "../../controller/src/input-bridge";

// Feature: board component. A surface with a palette row the phone can drag things onto.
// **Validates: board component in docs/protocol.md (no spec requirement yet)**

const board = (extra: Record<string, unknown> = {}): Layout =>
  ({
    components: [
      {
        type: "board",
        id: "pad",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        palette: [
          { id: "bat", label: "🦇" },
          { id: "ghost", label: "👻" },
        ],
        items: [{ id: "s0", label: "🦇", x: 0.5, y: 0.5, size: 0.3, rotation: 45 }],
        selected: "s0",
        ...extra,
      },
    ],
    sound: false,
  }) as Layout;

describe("board component", () => {
  it("accepts a valid board and the sound flag", () => {
    expect(parseLayout(board()).ok).toBe(true);
  });

  it("rejects a selected item that is not on the board, duplicate ids and out-of-range items", () => {
    expect(parseLayout(board({ selected: "nope" })).ok).toBe(false);
    expect(
      parseLayout(
        board({
          items: [
            { id: "a", label: "x", x: 0.5, y: 0.5, size: 0.2 },
            { id: "a", label: "y", x: 0.5, y: 0.5, size: 0.2 },
          ],
          selected: undefined,
        }),
      ).ok,
    ).toBe(false);
    expect(parseLayout(board({ items: [{ id: "s0", label: "x", x: 1.5, y: 0.5, size: 0.2 }] })).ok).toBe(false);
    expect(parseLayout(board({ unknown: 1 })).ok).toBe(false);
  });

  it("checks board inputs against the palette and the items", () => {
    const layout = board();
    expect(checkInputAgainstLayout(layout, "pad", { op: "add", key: "ghost" }).ok).toBe(true);
    expect(checkInputAgainstLayout(layout, "pad", { op: "add", key: "ghost", x: 0.1, y: 0.2 }).ok).toBe(true);
    expect(checkInputAgainstLayout(layout, "pad", { op: "add", key: "witch" }).ok).toBe(false);
    expect(checkInputAgainstLayout(layout, "pad", { op: "move", item: "s0", x: 0.2, y: 0.3 }).ok).toBe(true);
    expect(checkInputAgainstLayout(layout, "pad", { op: "move", item: "s9", x: 0.2, y: 0.3 }).ok).toBe(false);
    expect(checkInputAgainstLayout(layout, "pad", { op: "move", item: "s0", x: 2, y: 0.3 }).ok).toBe(false);
    expect(checkInputAgainstLayout(layout, "pad", { op: "select" }).ok).toBe(true);
    expect(checkInputAgainstLayout(layout, "pad", { op: "select", item: "s0" }).ok).toBe(true);
    expect(checkInputAgainstLayout(layout, "pad", { op: "spin" }).ok).toBe(false);
  });

  it("the input bridge sends board events that pass the check", () => {
    const layout = board();
    const bridge = createInputBridge({ now: () => 1000, getMode: () => "sticker" });
    fc.assert(
      fc.property(
        fc.oneof(
          fc.record({ op: fc.constant("add" as const), key: fc.constantFrom("bat", "ghost") }),
          fc.record({
            op: fc.constant("add" as const),
            key: fc.constantFrom("bat", "ghost"),
            x: fc.double({ min: 0, max: 1, noNaN: true }),
            y: fc.double({ min: 0, max: 1, noNaN: true }),
          }),
          fc.record({
            op: fc.constant("move" as const),
            item: fc.constant("s0"),
            x: fc.double({ min: 0, max: 1, noNaN: true }),
            y: fc.double({ min: 0, max: 1, noNaN: true }),
            phase: fc.constantFrom("move" as const, "end" as const),
          }),
          fc.record({ op: fc.constant("select" as const) }),
          fc.record({ op: fc.constant("select" as const), item: fc.constant("s0") }),
        ),
        (event) => {
          const out = bridge.handle({ type: "board", id: "pad", ...event });
          expect(out).toHaveLength(1);
          const sub = out[0]!;
          expect(sub.name).toBe("pad");
          expect(sub.mode).toBe("sticker");
          expect(checkInputAgainstLayout(layout, "pad", sub.payload).ok).toBe(true);
        },
      ),
    );
  });

  it("renders labels as plain text", () => {
    const html = renderToStaticMarkup(
      <Board
        component={{
          type: "board",
          id: "pad",
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          palette: [{ id: "k", label: "<b>x</b>" }],
          items: [{ id: "i", label: "<i>y</i>", x: 0.5, y: 0.5, size: 0.2 }],
        }}
        onEvent={() => {}}
      />,
    );
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("<i>");
    expect(html).toContain("&lt;b&gt;");
  });
});
