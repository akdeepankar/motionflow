/**
 * Phone mode wiring. Pure: the wire mode is a function of its inputs only.
 * Every tab is a wire mode. The Box tab also has a touch variant with a spin pad, used when
 * the phone sends no motion samples.
 */
import type { Tab } from "./state";

export interface WireInput {
  tab: Tab;
  /** True when the touch fallback (no motion samples) is active. */
  fallback: boolean;
  /** True on the Stickers tab while the keyboard screen is open. */
  text?: boolean;
}

/** Wire mode planned from the table, ignoring rejections. */
function planned(s: WireInput): string[] {
  if (s.tab === "sticker" && s.text === true) return ["sticker.text", "sticker"];
  return s.fallback && s.tab === "box" ? ["box.touch", "box"] : [s.tab];
}

/** Returns the wire mode for the state. When the planned mode is rejected it falls back to the tab itself. */
export function planWire(s: WireInput, rejected: ReadonlySet<string>): string {
  for (const name of planned(s)) {
    if (!rejected.has(name)) return name;
  }
  return baseWire(s.tab);
}

/** The wire mode of a tab, before any rejection. */
export function baseWire(tab: Tab): string {
  return tab;
}
