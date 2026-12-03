import { z } from "zod";

const KEY = "haunted-survival.settings";

const SettingsSchema = z
  .object({
    /** Look speed multiplier. */
    sensitivity: z.number().finite().min(0.3).max(3),
    invertYaw: z.boolean(),
    invertPitch: z.boolean(),
    sound: z.boolean().default(true),
    haptics: z.boolean().default(true),
    reducedEffects: z.boolean().default(false),
    /** Highest score reached on this device. */
    best: z.number().int().min(0).max(1e9),
  })
  .strict();

export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1,
  invertYaw: false,
  invertPitch: false,
  sound: true,
  haptics: true,
  reducedEffects: false,
  best: 0,
};

/** Parses stored text. Never throws; anything missing, corrupt or out of range gives the defaults. */
export function parseSettings(text: string | null | undefined): Settings {
  try {
    if (!text) return { ...DEFAULT_SETTINGS };
    const parsed = SettingsSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Serializes settings for storage. */
export function printSettings(settings: Settings): string {
  return JSON.stringify(settings);
}

/** Rounds to 0.1 and clamps to 0.3..3. A non-finite value keeps `previous`. */
export function normalizeSensitivity(value: number, previous: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return previous;
  const rounded = Math.round(value * 10) / 10;
  return Math.min(3, Math.max(0.3, rounded));
}

/** Reads stored settings. Anything missing, corrupt or out of range gives the defaults. */
export function loadSettings(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): Settings {
  try {
    return parseSettings(storage?.getItem(KEY));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Stores settings; storage that is missing or full is ignored. `best` is clamped to 1e9. */
export function saveSettings(
  settings: Settings,
  storage: Pick<Storage, "setItem"> | undefined = safeStorage(),
): void {
  try {
    const best = Number.isFinite(settings.best) ? Math.min(1e9, Math.max(0, Math.floor(settings.best))) : 0;
    storage?.setItem(KEY, printSettings({ ...settings, best }));
  } catch {
    /* settings are a convenience; play continues without them */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
