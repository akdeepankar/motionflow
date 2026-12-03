import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, Keypad, LayoutRenderer, Radar, Slider } from "../../packages/controller-ui/src";

const noop = (): void => {};
const SAFE = "x";
const box = { x: 0, y: 0, width: 1, height: 1 };

const markupChars = fc.constantFrom(
  "<script>alert(1)</script>",
  "<",
  ">",
  "&",
  "&amp;",
  "&lt;b&gt;",
  '"',
  "'",
  "<img src=x onerror=alert(1)>",
  "</div>",
  "a",
  " ",
);
/** Text of 1 to 8 pieces, so the result is non-empty. Callers slice to the field's limit. */
const text = fc.array(fc.oneof(markupChars, fc.string({ maxLength: 3 })), { minLength: 1, maxLength: 8 })
  .map((parts) => parts.join(""))
  .filter((s) => s.length > 0);

const tagSequence = (html: string): string[] => html.match(/<[^>]*>/g) ?? [];

/** Remove tags and decode the five entities React emits, giving the visible text. */
const visibleText = (html: string): string =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");

describe("plain-text rendering", () => {
  // Feature: controller-input-modes, Property 34: Text renders as plain text
  // **Validates: Requirements 14.5, 17.6**
  it("Button and Slider labels are escaped and do not change the tag sequence", () => {
    fc.assert(
      fc.property(text, (raw) => {
        const label = raw.slice(0, 32);
        fc.pre(label.length > 0);
        const button = (l: string) =>
          renderToStaticMarkup(
            <Button component={{ type: "button", id: "b", label: l, ...box }} onEvent={noop} />,
          );
        const slider = (l: string) =>
          renderToStaticMarkup(
            <Slider
              component={{ type: "slider", id: "s", min: 0, max: 10, label: l, ...box }}
              onEvent={noop}
            />,
          );
        for (const render of [button, slider]) {
          const html = render(label);
          expect(tagSequence(html)).toEqual(tagSequence(render(SAFE)));
          expect(visibleText(html)).toBe(label);
        }
      }),
    );
  });

  // Feature: controller-input-modes, Property 34: Text renders as plain text
  // **Validates: Requirements 14.5, 17.6**
  it("Keypad key labels are escaped and do not change the tag sequence", () => {
    fc.assert(
      fc.property(fc.array(text, { minLength: 1, maxLength: 6 }), (raws) => {
        const labels = raws.map((r) => r.slice(0, 8)).filter((l) => l.length > 0);
        fc.pre(labels.length > 0);
        const render = (ls: string[]) =>
          renderToStaticMarkup(
            <Keypad
              component={{
                type: "keypad",
                id: "k",
                keys: ls.map((label, i) => ({ id: `k${i}`, label })),
                ...box,
              }}
              onEvent={noop}
            />,
          );
        const html = render(labels);
        expect(tagSequence(html)).toEqual(tagSequence(render(labels.map(() => SAFE))));
        expect(visibleText(html)).toBe(labels.join(""));
      }),
    );
  });

  // Feature: controller-input-modes, Property 34: Text renders as plain text
  // **Validates: Requirements 14.5, 17.6**
  it("Radar point labels are escaped and do not change the tag sequence", () => {
    fc.assert(
      fc.property(fc.array(text, { minLength: 1, maxLength: 5 }), (raws) => {
        const labels = raws.map((r) => r.slice(0, 16)).filter((l) => l.length > 0);
        fc.pre(labels.length > 0);
        const render = (ls: string[]) =>
          renderToStaticMarkup(
            <Radar
              component={{ type: "radar", id: "r", ...box }}
              points={ls.map((label, i) => ({ angle: i * 10, distance: 0.5, label }))}
            />,
          );
        const html = render(labels);
        expect(tagSequence(html)).toEqual(tagSequence(render(labels.map(() => SAFE))));
        expect(visibleText(html)).toBe(labels.map((l) => `\u25CF${l}`).join(""));
      }),
    );
  });

  // Feature: controller-input-modes, Property 34: Text renders as plain text
  // **Validates: Requirements 14.5, 17.6**
  it("a whole Layout keeps its tag sequence whatever the label text", () => {
    fc.assert(
      fc.property(text, text, (a, b) => {
        const button = a.slice(0, 32);
        const key = b.slice(0, 8);
        fc.pre(button.length > 0 && key.length > 0);
        const render = (bl: string, kl: string) =>
          renderToStaticMarkup(
            <LayoutRenderer
              layout={{
                components: [
                  { type: "button", id: "b", label: bl, ...box },
                  { type: "keypad", id: "k", keys: [{ id: "k1", label: kl }], ...box },
                ],
              }}
              onEvent={noop}
              radarPoints={{}}
              effects={{}}
            />,
          );
        const html = render(button, key);
        expect(tagSequence(html)).toEqual(tagSequence(render(SAFE, SAFE)));
        expect(visibleText(html)).toBe(button + key);
      }),
    );
  });
});
