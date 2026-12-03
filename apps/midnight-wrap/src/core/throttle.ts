/**
 * Per-kind echo throttle. The first offer for a kind goes out at once. Offers
 * inside the gap replace the pending item, and `due` releases the latest one
 * when the gap has passed. Time is an argument; there are no timers.
 */

import type { EchoOut } from "./echo";

interface Slot {
  lastAt: number;
  pending: EchoOut | null;
}

export class Throttle<K extends string> {
  private readonly slots = new Map<K, Slot>();

  /** `defaultGapMs` applies to every kind not listed in `gapMs`. */
  constructor(
    private readonly gapMs: Partial<Record<K, number>> = {},
    private readonly defaultGapMs = 250,
  ) {}

  private gap(kind: K): number {
    return this.gapMs[kind] ?? this.defaultGapMs;
  }

  /** Returns `payload` when it may go out now, else holds it as the pending item. */
  offer(kind: K, payload: EchoOut, nowMs: number): EchoOut | null {
    const slot = this.slots.get(kind);
    if (slot === undefined || nowMs - slot.lastAt >= this.gap(kind)) {
      this.slots.set(kind, { lastAt: nowMs, pending: null });
      return payload;
    }
    slot.pending = payload;
    return null;
  }

  /** Releases every pending item whose gap has passed. */
  due(nowMs: number): EchoOut[] {
    const released: EchoOut[] = [];
    for (const [kind, slot] of this.slots) {
      if (slot.pending !== null && nowMs - slot.lastAt >= this.gap(kind)) {
        released.push(slot.pending);
        slot.pending = null;
        slot.lastAt = nowMs;
      }
    }
    return released;
  }

  /** Time at which the earliest pending item becomes due, or null. */
  nextDueAt(): number | null {
    let next: number | null = null;
    for (const [kind, slot] of this.slots) {
      if (slot.pending === null) continue;
      const at = slot.lastAt + this.gap(kind);
      if (next === null || at < next) next = at;
    }
    return next;
  }
}
