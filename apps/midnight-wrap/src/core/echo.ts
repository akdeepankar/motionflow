/**
 * Echo builders: the Feedback messages the phone gets when the design changes. The phone shows
 * no text for a choice: the choice is drawn as selected on its own screen. All that is sent is
 * a short buzz when a sticker goes on or cannot. Pure: no DOM, no timers. The phone link adds
 * `deviceId`.
 */
import type { FeedbackPayload } from "@motionflow/core";
import type { ProductState, Rejection } from "./state";

export type EchoKind = "haptic";

/** Messages carry no `deviceId`; the link adds it. */
export interface EchoOut {
  kind: EchoKind;
  messages: FeedbackPayload[];
}

const STICKER_HAPTIC_MS = 25;
const LIMIT_HAPTIC_MS = 70;
const SNAPSHOT_HAPTIC_MS = 40;

function buzz(ms: number): EchoOut {
  return { kind: "haptic", messages: [{ kind: "haptic", pattern: [ms] }] };
}

/** A short buzz when a snapshot is taken. */
export function echoForSnapshot(): EchoOut[] {
  return [buzz(SNAPSHOT_HAPTIC_MS)];
}

export function echoForAction(before: ProductState, after: ProductState, rejected: Rejection | null): EchoOut[] {
  if (rejected === "sticker_limit") return [buzz(LIMIT_HAPTIC_MS)];
  if (rejected !== null) return [];
  if (after.design.stickers.length > before.design.stickers.length) return [buzz(STICKER_HAPTIC_MS)];
  return [];
}
