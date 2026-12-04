import { clone, isObject, own, type Json, type JsonObject } from "./json.ts";

/** Appendix G: the family whose entry a family without one of its own uses. */
export const FAMILY_FALLBACK: Readonly<Record<string, string>> = { pony: "sdxl", illustrious: "sdxl", noobai: "illustrious" };

export interface PictureFamily { key: string; models: string; prompts: string; fallback?: string }

/** Appendix G's table, in its order: the keys `picture_prompt.engines` SHOULD use. */
export const PICTURE_FAMILIES: readonly PictureFamily[] = [
  { key: "sd1", models: "Stable Diffusion 1.x and models trained from it", prompts: "comma-separated tags, weights as (tag:1.2), a negative prompt" },
  { key: "sd2", models: "Stable Diffusion 2.x and models trained from it", prompts: "as sd1" },
  { key: "sdxl", models: "Stable Diffusion XL and models trained from it", prompts: "as sd1" },
  { key: "pony", models: "Pony Diffusion and models trained from it", prompts: "as sdxl, with score tags and booru tags", fallback: "sdxl" },
  { key: "illustrious", models: "Illustrious XL and models trained from it", prompts: "as sdxl, with booru tags", fallback: "sdxl" },
  { key: "noobai", models: "NoobAI XL and models trained from it", prompts: "as illustrious", fallback: "illustrious" },
  { key: "sd3", models: "Stable Diffusion 3 and 3.5", prompts: "sentences or tags; a negative prompt" },
  { key: "flux1", models: "FLUX.1 and models trained from it", prompts: "sentences; weights and negative prompts have little or no effect" },
  { key: "qwen-image", models: "Qwen-Image", prompts: "sentences" },
  { key: "novelai-v3", models: "NovelAI Diffusion V3 (hosted)", prompts: "booru tags, weights as {tag} and [tag]" },
  { key: "novelai-v4", models: "NovelAI Diffusion V4 and V4.5 (hosted)", prompts: "booru tags or sentences, weights as 1.2::tag::" },
];

/** §7.5: the eight expression names. */
export const STANDARD_EMOTIONS = ["neutral", "happy", "sad", "angry", "surprised", "embarrassed", "scared", "loving"] as const;

/** Appendix B: other expression names, read as one of the eight. */
export const EMOTION_NAMES: ReadonlyMap<string, string> = new Map(Object.entries({
  neutral: "default idle normal calm realization curiosity confusion",
  happy: "joy smile amusement excitement optimism approval admiration gratitude pride relief",
  sad: "sadness cry grief disappointment remorse",
  angry: "anger mad annoyance disapproval disgust",
  surprised: "surprise shock",
  embarrassed: "embarrassment blush shy flustered nervousness",
  scared: "fear afraid",
  loving: "love affection caring desire",
}).flatMap(([name, aliases]) => aliases.split(" ").map((alias) => [alias, name] as const)));

/** The keys of an engine entry that are not one of its family's settings (§5.6). */
export const PICTURE_ENTRY_FIELDS: ReadonlySet<string> = new Set(["positive", "negative", "emotions", "model", "loras", "seed"]);
export const MAX_SEED = 2 ** 53 - 1;

export type PictureSource = "engine" | "top" | "appearance";
/** What to draw with. `seed`, `loras` and `settings` are filled only when `exact` (the entry names the file drawn with). */
export interface PictureChoice {
  positive: string | null;
  negative: string | null;
  emotionText: string | null;
  source: PictureSource | null;
  engine: string | null;
  exact: boolean;
  model: JsonObject | null;
  seed: number | null;
  loras: JsonObject[];
  settings: JsonObject;
}
export interface PictureOptions { family?: string; sha256?: string; emotion?: string }

/** A hash given to match a file: at least the 10 characters picture tools show, at most the whole hash. */
const HASH = /^[0-9a-f]{10,64}$/;
const obj = (v: unknown): JsonObject => (isObject(v) ? v : {});
const field = (o: JsonObject, key: string): Json | undefined => (Object.hasOwn(o, key) ? o[key] : undefined);
/** A field that is a string with something in it; anything else is absent. */
const text = (o: JsonObject, key: string): string | null => {
  const v = field(o, key);
  return typeof v === "string" && v !== "" ? v : null;
};

function byHash(engines: Map<string, JsonObject>, sha256: unknown): string | null {
  if (typeof sha256 !== "string") return null;
  const want = sha256.trim().toLowerCase();
  if (!HASH.test(want)) return null;
  for (const [key, entry] of engines) {
    const have = obj(field(entry, "model")).sha256;
    if (typeof have === "string" && have.length === 64 && have.toLowerCase().startsWith(want)) return key;
  }
  return null;
}

function byFamily(engines: Map<string, JsonObject>, family: unknown): string | null {
  const seen = new Set<string>();
  let f = typeof family === "string" ? family.trim().toLowerCase() : undefined;
  while (f && !seen.has(f)) {
    if (engines.has(f)) return f;
    seen.add(f);
    f = Object.hasOwn(FAMILY_FALLBACK, f) ? FAMILY_FALLBACK[f] : undefined;
  }
  return null;
}

function emotionText(levels: readonly JsonObject[], emotion: unknown): string | null {
  if (typeof emotion !== "string" || !emotion.trim()) return null;
  const name = emotion.trim().toLowerCase();
  for (const n of new Set([name, EMOTION_NAMES.get(name) ?? name])) {
    for (const level of levels) {
      const t = text(obj(field(level, "emotions")), n);
      if (t !== null) return t;
    }
  }
  return null;
}

const seedOf = (v: Json | undefined): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_SEED ? v + 0 : null;

/**
 * V4 §5.6's order (packages/CHOICES.md "Picture prompts"): the entry of `engines` whose `model.sha256` is the file
 * drawn with (the whole hash or its first 10+ characters), else the entry of `family` or of the family it falls back
 * to (Appendix G), else the top level. Fields the entry lacks come from the top level, and a `positive` found nowhere
 * from `appearance`. Mirrors the reference library's choosePicturePrompt; reads the card tolerantly and never changes it.
 */
export function choosePicturePrompt(card: unknown, options: PictureOptions = {}): PictureChoice {
  const data = isObject(card) ? obj(field(card, "data")) : {};
  const top = obj(field(data, "picture_prompt"));
  const engines = new Map<string, JsonObject>();
  const all = obj(field(top, "engines"));
  for (const k of Object.keys(all)) {
    const v = all[k];
    if (isObject(v)) engines.set(k, v);
  }
  let key = byHash(engines, options.sha256);
  const exact = key !== null;
  key ??= byFamily(engines, options.family);
  const entry = key !== null ? engines.get(key) ?? {} : {};
  let positive: string | null = null;
  let source: PictureSource | null = null;
  const steps: readonly (readonly [PictureSource, JsonObject, string])[] = [["engine", entry, "positive"], ["top", top, "positive"], ["appearance", data, "appearance"]];
  for (const [where, o, k] of steps) {
    positive = text(o, k);
    if (positive !== null) { source = where; break; }
  }
  const model = field(entry, "model");
  const loras = field(entry, "loras");
  const settings: JsonObject = {};
  if (exact) for (const k of Object.keys(entry)) if (!PICTURE_ENTRY_FIELDS.has(k)) own(settings, k, clone(entry[k]!));
  return {
    positive,
    negative: text(entry, "negative") ?? text(top, "negative"),
    emotionText: emotionText([entry, top], options.emotion),
    source,
    engine: key,
    exact,
    model: isObject(model) ? clone(model) : null,
    seed: exact ? seedOf(field(entry, "seed")) : null,
    loras: exact && Array.isArray(loras) ? loras.filter(isObject).map((x) => clone(x)) : [],
    settings,
  };
}
