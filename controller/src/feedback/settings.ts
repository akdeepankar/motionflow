import { z } from "zod";

/** `localStorage` key that holds the feedback on/off setting. */
export const FEEDBACK_STORAGE_KEY = "motionflow.feedback";

const StoredSettingSchema = z.boolean();

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface FeedbackSettings {
  get(): boolean;
  set(enabled: boolean): void;
}

/** Parses a stored value. Anything missing or corrupt means feedback is on. */
export function parseStoredFeedback(raw: string | null | undefined): boolean {
  if (raw == null) return true;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return true;
  }
  const parsed = StoredSettingSchema.safeParse(json);
  return parsed.success ? parsed.data : true;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Feedback setting backed by `localStorage`. When storage is unavailable or
 * throws, the value is kept in memory for the life of the page.
 */
export function createFeedbackSettings(storage: StorageLike | null = defaultStorage()): FeedbackSettings {
  let memory = true;
  let useMemory = storage === null;
  return {
    get() {
      if (!useMemory && storage) {
        try {
          memory = parseStoredFeedback(storage.getItem(FEEDBACK_STORAGE_KEY));
        } catch {
          useMemory = true;
        }
      }
      return memory;
    },
    set(enabled) {
      memory = enabled;
      if (useMemory || !storage) return;
      try {
        storage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(enabled));
      } catch {
        useMemory = true;
      }
    },
  };
}
