/**
 * Debounced config writer. Storage and timer functions are injected, so this
 * file touches no DOM or Node API.
 */

import { CONFIG_KEY, printConfig, type SavedConfig } from "./config";

export const PERSIST_DEBOUNCE_MS = 300;

export interface StorageLike {
  setItem(key: string, value: string): void;
}

export interface PersistDeps {
  /** Missing storage (null or undefined) turns writes into no-ops. */
  storage: StorageLike | null | undefined;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  debounceMs?: number;
}

export interface Persister {
  /** Schedules a write of `config`, replacing any pending one. */
  schedule(config: SavedConfig): void;
  /** Writes the pending config now, if any. */
  flush(): void;
  /** Drops the pending write. */
  cancel(): void;
}

export function createPersister(deps: PersistDeps): Persister {
  const delay = deps.debounceMs ?? PERSIST_DEBOUNCE_MS;
  let handle: unknown = null;
  let pending: SavedConfig | null = null;

  function write(): void {
    handle = null;
    const config = pending;
    pending = null;
    if (config === null) return;
    try {
      deps.storage?.setItem(CONFIG_KEY, printConfig(config));
    } catch {
      // Storage full, blocked or removed: keep running without persistence.
    }
  }

  return {
    schedule(config) {
      pending = config;
      if (handle !== null) deps.clearTimer(handle);
      handle = deps.setTimer(write, delay);
    },
    flush() {
      if (handle !== null) deps.clearTimer(handle);
      write();
    },
    cancel() {
      if (handle !== null) deps.clearTimer(handle);
      handle = null;
      pending = null;
    },
  };
}
