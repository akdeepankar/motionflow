/**
 * Per-frame input coalescing. Keeps the last entry of each continuous name, in the
 * position where that last entry arrived, and every other entry in arrival order.
 */
export function coalesceFrame<T extends { name: string }>(
  batch: readonly T[],
  isContinuous: (name: string) => boolean,
): T[] {
  const lastIndex = new Map<string, number>();
  batch.forEach((entry, i) => {
    if (isContinuous(entry.name)) lastIndex.set(entry.name, i);
  });
  return batch.filter((entry, i) => !isContinuous(entry.name) || lastIndex.get(entry.name) === i);
}
