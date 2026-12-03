import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Sound effects for the Haunted Survival game, made with the ElevenLabs sound-generation API.
 * Run with `ELEVENLABS_API_KEY=... pnpm sfx`. Each file is written to
 * `apps/haunted-survival/public/sfx/<name>.mp3`; files that already exist are skipped, so a
 * rerun only fetches what is missing. Use `--force` to make them all again.
 *
 * @typedef {{ name: string, text: string, seconds: number, loop?: boolean, influence?: number }} Effect
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "apps", "haunted-survival", "public", "sfx");
const ENDPOINT = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128";

/** @type {Effect[]} */
export const EFFECTS = [
  {
    name: "shot-pistol",
    text: "A single 9mm pistol gunshot in an open field at night, sharp crack with a short echo tail",
    seconds: 1.2,
    influence: 0.8,
  },
  {
    name: "shot-shotgun",
    text: "A loud pump-action shotgun blast, deep heavy boom with a long echo tail across an empty graveyard",
    seconds: 2,
    influence: 0.8,
  },
  {
    name: "shot-rifle",
    text: "An assault rifle firing a short three-round burst, sharp rapid cracks with a faint echo",
    seconds: 1.4,
    influence: 0.8,
  },
  {
    name: "arrow",
    text: "A bow string twang followed by an arrow whooshing quickly past the listener",
    seconds: 1.4,
    influence: 0.8,
  },
  {
    name: "reload",
    text: "A pistol magazine being ejected and a new magazine clicking in, then the slide racked",
    seconds: 1.8,
    influence: 0.8,
  },
  { name: "dry", text: "A short dry click of an empty gun trigger", seconds: 0.5, influence: 0.9 },
  { name: "hit", text: "A wet fleshy bullet impact on a body, short dull thud", seconds: 0.6, influence: 0.8 },
  {
    name: "kill",
    text: "A zombie dying with a low hoarse groan and a wet gurgle, then a body falling heavily to the ground",
    seconds: 2,
    influence: 0.7,
  },
  { name: "hurt", text: "A man grunting in pain after being struck, short and close", seconds: 0.8, influence: 0.8 },
  {
    name: "wave",
    text: "An ominous low horn rising slowly with a dark drone, horror game wave start",
    seconds: 3,
    influence: 0.6,
  },
  {
    name: "over",
    text: "A heavy dark horror game over sting, deep low rumble with a slow fading heartbeat",
    seconds: 4,
    influence: 0.6,
  },
  {
    name: "groan-1",
    text: "A single zombie groan, hoarse and low, from a rotting throat, a little distant",
    seconds: 2.2,
    influence: 0.7,
  },
  {
    name: "groan-2",
    text: "A zombie moaning and rasping, a long drawn out guttural wail, a little distant",
    seconds: 2.5,
    influence: 0.7,
  },
  {
    name: "groan-3",
    text: "A short angry zombie growl with a wet rattle, a little distant",
    seconds: 1.8,
    influence: 0.7,
  },
  {
    name: "ambience",
    text: "A seamless night graveyard ambience: soft wind through dead trees, faint crickets and a distant owl, eerie and quiet",
    seconds: 20,
    loop: true,
    influence: 0.5,
  },
];

/**
 * Makes one sound effect and returns its MP3 bytes.
 * @param {string} apiKey
 * @param {Effect} effect
 * @returns {Promise<Uint8Array>}
 */
async function generate(apiKey, effect) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      text: effect.text,
      duration_seconds: effect.seconds,
      prompt_influence: effect.influence ?? 0.7,
      ...(effect.loop ? { loop: true } : {}),
    }),
  });
  if (!response.ok) {
    // The body names the problem (bad key, plan limit). It never contains the key.
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`HTTP ${response.status} ${detail}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** @param {string[]} argv */
export async function main(argv) {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    console.error("ELEVENLABS_API_KEY is not set. Run: ELEVENLABS_API_KEY=your-key pnpm sfx");
    return 1;
  }
  const force = argv.includes("--force");
  mkdirSync(OUT, { recursive: true });
  let failed = 0;
  for (const effect of EFFECTS) {
    const file = join(OUT, `${effect.name}.mp3`);
    if (!force && existsSync(file)) {
      console.log(`skip   ${effect.name} (already there)`);
      continue;
    }
    try {
      writeFileSync(file, await generate(apiKey, effect));
      console.log(`made   ${effect.name}`);
    } catch (error) {
      failed += 1;
      console.error(`failed ${effect.name}: ${error instanceof Error ? error.message : String(error)}`);
      // A bad key or an exhausted plan fails every request, so stop at the first one.
      if (String(error).includes("HTTP 401") || String(error).includes("HTTP 402")) break;
    }
  }
  return failed === 0 ? 0 : 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(await main(process.argv.slice(2)));
