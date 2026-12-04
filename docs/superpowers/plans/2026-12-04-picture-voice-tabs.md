# Picture and Voice tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit every part of `data.appearance`, `data.picture_prompt` and `data.voice` in two new editor tabs, preview which picture prompt an application would choose, and advise where a card departs from V4 §5.6.

**Architecture:** Core gains `pictures.ts` (a port of the reference `choosePicturePrompt`, cross-checked against the
vendored reference) and four info-level lint rules. The web app gains a small "writer" lens (`writer.ts`) so nested
editors build every commit from the fresh card by position, a few shared row components, and two tabs that replace
the voice, appearance and picture fields of the Meta tab.

**Tech Stack:** TypeScript 7 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), React, radix-ui,
vitest + testing-library, fast-check, Playwright; pnpm workspace (`packages/core`, `apps/web`).

**Spec:** `docs/superpowers/specs/2026-12-04-picture-voice-tabs-design.md`

## Global Constraints

- Every card edit is ONE undoable change built from the fresh card: buffered inputs call `edit` (never flush); clicks
  and selects call `act` (flush first, via `useRun().run`). Same rule as `useFreshEdit`'s doc comment.
- An edit replaces only the value it names. Sibling and unknown keys stay, in their order.
- A container an edit leaves empty is removed: `emotions`, `engines`, `model`, `loras`, `picture_prompt`, `voice`,
  `voice.engines`. An engine entry and a LoRA item are never removed by emptying their fields (they become `{}`);
  only their Remove button removes them.
- A value of the wrong type is shown as found and replaced only when the author edits it. Nothing is dropped
  silently.
- Strict write: a model or LoRA `sha256` is committed only as 64 hex characters (lowercased), a `url` only when it
  starts with `https://`, a seed only as a whole number from 0 to 2^53−1. Refusals are inline errors.
- Lint rule files export exactly one value, the rule (`packages/core/test/lint-rules.test.ts` checks it). A text rule
  skips a text longer than 200,000 characters (the repo's `MAX_CHARS` convention).
- Every field carries a `data-path` with its JSON Pointer.
- Read-only (`useLock().readOnly`) disables every control.
- Commit messages follow the repo's style (`feat(core): …`, `feat(web): …`, `test(web): …`, `docs: …`), with no
  Claude attribution.

**User decisions (already made):**
- Two new tabs, "Picture" and "Voice", placed after "Meta & rating".
- Engine settings are typed rows: number, true/false or text, with a per-row "text" toggle; object or list values as JSON text.
- Include the prompt-choice preview.
- Add the four advice rules: `picture-top-level-syntax`, `picture-engine-key`, `expression-name`, `lora-without-file`.
- `choosePicturePrompt` lives in `@ccedit/core` (approach A), tested against `choose.json` and the vendored reference.

**Small departures from the spec (same behaviour, simpler code):**
- The spec moves the variable name input into `NamedMap`. Here it becomes `CheckedInput` + `nameCheck`, which
  `NamedMap`, `SettingsRows`, `EngineFrame` and `VariablesTab` all use.
- "Another name…" in the Add-engine menu adds `custom` (or `custom_2`, …), which the author then renames under the
  lowercase check, as "Add variable" works. There is no separate name prompt.

---

## File map

| File | Responsibility |
|---|---|
| `packages/core/src/pictures.ts` | `choosePicturePrompt`, `FAMILY_FALLBACK`, `PICTURE_FAMILIES`, `STANDARD_EMOTIONS`, `EMOTION_NAMES`, `PICTURE_ENTRY_FIELDS`, `MAX_SEED` |
| `packages/core/src/validate/rules/picture-top-level-syntax.ts` | rule |
| `packages/core/src/validate/rules/picture-engine-key.ts` | rule |
| `packages/core/src/validate/rules/expression-name.ts` | rule |
| `packages/core/src/validate/rules/lora-without-file.ts` | rule |
| `apps/web/src/editor/pairs.ts` | ordered object helpers: `pairsOf`, `objectOf`, `renamed`, `freshKey`, `settingsOf`, `withSettings`, `shown` |
| `apps/web/src/editor/writer.ts` | `Writer` lens: `writerFor`, `.at(key)`, `atIndex`, `atItem` |
| `apps/web/src/editor/settings-value.ts` | `showSetting`, `readSetting` |
| `apps/web/src/editor/CheckedInput.tsx` | buffered input committed on blur/Enter/flush with a check; `nameCheck` |
| `apps/web/src/editor/NamedMap.tsx` | name → text rows (expressions) |
| `apps/web/src/editor/SettingsRows.tsx` | name → typed value rows |
| `apps/web/src/editor/EngineFrame.tsx` | one engine card: key rename, remove, JSON row for a non-object entry |
| `apps/web/src/editor/VoiceTab.tsx` | Voice tab |
| `apps/web/src/editor/PromptFields.tsx` | Draw, Avoid, Expressions (top level and per engine) |
| `apps/web/src/editor/ModelFileFields.tsx` | name, sha256, url of a model file or LoRA |
| `apps/web/src/editor/LoraList.tsx` | an engine's LoRAs |
| `apps/web/src/editor/PictureTab.tsx` | Picture tab |
| `apps/web/src/editor/PicturePreview.tsx` | the preview |
| `apps/web/src/editor/MetaTab.tsx` | loses voice, appearance, picture prompt |
| `apps/web/src/editor/VariablesTab.tsx` | uses `CheckedInput` + `nameCheck` for names |
| `apps/web/src/editor/EditorTabs.tsx`, `apps/web/src/state/selection.ts` | tabs and routing |
| `apps/web/e2e/picture-voice.spec.ts` | end-to-end |
| `README.md` | tabs and rule list |

---

### Task 1: Core `choosePicturePrompt` and picture constants

**Goal:** `@ccedit/core` exports `choosePicturePrompt` and the Appendix G / §7.5 / Appendix B tables, matching the reference on every `choose.json` case and on generated input.

**Files:**
- Create: `packages/core/src/pictures.ts`
- Create: `packages/core/test/pictures.test.ts`
- Modify: `packages/core/src/index.ts` (add an export line)
- Modify: `packages/core/test/helpers/reference.ts` (export the reference helper)

**Acceptance Criteria:**
- [ ] All 15 cases of `fixtures/spec/pictures/choose.json` pass.
- [ ] A fast-check property (500 runs) finds `choosePicturePrompt` equal to the vendored reference's.
- [ ] `PICTURE_FAMILIES` lists the 11 Appendix G keys in table order with their fallbacks.
- [ ] `choosePicturePrompt` is importable from `@ccedit/core`.

**Verify:** `pnpm vitest run packages/core/test/pictures.test.ts` → 19 tests pass

**Steps:**

- [ ] **Step 1: Export the reference helper for tests.** Append to `packages/core/test/helpers/reference.ts`:

```ts
// Picture prompts (specs 10ce81a): the reference's choice, for the differential test of src/pictures.ts.
export { choosePicturePrompt as refChoosePicturePrompt } from "../../../../vendor/character-card-specs/core/dist/pictures.js";
```

- [ ] **Step 2: Write the failing tests** in `packages/core/test/pictures.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { choosePicturePrompt, FAMILY_FALLBACK, PICTURE_FAMILIES, STANDARD_EMOTIONS, type PictureChoice } from "../src/pictures.ts";
import { refChoosePicturePrompt } from "./helpers/reference.ts";

interface Case { name: string; card: unknown; options: { family?: string; sha256?: string; emotion?: string }; expect: Record<string, unknown> }
const cases = JSON.parse(readFileSync(new URL("../../../fixtures/spec/pictures/choose.json", import.meta.url), "utf8")) as Case[];

/** The fixture's snake_case form of a choice. */
const asFixture = (c: PictureChoice) => ({
  positive: c.positive, negative: c.negative, emotion_text: c.emotionText, source: c.source, engine: c.engine,
  exact: c.exact, model: c.model, seed: c.seed, loras: c.loras, settings: c.settings,
});

describe("fixtures/spec/pictures/choose.json", () => {
  test("has 15 cases", () => expect(cases).toHaveLength(15));
  for (const c of cases) test(c.name, () => expect(asFixture(choosePicturePrompt(c.card, c.options))).toEqual(c.expect));
});

test("Appendix G and §7.5 tables", () => {
  expect(PICTURE_FAMILIES.map((f) => f.key)).toEqual(["sd1", "sd2", "sdxl", "pony", "illustrious", "noobai", "sd3", "flux1", "qwen-image", "novelai-v3", "novelai-v4"]);
  expect(Object.fromEntries(PICTURE_FAMILIES.filter((f) => f.fallback).map((f) => [f.key, f.fallback]))).toEqual(FAMILY_FALLBACK);
  expect(STANDARD_EMOTIONS).toEqual(["neutral", "happy", "sad", "angry", "surprised", "embarrassed", "scared", "loving"]);
});

test("the choice never changes the card", () => {
  const card = cases[0]!.card;
  const before = JSON.stringify(card);
  const c = choosePicturePrompt(card, cases[0]!.options);
  (c.model as Record<string, unknown>).name = "changed";
  expect(JSON.stringify(card)).toBe(before);
});

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const word = fc.constantFrom("", "tall", "(tall:1.2)", "A tall woman.");
const valueish = fc.oneof(word, fc.integer({ min: -2, max: 9 }), fc.constant(null), fc.constant([]));
const hashes = fc.constantFrom(SHA, SHA.slice(0, 10).toUpperCase(), SHA.slice(0, 9), "b".repeat(64), " " + SHA + " ", "zz");
const families = fc.constantFrom("sdxl", "pony", "noobai", "illustrious", "flux1", "FLUX1", " pony ", "other");
const emotionNames = fc.constantFrom("happy", "joy", "Smile", "blush", "unknown", "", " Happy ");
const emotions = fc.dictionary(emotionNames, valueish, { maxKeys: 3 });
const model = fc.oneof(fc.record({ sha256: hashes, name: word }, { requiredKeys: [] }), word);
const lora = fc.oneof(fc.record({ name: word, weight: fc.double({ noNaN: true }) }, { requiredKeys: [] }), word);
const entry = fc.oneof(
  fc.record({
    positive: valueish, negative: valueish, emotions, model, loras: fc.oneof(fc.array(lora, { maxLength: 2 }), word),
    seed: fc.oneof(fc.integer({ min: -1, max: 10 }), fc.double({ noNaN: true }), fc.constant(2 ** 53)), steps: fc.integer(), cfg: fc.double({ noNaN: true }),
  }, { requiredKeys: [] }),
  word,
);
const pictureCard = fc.record({
  spec: fc.constant("chara_card_v4"),
  data: fc.record({
    appearance: valueish,
    picture_prompt: fc.oneof(fc.record({ positive: valueish, negative: valueish, emotions, engines: fc.dictionary(families, entry, { maxKeys: 3 }) }, { requiredKeys: [] }), word),
  }, { requiredKeys: [] }),
});
const options = fc.record({ family: families, sha256: hashes, emotion: emotionNames }, { requiredKeys: [] });

test("agrees with the reference on generated cards", () => {
  fc.assert(fc.property(pictureCard, options, (card, opts) => {
    expect(choosePicturePrompt(card, opts)).toEqual(refChoosePicturePrompt(card, opts));
  }), { numRuns: 500 });
});
```

- [ ] **Step 3: Run, expect failure.** `pnpm vitest run packages/core/test/pictures.test.ts` → FAIL, `Cannot find module '../src/pictures.ts'`.

- [ ] **Step 4: Implement `packages/core/src/pictures.ts`:**

```ts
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
```

Add to `packages/core/src/index.ts` after the `macro-tidy` line:

```ts
export * from "./pictures.ts";
```

- [ ] **Step 5: Run, expect pass.** `pnpm vitest run packages/core/test/pictures.test.ts` → 19 passed. Then `pnpm build && pnpm typecheck` → clean. If the property test finds a difference, the port is wrong: compare with `vendor/character-card-specs/core/dist/pictures.js`. Never change the test to fit.

- [ ] **Step 6: Commit.**

```bash
git add packages/core/src/pictures.ts packages/core/src/index.ts packages/core/test/pictures.test.ts packages/core/test/helpers/reference.ts
git commit -m "feat(core): choosePicturePrompt and the Appendix G families, as the reference chooses"
```

```json:metadata
{"files": ["packages/core/src/pictures.ts", "packages/core/src/index.ts", "packages/core/test/pictures.test.ts", "packages/core/test/helpers/reference.ts"], "verifyCommand": "pnpm vitest run packages/core/test/pictures.test.ts", "acceptanceCriteria": ["15 choose.json cases pass", "property test agrees with reference over 500 runs", "PICTURE_FAMILIES has 11 keys in Appendix G order", "exported from @ccedit/core"], "modelTier": "standard"}
```

---

### Task 2: Four picture lint rules

**Goal:** `validate` reports info-level advice for family syntax in the top-level prompt, odd engine keys, non-standard expression names and LoRAs without a file.

**Files:**
- Create: `packages/core/src/validate/rules/picture-top-level-syntax.ts`
- Create: `packages/core/src/validate/rules/picture-engine-key.ts`
- Create: `packages/core/src/validate/rules/expression-name.ts`
- Create: `packages/core/src/validate/rules/lora-without-file.ts`
- Modify: `packages/core/src/validate/lint.ts` (import and add to `RULES` after `remoteImageLink`)
- Create: `packages/core/test/lint-pictures.test.ts`

**Acceptance Criteria:**
- [ ] Each rule reports `severity: "info"` with the paths and messages below, and stays quiet on the listed quiet cases.
- [ ] `fixtures/spec/valid/v4/full.json` gets no diagnostic from the four rules.
- [ ] `picture-top-level-syntax` skips a text over 200,000 characters and scans a 200,000-character text in under 500 ms.
- [ ] `lint-rules.test.ts` (one file per rule, registered) passes.

**Verify:** `pnpm vitest run packages/core/test/lint-pictures.test.ts packages/core/test/lint-rules.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests** in `packages/core/test/lint-pictures.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { RULES } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";
import { card, found, scanned } from "./helpers/lint.ts";

const severity = (id: string) => RULES.find((r) => r.id === id)!.maxSeverity;
const pp = (picture_prompt: unknown) => card({ picture_prompt: picture_prompt as JsonObject });
const IDS = ["picture-top-level-syntax", "picture-engine-key", "expression-name", "lora-without-file"];

describe("picture-top-level-syntax (info)", () => {
  const ID = "picture-top-level-syntax";
  test("weights, quality and score tags and LoRA tags at the top level", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ positive: "(tall:1.2), woman", negative: "worst quality, blurry", emotions: { happy: "<lora:smile:0.8> grin", sad: "tears" } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/picture_prompt/positive", specRef: "§5.6",
        message: "This prompt is for any picture model, but it holds a weight such as (tag:1.2), which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/negative", specRef: "§5.6",
        message: "This prompt is for any picture model, but it holds a quality tag, which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/emotions/happy", specRef: "§5.6",
        message: "This prompt is for any picture model, but it holds a LoRA tag, which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here." },
    ]);
  });
  test("each kind is found", () => {
    for (const [t, what] of [["score_9, girl", "a score tag"], ["{tall}", "a weight in { } or [ ]"], ["[tall]", "a weight in { } or [ ]"], ["1.2::tall::", "a weight such as 1.2::tag::"], ["masterpiece, girl", "a quality tag"], ["best quality", "a quality tag"]] as const) {
      expect(found(pp({ positive: t }), ID)[0]?.message, t).toContain(`holds ${what},`);
    }
  });
  test("quiet: plain words, engine prompts, {{char}} macros, not text, too long", () => {
    for (const p of [
      { positive: "tall woman, blonde ponytail, blue eyes (and a scar)" },
      { engines: { sdxl: { positive: "(tall:1.2), masterpiece" } } },
      { positive: "{{char}} smiling" },
      { positive: 5 },
      { positive: `(x:1.2) ${"a".repeat(200_001)}` },
    ]) expect(found(pp(p), ID), JSON.stringify(p).slice(0, 80)).toEqual([]);
  });
  test("a 200,000-character text is scanned in under 500 ms", () => {
    const text = scanned(`${"1".repeat(99_000)}:${"(".repeat(50_000)}${"{".repeat(50_000)}`);
    const start = performance.now();
    RULES.find((r) => r.id === ID)!.check(pp({ positive: text }), "card", {});
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("picture-engine-key (info)", () => {
  const ID = "picture-engine-key";
  test("uppercase keys and file names", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ engines: { SDXL: {}, MyModel: {}, "realvis.safetensors": {}, flux1: {} } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/SDXL", specRef: "§5.6, App. G",
        message: "Engine keys are lowercase: \"SDXL\" should be \"sdxl\", the Appendix G name." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/MyModel", specRef: "§5.6, App. G",
        message: "Engine keys are lowercase: \"MyModel\" should be \"mymodel\"." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/realvis.safetensors", specRef: "§5.6, App. G",
        message: "\"realvis.safetensors\" names a file. A key names a family of models, such as sdxl (Appendix G); the file goes in the entry's model." },
    ]);
  });
  test("quiet: Appendix G keys and lowercase keys of one's own", () => {
    expect(found(pp({ engines: { sdxl: {}, "novelai-v4": {}, "my-hosted-model": {} } }), ID)).toEqual([]);
    expect(found(pp({ engines: "x" }), ID)).toEqual([]);
  });
});

describe("expression-name (info)", () => {
  const ID = "expression-name";
  test("names outside the eight, at the top level and in an engine", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ emotions: { happy: "grin", joy: "beaming" }, engines: { sdxl: { emotions: { smug: "(smirk:1.2)" } } } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/picture_prompt/emotions/joy", specRef: "§5.6, §7.5",
        message: "\"joy\" isn't one of the eight expression names; applications read it as \"happy\" (Appendix B). Use \"happy\" unless you mean something else." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/sdxl/emotions/smug", specRef: "§5.6, §7.5",
        message: "\"smug\" isn't one of the eight expression names; an application that shows only those eight draws \"neutral\" for it." },
    ]);
  });
  test("quiet: the eight", () => {
    expect(found(pp({ emotions: Object.fromEntries(["neutral", "happy", "sad", "angry", "surprised", "embarrassed", "scared", "loving"].map((n) => [n, "x"])) }), ID)).toEqual([]);
  });
});

describe("lora-without-file (info)", () => {
  const ID = "lora-without-file";
  test("a weight with nothing naming the file", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ engines: { sdxl: { loras: [{ weight: 0.8 }, { name: "Ponytail", weight: 0.6 }, "x"] } } });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "info", path: "/data/picture_prompt/engines/sdxl/loras/0", specRef: "§5.6",
      message: "This LoRA has a weight but no name, sha256 or url, so nothing says which file it is." }]);
  });
  test("quiet: no weight, or a sha256 or url", () => {
    expect(found(pp({ engines: { sdxl: { loras: [{}, { sha256: "a".repeat(64), weight: 1 }, { url: "https://x.test/l", weight: 1 }] } } }), ID)).toEqual([]);
  });
});

test("the spec's full V4 card gets no picture advice", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../fixtures/spec/valid/v4/full.json", import.meta.url), "utf8")) as JsonObject;
  for (const id of IDS) expect(found(doc, id), id).toEqual([]);
});
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run packages/core/test/lint-pictures.test.ts` → FAIL (`RULES.find(...)` is undefined).

- [ ] **Step 3: Write `packages/core/src/validate/rules/picture-top-level-syntax.ts`:**

```ts
import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "picture-top-level-syntax";
const MAX_CHARS = 200_000;
/** What makes a prompt one family's (§5.6, Appendix G), in the order they are named. Each pattern is linear: no
 * nested quantifier, and the digit runs start at a word boundary. */
const FAMILY_SYNTAX: readonly (readonly [RegExp, string])[] = [
  [/<lora:[^>\n]*>/i, "a LoRA tag"],
  [/\([^()\n]*:\s*-?\d+(?:\.\d+)?\s*\)/, "a weight such as (tag:1.2)"],
  [/\b\d+(?:\.\d+)?::[^:\n]+::/, "a weight such as 1.2::tag::"],
  [/(?<!\{)\{[^{}\n]+\}(?!\})|\[[^[\]\n]+\]/, "a weight in { } or [ ]"],
  [/\bscore_\d(?:_up)?\b/i, "a score tag"],
  [/\b(?:masterpiece|best quality|high quality|worst quality|low quality|highres|absurdres|ultra[- ]detailed)\b/i, "a quality tag"],
];

/** V4 §5.6: the top-level prompts are for any model, so they SHOULD hold plain words, with no weights, quality tags
 * or trigger words. Advice only; one diagnostic per text, naming the first thing found. */
export const pictureTopLevelSyntax: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const texts: (readonly [string[], unknown])[] = [
      [["positive"], pp.positive], [["negative"], pp.negative],
      ...Object.entries(dictOf(pp.emotions)).map(([k, v]) => [["emotions", k], v] as const),
    ];
    const out: Diagnostic[] = [];
    for (const [segs, v] of texts) {
      if (typeof v !== "string" || v.length > MAX_CHARS) continue;
      const hit = FAMILY_SYNTAX.find(([re]) => re.test(v));
      if (hit) out.push({ rule: ID, severity: "info", path: pointer("data", "picture_prompt", ...segs), specRef: "§5.6",
        message: `This prompt is for any picture model, but it holds ${hit[1]}, which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here.` });
    }
    return out;
  },
};
```

- [ ] **Step 4: Write `packages/core/src/validate/rules/picture-engine-key.ts`:**

```ts
import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { PICTURE_FAMILIES } from "../../pictures.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "picture-engine-key";
const FILE = /\.(?:safetensors|ckpt|pt|pth|gguf|bin)$/i;
const KNOWN = new Set(PICTURE_FAMILIES.map((f) => f.key));

/** V4 §5.6 and Appendix G: an engine key names a family, in lowercase; the file goes in the entry's `model`. */
export const pictureEngineKey: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const out: Diagnostic[] = [];
    for (const key of Object.keys(dictOf(pp.engines))) {
      const path = pointer("data", "picture_prompt", "engines", key);
      const lower = key.toLowerCase();
      if (FILE.test(key)) {
        out.push({ rule: ID, severity: "info", path, specRef: "§5.6, App. G",
          message: `"${key}" names a file. A key names a family of models, such as sdxl (Appendix G); the file goes in the entry's model.` });
      } else if (key !== lower) {
        out.push({ rule: ID, severity: "info", path, specRef: "§5.6, App. G",
          message: KNOWN.has(lower) ? `Engine keys are lowercase: "${key}" should be "${lower}", the Appendix G name.` : `Engine keys are lowercase: "${key}" should be "${lower}".` });
      }
    }
    return out;
  },
};
```

- [ ] **Step 5: Write `packages/core/src/validate/rules/expression-name.ts`:**

```ts
import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { EMOTION_NAMES, STANDARD_EMOTIONS } from "../../pictures.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "expression-name";
const EIGHT = new Set<string>(STANDARD_EMOTIONS);

/** V4 §5.6 and §7.5: an expression name in `picture_prompt` SHOULD be one of the eight where one fits. */
export const expressionName: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const maps: (readonly [string[], unknown])[] = [
      [["picture_prompt", "emotions"], pp.emotions],
      ...Object.entries(dictOf(pp.engines)).filter(([, e]) => isObject(e)).map(([k, e]) => [["picture_prompt", "engines", k, "emotions"], dictOf(e).emotions] as const),
    ];
    const out: Diagnostic[] = [];
    for (const [segs, map] of maps) {
      for (const name of Object.keys(dictOf(map))) {
        if (EIGHT.has(name)) continue;
        const reading = EMOTION_NAMES.get(name.trim().toLowerCase()) ?? (EIGHT.has(name.trim().toLowerCase()) ? name.trim().toLowerCase() : undefined);
        out.push({ rule: ID, severity: "info", path: pointer("data", ...segs, name), specRef: "§5.6, §7.5",
          message: reading
            ? `"${name}" isn't one of the eight expression names; applications read it as "${reading}" (Appendix B). Use "${reading}" unless you mean something else.`
            : `"${name}" isn't one of the eight expression names; an application that shows only those eight draws "neutral" for it.` });
      }
    }
    return out;
  },
};
```

- [ ] **Step 6: Write `packages/core/src/validate/rules/lora-without-file.ts`:**

```ts
import { dictOf, isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "lora-without-file";

/** V4 §5.6: a LoRA is named as a model file is; a weight with no name, sha256 or url names no file. */
export const loraWithoutFile: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const out: Diagnostic[] = [];
    for (const [key, entry] of Object.entries(dictOf(pp.engines))) {
      if (!isObject(entry)) continue;
      listed(entry.loras).forEach((lora, i) => {
        if (!isObject(lora) || !Object.hasOwn(lora, "weight")) return;
        if (["name", "sha256", "url"].some((k) => Object.hasOwn(lora, k))) return;
        out.push({ rule: ID, severity: "info", path: pointer("data", "picture_prompt", "engines", key, "loras", i), specRef: "§5.6",
          message: "This LoRA has a weight but no name, sha256 or url, so nothing says which file it is." });
      });
    }
    return out;
  },
};
```

- [ ] **Step 7: Register.** In `packages/core/src/validate/lint.ts`, add the four imports beside the others:

```ts
import { expressionName } from "./rules/expression-name.ts";
import { loraWithoutFile } from "./rules/lora-without-file.ts";
import { pictureEngineKey } from "./rules/picture-engine-key.ts";
import { pictureTopLevelSyntax } from "./rules/picture-top-level-syntax.ts";
```

and in `RULES`, after `remoteImageLink,`:

```ts
  pictureTopLevelSyntax,
  pictureEngineKey,
  expressionName,
  loraWithoutFile,
```

- [ ] **Step 8: Run, expect pass.** `pnpm vitest run packages/core/test/lint-pictures.test.ts packages/core/test/lint-rules.test.ts` → all pass. Then `pnpm test` → all pass. Some other test may count rules or snapshot `validate` output: if one fails, read it first. If it lists every rule id, add the four ids. If it shows a new picture diagnostic on a fixture, check that the advice is right for that fixture. Never weaken a rule to make a test pass.

- [ ] **Step 9: Commit.**

```bash
git add packages/core/src/validate packages/core/test/lint-pictures.test.ts
git commit -m "feat(core): advice for picture prompts: top-level syntax, engine keys, expression names, LoRAs without a file"
```

```json:metadata
{"files": ["packages/core/src/validate/rules/picture-top-level-syntax.ts", "packages/core/src/validate/rules/picture-engine-key.ts", "packages/core/src/validate/rules/expression-name.ts", "packages/core/src/validate/rules/lora-without-file.ts", "packages/core/src/validate/lint.ts", "packages/core/test/lint-pictures.test.ts"], "verifyCommand": "pnpm vitest run packages/core/test/lint-pictures.test.ts packages/core/test/lint-rules.test.ts", "acceptanceCriteria": ["each rule info with listed paths/messages", "quiet cases quiet", "full.json no picture advice", "200k scan under 500 ms, longer skipped", "lint-rules.test passes"], "modelTier": "standard"}
```

---

### Task 3: Web building blocks: pairs, writer, setting values, CheckedInput, NamedMap, SettingsRows

**Goal:** Tested shared pieces the two tabs are built from, with `VariablesTab` moved onto `CheckedInput`.

**Files:**
- Create: `apps/web/src/editor/pairs.ts`, `apps/web/src/editor/writer.ts`, `apps/web/src/editor/settings-value.ts`
- Create: `apps/web/src/editor/CheckedInput.tsx`, `apps/web/src/editor/NamedMap.tsx`, `apps/web/src/editor/SettingsRows.tsx`
- Modify: `apps/web/src/editor/VariablesTab.tsx` (replace `NameInput` with `CheckedInput` + `nameCheck`)
- Create: `apps/web/test/picture-voice-parts.test.ts`

**Acceptance Criteria:**
- [ ] `objectOf([])` is `undefined`; `withSettings` keeps reserved keys in place and settings in order; `freshKey` gives `base`, `base_2`, …
- [ ] `setKey` and `atIndex`/`atItem` (through `Writer`) update one key in place, prune an emptied object, and keep an emptied entry or item as `{}`.
- [ ] `readSetting`: `"6"`→6, `"1.5"`→1.5, `"true"`→true, `"0x10"`→`"0x10"`, `"5"` in text mode→`"5"`, bad JSON in JSON mode → problem `Not valid JSON.`; `showSetting("5").mode` is `"text"`.
- [ ] The existing Variables tests pass unchanged (same labels and messages).

**Verify:** `pnpm vitest run apps/web/test/picture-voice-parts.test.ts apps/web/test/meta-variables.test.tsx` → all pass

**Steps:**

- [ ] **Step 1: Write the failing pure tests** in `apps/web/test/picture-voice-parts.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import type { Json } from "@ccedit/core";
import { freshKey, objectOf, pairsOf, renamed, settingsOf, withSettings } from "../src/editor/pairs.ts";
import { readSetting, showSetting } from "../src/editor/settings-value.ts";
import { atIndex, atItem, setKey, writerFromEdit, type Build } from "../src/editor/writer.ts";

describe("pairs", () => {
  test("objectOf, renamed, freshKey", () => {
    expect(objectOf([])).toBeUndefined();
    expect(objectOf(renamed(pairsOf({ a: 1, b: 2 }), 0, "c"))).toEqual({ c: 1, b: 2 });
    expect(Object.keys(objectOf(renamed(pairsOf({ a: 1, b: 2 }), 0, "c"))!)).toEqual(["c", "b"]);
    expect(freshKey("setting", [])).toBe("setting");
    expect(freshKey("setting", ["setting", "setting_2"])).toBe("setting_3");
    expect(Object.keys(objectOf([["__proto__", 1]])!)).toEqual(["__proto__"]);
  });
  test("withSettings keeps reserved keys in place", () => {
    const entry = { steps: 6, positive: "p", cfg: 1.5, seed: 3 };
    const reserved = new Set(["positive", "seed"]);
    expect(settingsOf(entry, reserved)).toEqual([["steps", 6], ["cfg", 1.5]]);
    expect(Object.entries(withSettings(entry, reserved, [["sampler", "euler"], ["cfg", 2]]))).toEqual([["sampler", "euler"], ["positive", "p"], ["cfg", 2], ["seed", 3]]);
    expect(Object.entries(withSettings(entry, reserved, [["cfg", 2]]))).toEqual([["cfg", 2], ["positive", "p"], ["seed", 3]]);
    expect(Object.entries(withSettings(entry, reserved, [["a", 1], ["b", 2], ["c", 3]]))).toEqual([["a", 1], ["positive", "p"], ["b", 2], ["seed", 3], ["c", 3]]);
  });
});

describe("setting values", () => {
  test("auto mode reads numbers and booleans; anything else is text", () => {
    expect(readSetting("6", "auto")).toEqual({ ok: true, value: 6 });
    expect(readSetting(" 1.5 ", "auto")).toEqual({ ok: true, value: 1.5 });
    expect(readSetting("-2e3", "auto")).toEqual({ ok: true, value: -2000 });
    expect(readSetting("true", "auto")).toEqual({ ok: true, value: true });
    expect(readSetting("0x10", "auto")).toEqual({ ok: true, value: "0x10" });
    expect(readSetting("", "auto")).toEqual({ ok: true, value: "" });
    expect(readSetting("5", "text")).toEqual({ ok: true, value: "5" });
    expect(readSetting("[1,2]", "json")).toEqual({ ok: true, value: [1, 2] });
    expect(readSetting("{", "json")).toEqual({ ok: false, problem: "Not valid JSON." });
  });
  test("showSetting", () => {
    expect(showSetting(6)).toEqual({ text: "6", mode: "auto" });
    expect(showSetting("euler")).toEqual({ text: "euler", mode: "auto" });
    expect(showSetting("5")).toEqual({ text: "5", mode: "text" });
    expect(showSetting("false")).toEqual({ text: "false", mode: "text" });
    expect(showSetting({ a: 1 })).toEqual({ text: "{\"a\":1}", mode: "json" });
    expect(showSetting(null)).toEqual({ text: "null", mode: "json" });
  });
});

describe("writer", () => {
  /** A writer over one in-memory value, for testing the lens alone. */
  function memory(start: Json | undefined) {
    const box = { value: start };
    const root = writerFromEdit("/data/x", async (build: Build) => { box.value = build(box.value); }, async (a) => { await a(); return true; });
    return { box, root };
  }
  test("setKey updates in place and prunes an emptied object", () => {
    expect(Object.keys(setKey({ a: 1, b: 2 }, "a", () => 3)!)).toEqual(["a", "b"]);
    expect(setKey({ a: 1 }, "a", () => undefined)).toBeUndefined();
    expect(setKey("not an object", "a", () => 1)).toEqual({ a: 1 });
  });
  test("at() composes and prunes up the chain", async () => {
    const { box, root } = memory({ engines: { sdxl: { model: { name: "M" } } }, positive: "p" });
    await root.at("engines").at("sdxl").at("model").at("name").edit(() => undefined, "x");
    expect(box.value).toEqual({ positive: "p" });
    expect(root.at("engines").at("a/b").path).toBe("/data/x/engines/a~1b");
  });
  test("atIndex finds the entry by position and keeps it as {} when emptied", async () => {
    const { box, root } = memory({ engines: { a: { positive: "p" }, b: {} } });
    const engines = root.at("engines");
    const first = atIndex(engines, 0, "a");
    await engines.edit((fresh) => objectOf(renamed(pairsOf(fresh), 0, "z")), "rename");
    await first.at("positive").edit(() => undefined, "clear");
    expect(box.value).toEqual({ engines: { z: {}, b: {} } });
  });
  test("atItem edits one list item and keeps it as {}", async () => {
    const { box, root } = memory({ loras: [{ name: "a" }, "x"] });
    await atItem(root.at("loras"), 0).at("name").edit(() => undefined, "clear");
    expect(box.value).toEqual({ loras: [{}, "x"] });
    await atItem(root.at("loras"), 5).at("name").edit(() => "n", "nothing there");
    expect(box.value).toEqual({ loras: [{}, "x"] });
  });
});
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run apps/web/test/picture-voice-parts.test.ts` → FAIL (modules missing).

- [ ] **Step 3: Write `apps/web/src/editor/pairs.ts`:**

```ts
import { dictOf, own, type Json, type JsonObject } from "@ccedit/core";

export type Pairs = [string, Json][];

/** An object's entries in order (JavaScript, like JSON.parse, puts integer-like keys first); [] for a non-object. */
export const pairsOf = (v: Json | undefined): Pairs => Object.entries(dictOf(v));

/** The object of `pairs` in their order, or undefined when there are none (an emptied container is removed). */
export function objectOf(pairs: readonly (readonly [string, Json])[]): JsonObject | undefined {
  if (pairs.length === 0) return undefined;
  const o: JsonObject = {};
  for (const [k, v] of pairs) own(o, k, v);
  return o;
}

/** `pairs` with the key at `index` renamed to `to`, in place. */
export const renamed = (pairs: Pairs, index: number, to: string): Pairs => pairs.map(([k, v], i) => [i === index ? to : k, v]);

/** A free key: `base`, `base_2`, `base_3`, … */
export function freshKey(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}_${n}`)) return `${base}_${n}`;
}

/** The settings of an engine entry: its keys that are not `reserved`, in order. */
export const settingsOf = (entry: JsonObject, reserved: ReadonlySet<string>): Pairs => Object.entries(entry).filter(([k]) => !reserved.has(k));

/** `entry` with its settings replaced by `next`: reserved keys keep their places, and the settings fill the places
 * settings had, in order, with any extra ones after. */
export function withSettings(entry: JsonObject, reserved: ReadonlySet<string>, next: Pairs): JsonObject {
  const out: JsonObject = {};
  const queue = [...next];
  for (const [k, v] of Object.entries(entry)) {
    if (reserved.has(k)) own(out, k, v);
    else {
      const n = queue.shift();
      if (n) own(out, n[0], n[1]);
    }
  }
  for (const [k, v] of queue) own(out, k, v);
  return out;
}

/** A value as text in a field: a string as itself, nothing as "", anything else as JSON. */
export const shown = (v: Json | undefined): string => (typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v));
```

- [ ] **Step 4: Write `apps/web/src/editor/writer.ts`:**

```ts
import { dictOf, getAt, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { setIn } from "./ops.ts";
import { objectOf, pairsOf } from "./pairs.ts";

/** What to make of the fresh value at a place (undefined: remove it). */
export type Build = (fresh: Json | undefined) => Json | undefined;
type Run = (action: () => Promise<unknown>) => Promise<boolean>;
type Commit = (build: (card: JsonObject) => PatchOp[], label: string) => Promise<void>;

/**
 * One place in the card, written from the fresh card. `edit` is a buffered field's commit (it never flushes); `act`
 * is a click's or a select's (it commits pending typing first). `at(key)` is the place of `key` inside this one: an
 * edit there rewrites this object in place, and an object it leaves empty is removed, up the chain.
 */
export interface Writer {
  readonly path: string;
  readonly run: Run;
  edit(build: Build, label: string): Promise<unknown>;
  act(build: Build, label: string): Promise<unknown>;
  at(key: string): Writer;
}

/** `fresh` (an object, or anything else read as {}) with `key` set to what `build` makes of its value, in place.
 * Undefined removes the key; an object left empty is undefined. */
export function setKey(fresh: Json | undefined, key: string, build: Build): JsonObject | undefined {
  const o = dictOf(fresh);
  const has = Object.hasOwn(o, key);
  const next = build(has ? o[key] : undefined);
  const pairs: [string, Json][] = [];
  for (const [k, v] of Object.entries(o)) {
    if (k !== key) pairs.push([k, v]);
    else if (next !== undefined) pairs.push([k, next]);
  }
  if (!has && next !== undefined) pairs.push([key, next]);
  return objectOf(pairs);
}

/** A writer at `path` whose edits go through `edit`. Exported for tests; tabs use writerFor. */
export function writerFromEdit(path: string, edit: (build: Build, label: string) => Promise<unknown>, run: Run): Writer {
  return {
    path, run, edit,
    act: (build, label) => run(() => edit(build, label)),
    at: (key) => writerFromEdit(path + pointer(key), (build, label) => edit((fresh) => setKey(fresh, key, build), label), run),
  };
}

/** The writer of `segs` (from the card root, e.g. ["data", "picture_prompt"]). */
export function writerFor(commit: Commit, run: Run, segs: readonly string[]): Writer {
  const at = pointer(...segs);
  return writerFromEdit(at, (build, label) => commit((card) => setIn(card, segs, build(getAt(card, at))), label), run);
}

/** The `index`th entry (shown as `name`) of the object `parent` writes, found by position in the fresh card, so a
 * rename in the same flush can't send an edit to the old key. Its edits never remove it: emptied, it is {}. */
export function atIndex(parent: Writer, index: number, name: string): Writer {
  return writerFromEdit(parent.path + pointer(name), (build, label) => parent.edit((fresh) => {
    const pairs = pairsOf(fresh);
    if (index >= pairs.length) return fresh;
    return objectOf(pairs.map(([k, v], j) => [k, j === index ? build(v) ?? {} : v]));
  }, label), parent.run);
}

/** The `index`th item of the list `parent` writes. Its edits never remove it: emptied, it is {}. */
export function atItem(parent: Writer, index: number): Writer {
  return writerFromEdit(parent.path + pointer(index), (build, label) => parent.edit((fresh) => {
    if (!Array.isArray(fresh) || index >= fresh.length) return fresh;
    return fresh.map((v, j) => (j === index ? build(v) ?? {} : v));
  }, label), parent.run);
}
```

- [ ] **Step 5: Write `apps/web/src/editor/settings-value.ts`:**

```ts
import type { Json } from "@ccedit/core";

/** How a setting's text is read: auto (a number, then true/false, else text), text, or JSON. */
export type SettingMode = "auto" | "text" | "json";
export type ReadSetting = { ok: true; value: Json } | { ok: false; problem: string };

const NUMBER = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** Auto mode: a number, then true/false, else the text itself. */
export function readAuto(text: string): Json {
  const t = text.trim();
  if (NUMBER.test(t) && Number.isFinite(Number(t))) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  return text;
}

/** The value a setting row's text stands for. */
export function readSetting(text: string, mode: SettingMode): ReadSetting {
  if (mode === "json") {
    try { return { ok: true, value: JSON.parse(text) as Json }; } catch { return { ok: false, problem: "Not valid JSON." }; }
  }
  return { ok: true, value: mode === "text" ? text : readAuto(text) };
}

/** How a stored setting shows: its text, and the mode that reads that text back as the same value. */
export function showSetting(v: Json): { text: string; mode: SettingMode } {
  if (typeof v === "number" || typeof v === "boolean") return { text: String(v), mode: "auto" };
  if (typeof v === "string") return { text: v, mode: typeof readAuto(v) !== "string" ? "text" : "auto" };
  return { text: JSON.stringify(v), mode: "json" };
}
```

- [ ] **Step 6: Run the pure tests.** `pnpm vitest run apps/web/test/picture-voice-parts.test.ts` → pass.

- [ ] **Step 7: Write `apps/web/src/editor/CheckedInput.tsx`.** This is `VariablesTab`'s `NameInput` made general:

```tsx
import { useCallback, useEffect, useRef, useState } from "react";
import { useFlushRegistry } from "../state/WorkspaceContext.tsx";

/** A one-line text committed on blur, Enter or flush, only when `check` finds no problem (shown inline, nothing
 * committed). Registers flush and discard like every buffered field. `trim` trims before checking and committing.
 * The input's accessible name is `ariaLabel`, else `label` (never the label's text, which includes the problem). */
export function CheckedInput({ label, ariaLabel, value, check, onCommit, readOnly, trim = false }: {
  label: string; ariaLabel?: string; value: string; check: (text: string) => string | undefined;
  onCommit: (text: string) => unknown; readOnly: boolean; trim?: boolean;
}) {
  const [text, setText] = useState(value);
  const [problem, setProblem] = useState<string | undefined>();
  const textRef = useRef(value);
  const valueRef = useRef(value);
  valueRef.current = value;
  const live = useRef({ check, onCommit, trim });
  live.current = { check, onCommit, trim };
  const read = () => (live.current.trim ? textRef.current.trim() : textRef.current);
  const change = (v: string) => { textRef.current = v; setText(v); };
  useEffect(() => { change(value); setProblem(undefined); }, [value]);
  const commit = useCallback(async () => {
    const t = read();
    if (t === valueRef.current) { setProblem(undefined); return; }
    const p = live.current.check(t);
    if (p !== undefined) { setProblem(p); return; }
    setProblem(undefined);
    valueRef.current = t; // a second flush before the new value arrives must not commit again
    await live.current.onCommit(t);
  }, []);
  const discard = useCallback(() => { change(valueRef.current); setProblem(undefined); }, []);
  const pending = useCallback(() => read() !== valueRef.current, []);
  const { register, report } = useFlushRegistry();
  useEffect(() => register(commit, discard, pending), [register, commit, discard, pending]);
  useEffect(() => () => { commit().catch(report); }, [commit, report]);
  return (
    <label>
      {label}
      <input type="text" aria-label={ariaLabel ?? label} value={text} readOnly={readOnly} aria-invalid={problem ? true : undefined}
        onChange={(e) => change(e.target.value)} onBlur={() => void commit()} onKeyDown={(e) => { if (e.key === "Enter") void commit(); }} />
      {problem && <span className="inline-error" role="alert">{problem}</span>}
    </label>
  );
}

const article = (noun: string) => (/^[aeiou]/i.test(noun) ? "An" : "A");

/** The check of a name among `others`: not empty, not taken, then `extra`. */
export const nameCheck = (noun: string, others: readonly string[], extra?: (t: string) => string | undefined) => (t: string): string | undefined =>
  t === "" ? `${article(noun)} ${noun} needs a name.` : others.includes(t) ? `Another ${noun} is already named ${t}.` : extra?.(t);
```

- [ ] **Step 8: Move `VariablesTab` onto it.** In `apps/web/src/editor/VariablesTab.tsx`:
  - Delete the whole `NameInput` function, with its doc comment.
  - Remove `useCallback, useEffect, useRef, useState` from the React import, and remove `useFlushRegistry` from the `WorkspaceContext` import, if nothing else uses them.
  - Add `import { CheckedInput, nameCheck } from "./CheckedInput.tsx";`.
  - Replace the `<NameInput … />` element with:

```tsx
<CheckedInput label="Name" ariaLabel={`Name of variable ${i + 1}`} value={name} trim readOnly={readOnly}
  check={nameCheck("variable", names.filter((_, j) => j !== i))} onCommit={rename(i)} />
```

- [ ] **Step 9: Write `apps/web/src/editor/NamedMap.tsx`:**

```tsx
import { isObject, type Json } from "@ccedit/core";
import { CheckedInput, nameCheck } from "./CheckedInput.tsx";
import { TextInput } from "./fields.tsx";
import { freshKey, objectOf, pairsOf, renamed, shown } from "./pairs.ts";
import type { Writer } from "./writer.ts";

const OTHER = "\u0000other";

/** Name → text rows over the object `writer` writes (an expression map): rename (checked), edit, remove, add a
 * suggested name or another. Rows are found by position in the fresh card. A value that is not text shows as JSON;
 * typing replaces it. */
export function NamedMap({ noun, label, writer, value, suggestions = [], readOnly }: {
  noun: string; label: string; writer: Writer; value: Json | undefined; suggestions?: readonly string[]; readOnly: boolean;
}) {
  const pairs = pairsOf(value);
  const names = pairs.map(([n]) => n);
  const rename = (i: number) => (to: string) => writer.edit((fresh) => {
    const p = pairsOf(fresh);
    if (i >= p.length || p.some(([n], j) => n === to && j !== i)) return fresh;
    return objectOf(renamed(p, i, to));
  }, `Rename ${noun}`);
  const setText = (i: number) => (v: string) => writer.edit((fresh) => {
    const p = pairsOf(fresh);
    return i >= p.length ? fresh : objectOf(p.map(([n, x], j) => [n, j === i ? v : x]));
  }, `Edit ${noun}`);
  const remove = (i: number) => writer.act((fresh) => objectOf(pairsOf(fresh).filter((_, j) => j !== i)), `Remove ${noun}`);
  const add = (name: string) => writer.act((fresh) => {
    const p = pairsOf(fresh);
    const n = name === OTHER ? freshKey(noun, p.map(([k]) => k)) : name;
    return p.some(([k]) => k === n) ? fresh : objectOf([...p, [n, ""]]);
  }, `Add ${noun}`);
  const unused = suggestions.filter((s) => !names.includes(s));
  return (
    <fieldset data-path={writer.path} aria-label={label}>
      <legend>{label}</legend>
      {value !== undefined && !isObject(value) && <p className="hint">Not a map: {JSON.stringify(value)}. Adding one replaces it.</p>}
      {pairs.length === 0 ? <p className="empty">None.</p> : (
        <ul>
          {pairs.map(([name, v], i) => (
            <li key={i} className="field-row" data-path={writer.at(name).path}>
              <CheckedInput label="Name" ariaLabel={`${label}: name ${i + 1}`} value={name} trim readOnly={readOnly}
                check={nameCheck(noun, names.filter((_, j) => j !== i))} onCommit={rename(i)} />
              <TextInput label={`${label}: ${name}`} path={writer.at(name).path} value={shown(v)} readOnly={readOnly} onCommit={setText(i)} />
              <button type="button" disabled={readOnly} onClick={() => void remove(i)}>Remove {name}</button>
            </li>
          ))}
        </ul>
      )}
      <select aria-label={`Add to ${label}`} value="" disabled={readOnly} onChange={(e) => { if (e.target.value) void add(e.target.value); }}>
        <option value="">Add {noun}…</option>
        {unused.map((s) => <option key={s} value={s}>{s}</option>)}
        <option value={OTHER}>Another name…</option>
      </select>
    </fieldset>
  );
}
```

- [ ] **Step 10: Write `apps/web/src/editor/SettingsRows.tsx`:**

```tsx
import { dictOf, isObject, type JsonObject } from "@ccedit/core";
import { CheckedInput, nameCheck } from "./CheckedInput.tsx";
import { freshKey, renamed, settingsOf, withSettings, type Pairs } from "./pairs.ts";
import { readAuto, readSetting, showSetting } from "./settings-value.ts";
import type { Writer } from "./writer.ts";

/** Name → typed value rows over an engine entry's settings (its keys not in `reserved`); `writer` writes the entry.
 * A value reads as a number, true/false or text; "text" keeps one such as 5 as the text "5"; an object, list or null
 * is JSON text that must parse. Reserved keys keep their places and are refused as names. */
export function SettingsRows({ label, writer, entry, reserved, readOnly }: {
  label: string; writer: Writer; entry: JsonObject; reserved: ReadonlySet<string>; readOnly: boolean;
}) {
  const settings = settingsOf(entry, reserved);
  const keys = Object.keys(entry);
  const update = (how: "edit" | "act", f: (p: Pairs) => Pairs, what: string) => writer[how]((fresh) => {
    if (!isObject(fresh)) return fresh;
    return withSettings(fresh, reserved, f(settingsOf(dictOf(fresh), reserved)));
  }, what);
  return (
    <fieldset data-path={writer.path} aria-label={label}>
      <legend>{label}</legend>
      {settings.length === 0 ? <p className="empty">No settings.</p> : (
        <ul>
          {settings.map(([name, v], i) => {
            const s = showSetting(v);
            return (
              <li key={i} className="field-row" data-path={writer.at(name).path}>
                <CheckedInput label="Setting" ariaLabel={`${label}: name ${i + 1}`} value={name} trim readOnly={readOnly}
                  check={(t) => (reserved.has(t) ? `${t} has its own field.` : nameCheck("setting", keys.filter((k) => k !== name))(t))}
                  onCommit={(to) => update("edit", (p) => (p.some(([n], j) => n === to && j !== i) ? p : renamed(p, i, to)), "Rename setting")} />
                <CheckedInput label="Value" ariaLabel={`${label}: ${name}`} value={s.text} readOnly={readOnly}
                  check={(t) => { const r = readSetting(t, s.mode); return r.ok ? undefined : r.problem; }}
                  onCommit={(t) => { const r = readSetting(t, s.mode); return r.ok ? update("edit", (p) => p.map(([n, x], j) => [n, j === i ? r.value : x]), "Edit setting") : undefined; }} />
                {s.mode !== "json" && (
                  <label>
                    <input type="checkbox" checked={s.mode === "text"} disabled={readOnly} aria-label={`${name} as text`}
                      onChange={(e) => { const on = e.target.checked; void update("act", (p) => p.map(([n, x], j) => [n, j === i ? (on ? s.text : readAuto(s.text)) : x]), "Edit setting"); }} />
                    text
                  </label>
                )}
                <button type="button" disabled={readOnly} onClick={() => void update("act", (p) => p.filter((_, j) => j !== i), "Remove setting")}>Remove {name}</button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" disabled={readOnly}
        onClick={() => void update("act", (p) => [...p, [freshKey("setting", [...p.map(([n]) => n), ...reserved]), ""]], "Add setting")}>
        Add setting to {label}
      </button>
    </fieldset>
  );
}
```

- [ ] **Step 11: Run and typecheck.** `pnpm vitest run apps/web/test/picture-voice-parts.test.ts apps/web/test/meta-variables.test.tsx` → pass. `pnpm typecheck` → clean.

- [ ] **Step 12: Commit.**

```bash
git add apps/web/src/editor/pairs.ts apps/web/src/editor/writer.ts apps/web/src/editor/settings-value.ts apps/web/src/editor/CheckedInput.tsx apps/web/src/editor/NamedMap.tsx apps/web/src/editor/SettingsRows.tsx apps/web/src/editor/VariablesTab.tsx apps/web/test/picture-voice-parts.test.ts
git commit -m "feat(web): writer lens, checked inputs and row editors for nested card fields"
```

```json:metadata
{"files": ["apps/web/src/editor/pairs.ts", "apps/web/src/editor/writer.ts", "apps/web/src/editor/settings-value.ts", "apps/web/src/editor/CheckedInput.tsx", "apps/web/src/editor/NamedMap.tsx", "apps/web/src/editor/SettingsRows.tsx", "apps/web/src/editor/VariablesTab.tsx", "apps/web/test/picture-voice-parts.test.ts"], "verifyCommand": "pnpm vitest run apps/web/test/picture-voice-parts.test.ts apps/web/test/meta-variables.test.tsx", "acceptanceCriteria": ["pairs helpers behave as specified", "writer updates in place, prunes, keeps entries/items as {}", "readSetting/showSetting cases", "Variables tests unchanged and passing"], "modelTier": "standard"}
```

---

### Task 4: Voice tab, tab registry and routing

**Goal:** A Voice tab edits every part of `data.voice`, engines included. The Meta tab loses voice, and voice paths route to the new tab.

**Files:**
- Create: `apps/web/src/editor/EngineFrame.tsx`, `apps/web/src/editor/VoiceTab.tsx`
- Modify: `apps/web/src/state/selection.ts`, `apps/web/src/editor/EditorTabs.tsx`, `apps/web/src/editor/MetaTab.tsx`
- Modify: `apps/web/test/meta-variables.test.tsx` (blur target and moved fields)
- Create: `apps/web/test/voice-tab.test.tsx`

**Acceptance Criteria:**
- [ ] Gender, age, pitch, pace, accent and description write `/data/voice/*` as one undo step each.
- [ ] Add engine → `{ engine: {} }`; rename (empty or taken refused); add, rename and type settings (`1.2` → number, `af_sarah` → text, text toggle → `"1.2"`, JSON row must parse); remove engine; the last engine removed removes `engines`.
- [ ] Unknown keys of `voice` and of an engine survive edits; a non-object engine entry shows as a JSON row and is kept.
- [ ] `tabForPath("card", "/data/voice/engines/x")` is `"voice"`; the tab list for a card holds "Voice" after "Meta & rating" and before "Raw JSON".
- [ ] Read-only disables every control.

**Verify:** `pnpm vitest run apps/web/test/voice-tab.test.tsx apps/web/test/meta-variables.test.tsx` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests** in `apps/web/test/voice-tab.test.tsx`:

```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { VoiceTab } from "../src/editor/VoiceTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
/** The controls of a role that edit the card: the preview's own inputs (Task 6) only read it, so they stay usable. */
const controls = (role: string): HTMLElement[] => screen.getAllByRole(role).filter((el) => !el.closest(".picture-preview"));
async function setup(data: Record<string, unknown> = {}) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <VoiceTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("Voice tab", () => {
  test("the described voice writes its V4 paths, each undoable", async () => {
    const { workspace, id, user } = await setup();
    await user.selectOptions(await screen.findByLabelText("Voice gender"), "female");
    await user.selectOptions(screen.getByLabelText("Pitch"), "low");
    await user.type(screen.getByRole("textbox", { name: "Accent" }), "Welsh");
    await user.click(screen.getByRole("textbox", { name: "Voice description" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice")).toEqual({ gender: "female", pitch: "low", accent: "Welsh" }));
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/voice")).toEqual({ gender: "female", pitch: "low" });
  });

  test("an engine: add, rename, settings typed, text toggle, remove", async () => {
    const { workspace, id, user } = await setup();
    await user.click(await screen.findByRole("button", { name: "Add engine" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines")).toEqual({ engine: {} }));
    const key = await screen.findByRole("textbox", { name: "Key of engine engine" });
    await user.clear(key);
    await user.type(key, "kokoro{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines")).toEqual({ kokoro: {} }));
    await user.click(await screen.findByRole("button", { name: "Add setting to kokoro settings" }));
    await user.click(await screen.findByRole("button", { name: "Add setting to kokoro settings" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines/kokoro")).toEqual({ setting: "", setting_2: "" }));
    const name1 = screen.getByRole("textbox", { name: "kokoro settings: name 1" });
    await user.clear(name1);
    await user.type(name1, "voice_id{Enter}");
    await user.type(await screen.findByRole("textbox", { name: "kokoro settings: voice_id" }), "af_sarah{Enter}");
    const name2 = screen.getByRole("textbox", { name: "kokoro settings: name 2" });
    await user.clear(name2);
    await user.type(name2, "speed{Enter}");
    await user.type(await screen.findByRole("textbox", { name: "kokoro settings: speed" }), "1.2{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines/kokoro")).toEqual({ voice_id: "af_sarah", speed: 1.2 }));
    await user.click(screen.getByRole("checkbox", { name: "speed as text" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines/kokoro/speed")).toBe("1.2"));
    await user.click(screen.getByRole("button", { name: "Remove engine kokoro" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice")).toBeUndefined());
  });

  test("an engine key that is empty or taken is refused", async () => {
    const { workspace, id, user } = await setup({ voice: { engines: { a: {}, b: {} } } });
    const key = await screen.findByRole("textbox", { name: "Key of engine a" });
    await user.clear(key);
    await user.type(key, "b{Enter}");
    expect(await screen.findByText("Another engine is already named b.")).toBeTruthy();
    await user.clear(key);
    await user.tab();
    expect(await screen.findByText("An engine needs a name.")).toBeTruthy();
    expect(Object.keys((await at(workspace, id, "/data/voice/engines")) as object)).toEqual(["a", "b"]);
  });

  test("unknown keys and wrong-typed values are kept; a JSON setting must parse", async () => {
    const { workspace, id, user } = await setup({ voice: { gender: "female", x_other: 1, engines: { k: { nested: { deep: 1 } }, bad: "not an object" } } });
    await user.type(await screen.findByRole("textbox", { name: "Accent" }), "x{Enter}");
    await user.click(screen.getByRole("textbox", { name: "Voice description" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/accent")).toBe("x"));
    expect(await at(workspace, id, "/data/voice/x_other")).toBe(1);
    expect(await at(workspace, id, "/data/voice/engines/bad")).toBe("not an object");
    expect((screen.getByRole("textbox", { name: "Value of engine bad (JSON)" }) as HTMLInputElement).value).toBe("\"not an object\"");
    const nested = screen.getByRole("textbox", { name: "k settings: nested" });
    expect((nested as HTMLInputElement).value).toBe("{\"deep\":1}");
    await user.clear(nested);
    await user.type(nested, "{{{Enter}");
    expect(await screen.findByText("Not valid JSON.")).toBeTruthy();
    expect(await at(workspace, id, "/data/voice/engines/k/nested")).toEqual({ deep: 1 });
  });

  test("routing and the tab list", async () => {
    expect(tabForPath("card", "/data/voice/engines/x")).toBe("voice");
    expect(tabForPath("card", "/data/voice")).toBe("voice");
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <EditorTabs id={id} />);
    const labels = within(await screen.findByRole("tablist", { name: "Editor tabs" })).getAllByRole("tab").map((t) => t.textContent);
    expect(labels.indexOf("Voice")).toBeGreaterThan(labels.indexOf("Meta & rating"));
    expect(labels.indexOf("Voice")).toBeLessThan(labels.indexOf("Raw JSON"));
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ voice: { engines: { k: { a: 1 } } } }), "vee.json");
    await renderReadOnly(workspace, <VoiceTab id={id} />);
    await screen.findByLabelText("Voice gender");
    await waitFor(() => {
      for (const s of controls("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
      for (const b of controls("button").filter((b) => b.tagName === "BUTTON")) expect((b as HTMLButtonElement).disabled).toBe(true);
      for (const c of controls("checkbox")) expect((c as HTMLInputElement).disabled).toBe(true);
      for (const t of controls("textbox")) expect((t as HTMLInputElement).readOnly).toBe(true);
    });
  });
});
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run apps/web/test/voice-tab.test.tsx` → FAIL (module missing).

- [ ] **Step 3: Write `apps/web/src/editor/EngineFrame.tsx`:**

```tsx
import { isObject, type Json, type JsonObject } from "@ccedit/core";
import type { ReactNode } from "react";
import { CheckedInput, nameCheck } from "./CheckedInput.tsx";
import { objectOf, pairsOf, renamed } from "./pairs.ts";
import { atIndex, type Writer } from "./writer.ts";

/** One entry of an `engines` map (picture or voice): its key (renamed by position, checked), its fields
 * (`children`, given the entry and its writer), or a JSON row when the entry is not an object, and Remove. */
export function EngineFrame({ engines, index, name, others, value, readOnly, keyCheck, children }: {
  engines: Writer; index: number; name: string; others: readonly string[]; value: Json; readOnly: boolean;
  keyCheck?: (t: string) => string | undefined; children: (entry: JsonObject, writer: Writer) => ReactNode;
}) {
  const writer = atIndex(engines, index, name);
  const rename = (to: string) => engines.edit((fresh) => {
    const p = pairsOf(fresh);
    if (index >= p.length || p.some(([n], j) => n === to && j !== index)) return fresh;
    return objectOf(renamed(p, index, to));
  }, "Rename engine");
  const remove = () => engines.act((fresh) => objectOf(pairsOf(fresh).filter((_, j) => j !== index)), `Remove engine ${name}`);
  return (
    <details open className="engine" data-path={writer.path}>
      <summary>{name}</summary>
      <CheckedInput label="Key" ariaLabel={`Key of engine ${name}`} value={name} trim readOnly={readOnly}
        check={nameCheck("engine", others, keyCheck)} onCommit={rename} />
      {isObject(value) ? children(value, writer) : (
        <CheckedInput label="Value (not an object)" ariaLabel={`Value of engine ${name} (JSON)`} value={JSON.stringify(value)} readOnly={readOnly}
          check={(t) => { try { JSON.parse(t); return undefined; } catch { return "Not valid JSON."; } }}
          onCommit={(t) => writer.edit(() => JSON.parse(t) as Json, "Edit engine")} />
      )}
      <button type="button" disabled={readOnly} onClick={() => void remove()}>Remove engine {name}</button>
    </details>
  );
}
```

- [ ] **Step 4: Write `apps/web/src/editor/VoiceTab.tsx`:**

```tsx
import { dictOf, type Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock } from "../state/WorkspaceContext.tsx";
import { EngineFrame } from "./EngineFrame.tsx";
import { SelectInput, TextInput } from "./fields.tsx";
import { freshKey, objectOf, pairsOf } from "./pairs.ts";
import { SettingsRows } from "./SettingsRows.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";
import { writerFor } from "./writer.ts";

const VOICE: readonly { key: string; label: string; values: readonly string[] }[] = [
  { key: "gender", label: "Voice gender", values: ["female", "male", "neutral"] },
  { key: "age", label: "Voice age", values: ["young_adult", "adult", "middle_aged", "elderly"] },
  { key: "pitch", label: "Pitch", values: ["low", "medium", "high"] },
  { key: "pace", label: "Pace", values: ["slow", "medium", "fast"] },
];
const NONE: ReadonlySet<string> = new Set();
const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const orUndefined = (v: string): string | undefined => (v === "" ? undefined : v);
const opts = (values: readonly string[]) => [{ value: "", label: "Not stated" }, ...values.map((v) => ({ value: v, label: v.replace(/_/g, " ") }))];

/** V4 §5.6 voice: the voice in words any speech engine can approximate, and each engine's own choices. */
export function VoiceTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  if (!record) return <p role="status">Loading…</p>;
  const voice = dictOf(dictOf(record.card.data).voice);
  const w = writerFor(commit, run, ["data", "voice"]);
  const engines = w.at("engines");
  const pairs = pairsOf(voice.engines);
  const keys = pairs.map(([k]) => k);
  return (
    <div className="voice-tab" data-path={w.path}>
      {error && <p role="alert">{error}</p>}
      {VOICE.map((f) => (
        <SelectInput key={f.key} label={f.label} path={w.at(f.key).path} value={text(voice[f.key])} options={opts(f.values)} readOnly={readOnly}
          onChange={(v) => w.at(f.key).act(() => orUndefined(v), `Set ${f.label.toLowerCase()}`)} />
      ))}
      <TextInput label="Accent" path={w.at("accent").path} value={text(voice.accent)} readOnly={readOnly}
        onCommit={(v) => w.at("accent").edit(() => orUndefined(v), "Edit accent")} />
      <TextInput label="Voice description" path={w.at("description").path} value={text(voice.description)} readOnly={readOnly}
        onCommit={(v) => w.at("description").edit(() => orUndefined(v), "Edit voice description")} />
      <section aria-label="Speech engines" data-path={engines.path}>
        <h3>Speech engines</h3>
        <p className="hint">Each engine's own choices, keyed by its name: a voice identifier, and numbers for pitch or speed. Pitch and pace above describe the voice in words; don't fill them in from one engine's numbers (V4 §5.6).</p>
        {pairs.map(([key, value], i) => (
          <EngineFrame key={i} engines={engines} index={i} name={key} others={keys.filter((_, j) => j !== i)} value={value} readOnly={readOnly}>
            {(entry, ew) => <SettingsRows label={`${key} settings`} writer={ew} entry={entry} reserved={NONE} readOnly={readOnly} />}
          </EngineFrame>
        ))}
        <button type="button" disabled={readOnly}
          onClick={() => void engines.act((fresh) => { const p = pairsOf(fresh); return objectOf([...p, [freshKey("engine", p.map(([k]) => k)), {}]]); }, "Add engine")}>
          Add engine
        </button>
      </section>
    </div>
  );
}
```

- [ ] **Step 5: Tabs and routing.**
  - In `apps/web/src/state/selection.ts`, add `"picture" | "voice"` to `EditorTab`.
  - In the same file, remove `"voice", "appearance", "picture_prompt"` from `META_FIELDS`, and before the `META_FIELDS` check in `tabForPath` add:

```ts
  if (field === "appearance" || field === "picture_prompt") return "picture";
  if (field === "voice") return "voice";
```

  - In `apps/web/src/editor/EditorTabs.tsx`, import `VoiceTab` and add `{ tab: "voice", label: "Voice" }` to `CARD_TABS` after `meta`. Add `voice: (id) => <VoiceTab id={id} />` to `PANES`.
  - `PANES` is `Record<EditorTab, …>`, so it also needs `picture`. Until Task 5, add `picture: (id) => <MetaTab id={id} />` as a placeholder. The placeholder is unreachable because "picture" is not in `CARD_TABS` yet; Task 5 replaces it.

- [ ] **Step 6: Take voice out of the Meta tab.** In `apps/web/src/editor/MetaTab.tsx`:
  - delete the `VOICE` constant, `const voice = dictOf(data.voice);` and the whole `<fieldset data-path={field("voice")}>…</fieldset>`
  - change the doc comment to "Spec §5.1 Meta & rating: rating, content warnings, characters_adult, license, user_pov, narration, and a read-only view of extensions.ccedit with "remove kept original". Appearance and picture prompts are in the Picture tab, voice in the Voice tab."

  Leave appearance and picture prompt alone until Task 5.

- [ ] **Step 7: Update the Meta tests** in `apps/web/test/meta-variables.test.tsx`:
  - Every `screen.getByRole("textbox", { name: "Accent" })` used as a blur target becomes `screen.getByRole("textbox", { name: "User's role" })` (5 places in the licence tests).
  - In "narration, user point of view, voice and appearance write their V4 paths":
    - delete `await user.selectOptions(screen.getByLabelText("Pitch"), "low");` and `expect(await at(workspace, id, "/data/voice")).toEqual({ pitch: "low" });`
    - remove `"/data/voice/pitch"` from the data-path list
    - rename the test to "narration, user point of view and appearance write their V4 paths"
  - Add to "tabForPath sends meta fields…": `expect(tabForPath("card", "/data/voice/pitch")).toBe("voice");`

- [ ] **Step 8: Run.** `pnpm vitest run apps/web/test/voice-tab.test.tsx apps/web/test/meta-variables.test.tsx` → pass. `pnpm typecheck` → clean. `pnpm test` → all pass. Another test may count the tabs or expect voice in Meta; if so, update it to the new layout and say so in the commit message.

- [ ] **Step 9: Commit.**

```bash
git add apps/web/src apps/web/test/voice-tab.test.tsx apps/web/test/meta-variables.test.tsx
git commit -m "feat(web): Voice tab with speech engines and typed settings; voice leaves Meta"
```

```json:metadata
{"files": ["apps/web/src/editor/EngineFrame.tsx", "apps/web/src/editor/VoiceTab.tsx", "apps/web/src/state/selection.ts", "apps/web/src/editor/EditorTabs.tsx", "apps/web/src/editor/MetaTab.tsx", "apps/web/test/meta-variables.test.tsx", "apps/web/test/voice-tab.test.tsx"], "verifyCommand": "pnpm vitest run apps/web/test/voice-tab.test.tsx apps/web/test/meta-variables.test.tsx", "acceptanceCriteria": ["voice fields write paths, undoable", "engine add/rename/settings/text toggle/remove, empty engines removed", "unknown and wrong-typed kept, JSON must parse", "routing voice and tab order", "read-only disables all"], "modelTier": "standard"}
```

---

### Task 5: Picture tab

**Goal:** A Picture tab edits appearance, the top-level prompts and expressions, and every engine entry: prompts, expressions, model file, LoRAs, seed and settings. The Meta tab loses appearance and the picture prompt.

**Files:**
- Create: `apps/web/src/editor/PromptFields.tsx`, `apps/web/src/editor/ModelFileFields.tsx`, `apps/web/src/editor/LoraList.tsx`, `apps/web/src/editor/PictureTab.tsx`
- Modify: `apps/web/src/editor/EditorTabs.tsx`, `apps/web/src/editor/MetaTab.tsx`, `apps/web/test/meta-variables.test.tsx`
- Create: `apps/web/test/picture-tab.test.tsx`

**Acceptance Criteria:**
- [ ] Appearance, Draw and Avoid write `/data/appearance` and `/data/picture_prompt/{positive,negative}`.
- [ ] Expressions: add a suggested name, type its text, rename (a taken name is refused), remove; the last removed removes `emotions`.
- [ ] "Add engine" lists the 11 Appendix G keys, with present ones disabled, plus "Another name…"; an engine key must be lowercase.
- [ ] Model: an upper-case sha256 is stored lower-cased, a short one is refused, an `http://` url is refused; emptying all three removes `model`.
- [ ] LoRAs: add, fill, weight, move up/down, remove; the last removed removes `loras`.
- [ ] The seed is a whole number from 0 to 2^53−1. Settings are typed rows, and `seed` is refused as a setting name.
- [ ] Renaming an engine keeps its place. Unknown keys survive. Removing every value removes `picture_prompt`.
- [ ] Routing: `/data/appearance` and `/data/picture_prompt/...` go to `picture`. The tab list reads "Meta & rating", "Picture", "Voice".
- [ ] The Meta tab no longer holds Appearance or Picture prompt; read-only disables everything.

**Verify:** `pnpm vitest run apps/web/test/picture-tab.test.tsx apps/web/test/meta-variables.test.tsx` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests** in `apps/web/test/picture-tab.test.tsx`:

```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { PictureTab } from "../src/editor/PictureTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode, v4Card } from "./helpers.tsx";

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
/** The controls of a role that edit the card: the preview's own inputs (Task 6) only read it, so they stay usable. */
const controls = (role: string): HTMLElement[] => screen.getAllByRole(role).filter((el) => !el.closest(".picture-preview"));
async function setup(data: Record<string, unknown> = {}) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <PictureTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}
async function retype(user: ReturnType<typeof userEvent.setup>, name: string, text: string) {
  const box = await screen.findByRole("textbox", { name });
  await user.clear(box);
  if (text) await user.type(box, text);
  await user.keyboard("{Enter}");
}

describe("Picture tab", () => {
  test("appearance and the top-level prompts", async () => {
    const { workspace, id } = await setup();
    await screen.findByRole("textbox", { name: "Appearance" });
    typeCode("Appearance", "Tall, with a scar.");
    typeCode("Draw", "tall woman, scar");
    typeCode("Avoid", "blurry");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toEqual({ positive: "tall woman, scar", negative: "blurry" }));
    expect(await at(workspace, id, "/data/appearance")).toBe("Tall, with a scar.");
  });

  test("expressions: add, type, rename, refuse a taken name, remove", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { emotions: { sad: "tears" } } });
    await user.selectOptions(await screen.findByLabelText("Add to Expressions"), "happy");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/emotions")).toEqual({ sad: "tears", happy: "" }));
    await user.type(await screen.findByRole("textbox", { name: "Expressions: happy" }), "wide grin");
    await retype(user, "Expressions: name 1", "happy");
    expect(await screen.findByText("Another expression is already named happy.")).toBeTruthy();
    await retype(user, "Expressions: name 1", "scared");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/emotions")).toEqual({ scared: "tears", happy: "wide grin" }));
    await user.click(screen.getByRole("button", { name: "Remove scared" }));
    await user.click(await screen.findByRole("button", { name: "Remove happy" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toBeUndefined());
  });

  test("an engine: Appendix G menu, prompts, model, seed, LoRAs, settings", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { engines: { flux1: {} } } });
    const add = await screen.findByLabelText<HTMLSelectElement>("Add engine");
    expect([...add.options].filter((o) => o.disabled).map((o) => o.value)).toEqual(["flux1"]);
    expect([...add.options].map((o) => o.value).slice(1, 12)).toEqual(["sd1", "sd2", "sdxl", "pony", "illustrious", "noobai", "sd3", "flux1", "qwen-image", "novelai-v3", "novelai-v4"]);
    await user.selectOptions(add, "sdxl");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/engines")).toEqual({ flux1: {}, sdxl: {} }));
    typeCode("sdxl Draw", "(tall:1.2)");
    await retype(user, "sdxl model name", "Example Photo XL");
    await retype(user, "sdxl model sha256", SHA.slice(0, 20));
    expect(await screen.findByText("The SHA-256 of the whole file: 64 hexadecimal characters.")).toBeTruthy();
    await retype(user, "sdxl model sha256", SHA.toUpperCase());
    await retype(user, "sdxl model URL", "http://x.test/m");
    expect(await screen.findByText("The URL must start with https://")).toBeTruthy();
    await retype(user, "sdxl model URL", "");
    await user.type(screen.getByRole("spinbutton", { name: "sdxl seed" }), "5104{Enter}");
    await user.click(screen.getByRole("button", { name: "Add LoRA to sdxl" }));
    await retype(user, "sdxl LoRA 1 name", "Ponytail");
    await user.type(screen.getByRole("spinbutton", { name: "sdxl LoRA 1 weight" }), "0.8{Enter}");
    await user.click(screen.getByRole("button", { name: "Add LoRA to sdxl" }));
    await retype(user, "sdxl LoRA 2 name", "Freckles");
    await user.click(screen.getByRole("button", { name: "Move sdxl LoRA 2 up" }));
    await user.click(screen.getByRole("button", { name: "Add setting to sdxl settings" }));
    await retype(user, "sdxl settings: name 1", "seed");
    expect(await screen.findByText("seed has its own field.")).toBeTruthy();
    await retype(user, "sdxl settings: name 1", "steps");
    await retype(user, "sdxl settings: steps", "6");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/engines/sdxl")).toEqual({
      positive: "(tall:1.2)", model: { name: "Example Photo XL", sha256: SHA }, seed: 5104,
      loras: [{ name: "Freckles" }, { name: "Ponytail", weight: 0.8 }], steps: 6,
    }));
    await user.click(screen.getByRole("button", { name: "Remove sdxl LoRA 1" }));
    await user.click(await screen.findByRole("button", { name: "Remove sdxl LoRA 1" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/engines/sdxl/loras")).toBeUndefined());
  });

  test("engine keys: lowercase, renamed in place; unknown keys kept", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { x_mine: 1, engines: { a: { cfg: 1.5, x_other: { k: 1 } }, b: {} } } });
    await retype(user, "Key of engine a", "Pony");
    expect(await screen.findByText("Engine keys are lowercase (V4 §5.6).")).toBeTruthy();
    await retype(user, "Key of engine a", "pony");
    await waitFor(async () => expect(Object.keys((await at(workspace, id, "/data/picture_prompt/engines")) as object)).toEqual(["pony", "b"]));
    expect(await at(workspace, id, "/data/picture_prompt/engines/pony")).toEqual({ cfg: 1.5, x_other: { k: 1 } });
    expect(await at(workspace, id, "/data/picture_prompt/x_mine")).toBe(1);
  });

  test("a non-object engine entry is shown and kept; removing every engine removes engines", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { positive: "p", engines: { sdxl: "oops" } } });
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Value of engine sdxl (JSON)" })).value).toBe("\"oops\"");
    typeCode("Draw", "q");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toEqual({ positive: "q", engines: { sdxl: "oops" } }));
    await user.click(screen.getByRole("button", { name: "Remove engine sdxl" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toEqual({ positive: "q" }));
  });

  test("routing and the tab list", async () => {
    expect(tabForPath("card", "/data/appearance")).toBe("picture");
    expect(tabForPath("card", "/data/picture_prompt/engines/sdxl/loras/0")).toBe("picture");
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <EditorTabs id={id} />);
    const labels = within(await screen.findByRole("tablist", { name: "Editor tabs" })).getAllByRole("tab").map((t) => t.textContent);
    const m = labels.indexOf("Meta & rating");
    expect(labels.slice(m, m + 3)).toEqual(["Meta & rating", "Picture", "Voice"]);
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ picture_prompt: { emotions: { happy: "g" }, engines: { sdxl: { loras: [{ name: "l" }], steps: 6 } } } }), "vee.json");
    await renderReadOnly(workspace, <PictureTab id={id} />);
    await screen.findByLabelText("Add engine");
    await waitFor(() => {
      for (const s of controls("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
      for (const b of controls("button").filter((b) => b.tagName === "BUTTON")) expect((b as HTMLButtonElement).disabled).toBe(true);
      for (const t of controls("textbox").filter((t) => t.tagName === "INPUT")) expect((t as HTMLInputElement).readOnly).toBe(true);
      for (const n of controls("spinbutton")) expect((n as HTMLInputElement).readOnly).toBe(true);
      expect(screen.getByRole("textbox", { name: "Appearance" }).getAttribute("contenteditable")).toBe("false");
    });
  });
});
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run apps/web/test/picture-tab.test.tsx` → FAIL (module missing).

- [ ] **Step 3: Write `apps/web/src/editor/PromptFields.tsx`:**

```tsx
import { STANDARD_EMOTIONS, type JsonObject } from "@ccedit/core";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { Field } from "./fields.tsx";
import { NamedMap } from "./NamedMap.tsx";
import { shown } from "./pairs.ts";
import type { Writer } from "./writer.ts";

/** Draw (`positive`), Avoid (`negative`) and Expressions (`emotions`) of the object `writer` writes: the top level of
 * picture_prompt, or one engine entry (`prefix` is then its key, and starts each label). */
export function PromptFields({ writer, prefix, value, readOnly }: { writer: Writer; prefix: string; value: JsonObject; readOnly: boolean }) {
  const label = (l: string) => (prefix ? `${prefix} ${l}` : l);
  const text = (key: "positive" | "negative", what: string) => (
    <Field label={label(what)} path={writer.at(key).path}>
      <BufferedCodeField label={label(what)} value={shown(value[key])} readOnly={readOnly}
        onCommit={(v) => writer.at(key).edit(() => (v === "" ? undefined : v), `Edit ${label(what).toLowerCase()} prompt`)} />
    </Field>
  );
  return (
    <>
      {text("positive", "Draw")}
      {text("negative", "Avoid")}
      <NamedMap noun="expression" label={label("Expressions")} writer={writer.at("emotions")} value={value.emotions}
        suggestions={STANDARD_EMOTIONS} readOnly={readOnly} />
    </>
  );
}
```

- [ ] **Step 4: Write `apps/web/src/editor/ModelFileFields.tsx`:**

```tsx
import type { JsonObject } from "@ccedit/core";
import { CheckedInput } from "./CheckedInput.tsx";
import { TextInput } from "./fields.tsx";
import { shown } from "./pairs.ts";
import type { Writer } from "./writer.ts";

const SHA = /^[0-9a-fA-F]{64}$/;

/** A model file's name, sha256 (64 hex characters, stored lower-cased) and https url (V4 §5.6 ModelFile). */
export function ModelFileFields({ prefix, writer, value, readOnly }: { prefix: string; writer: Writer; value: JsonObject; readOnly: boolean }) {
  const set = (key: string) => (v: string) =>
    writer.at(key).edit(() => (v === "" ? undefined : key === "sha256" ? v.toLowerCase() : v), `Edit ${prefix} ${key}`);
  return (
    <>
      <TextInput label={`${prefix} name`} path={writer.at("name").path} value={shown(value.name)} readOnly={readOnly} onCommit={set("name")} />
      <div className="field" data-path={writer.at("sha256").path}>
        <CheckedInput label={`${prefix} sha256`} value={shown(value.sha256)} trim readOnly={readOnly}
          check={(t) => (t === "" || SHA.test(t) ? undefined : "The SHA-256 of the whole file: 64 hexadecimal characters.")} onCommit={set("sha256")} />
      </div>
      <div className="field" data-path={writer.at("url").path}>
        <CheckedInput label={`${prefix} URL`} value={shown(value.url)} trim readOnly={readOnly}
          check={(t) => (t === "" || t.startsWith("https://") ? undefined : "The URL must start with https://")} onCommit={set("url")} />
      </div>
    </>
  );
}
```

- [ ] **Step 5: Write `apps/web/src/editor/LoraList.tsx`:**

```tsx
import { isObject, type Json } from "@ccedit/core";
import { NumberInput } from "./fields.tsx";
import { ModelFileFields } from "./ModelFileFields.tsx";
import { atItem, type Writer } from "./writer.ts";

/** An engine's LoRAs (V4 §5.6): each a model file and a weight; add, move, remove. The list left empty is removed. */
export function LoraList({ name, writer, value, readOnly }: { name: string; writer: Writer; value: Json | undefined; readOnly: boolean }) {
  const items = Array.isArray(value) ? value : [];
  const change = (f: (list: Json[]) => Json[], what: string) =>
    writer.act((fresh) => { const l = f(Array.isArray(fresh) ? fresh : []); return l.length ? l : undefined; }, what);
  const move = (i: number, d: -1 | 1) => change((l) => {
    const j = i + d;
    if (j < 0 || j >= l.length) return l;
    const c = [...l];
    [c[i], c[j]] = [c[j]!, c[i]!];
    return c;
  }, "Move LoRA");
  return (
    <fieldset data-path={writer.path} aria-label={`${name} LoRAs`}>
      <legend>{name} LoRAs</legend>
      {value !== undefined && !Array.isArray(value) && <p className="hint">Not a list: {JSON.stringify(value)}. Adding a LoRA replaces it.</p>}
      {items.length === 0 ? <p className="empty">No LoRAs.</p> : (
        <ol>
          {items.map((item, i) => {
            const w = atItem(writer, i);
            const label = `${name} LoRA ${i + 1}`;
            return (
              <li key={i} className="field-row" data-path={w.path}>
                {isObject(item) ? (
                  <>
                    <ModelFileFields prefix={label} writer={w} value={item} readOnly={readOnly} />
                    <div className="field" data-path={w.at("weight").path}>
                      <NumberInput label={`${label} weight`} value={typeof item.weight === "number" ? item.weight : undefined} optional integer={false}
                        readOnly={readOnly} onCommit={(n) => w.at("weight").edit(() => n, "Set LoRA weight")} />
                    </div>
                  </>
                ) : <span className="hint">Not a LoRA: {JSON.stringify(item)}</span>}
                <button type="button" disabled={readOnly || i === 0} aria-label={`Move ${label} up`} onClick={() => void move(i, -1)}>↑</button>
                <button type="button" disabled={readOnly || i === items.length - 1} aria-label={`Move ${label} down`} onClick={() => void move(i, 1)}>↓</button>
                <button type="button" disabled={readOnly} onClick={() => void change((l) => l.filter((_, j) => j !== i), "Remove LoRA")}>Remove {label}</button>
              </li>
            );
          })}
        </ol>
      )}
      <button type="button" disabled={readOnly} onClick={() => void change((l) => [...l, {}], "Add LoRA")}>Add LoRA to {name}</button>
    </fieldset>
  );
}
```

  The read-only test expects every button disabled. Move up and Move down are already disabled at the ends, so they pass; nothing to change.

- [ ] **Step 6: Write `apps/web/src/editor/PictureTab.tsx`:**

```tsx
import { dictOf, MAX_SEED, PICTURE_ENTRY_FIELDS, PICTURE_FAMILIES, type Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock } from "../state/WorkspaceContext.tsx";
import { EngineFrame } from "./EngineFrame.tsx";
import { Field, NumberInput } from "./fields.tsx";
import { LoraList } from "./LoraList.tsx";
import { ModelFileFields } from "./ModelFileFields.tsx";
import { freshKey, objectOf, pairsOf, shown } from "./pairs.ts";
import { PromptFields } from "./PromptFields.tsx";
import { SettingsRows } from "./SettingsRows.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";
import { writerFor } from "./writer.ts";

const OTHER = "\u0000other";
const lowercase = (t: string) => (t === t.toLowerCase() ? undefined : "Engine keys are lowercase (V4 §5.6).");

/** V4 §5.6: appearance, and picture_prompt: the top level for any model, and an entry per family of models. */
export function PictureTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const picture = dictOf(data.picture_prompt);
  const appearance = writerFor(commit, run, ["data", "appearance"]);
  const pp = writerFor(commit, run, ["data", "picture_prompt"]);
  const engines = pp.at("engines");
  const pairs = pairsOf(picture.engines);
  const keys = pairs.map(([k]) => k);
  const addEngine = (key: string) => engines.act((fresh) => {
    const p = pairsOf(fresh);
    const k = key === OTHER ? freshKey("custom", p.map(([n]) => n)) : key;
    return p.some(([n]) => n === k) ? fresh : objectOf([...p, [k, {}]]);
  }, "Add engine");
  return (
    <div className="picture-tab">
      {error && <p role="alert">{error}</p>}
      <Field label="Appearance" path={appearance.path} hint="How the character looks, in prose.">
        <BufferedCodeField label="Appearance" value={shown(data.appearance)} readOnly={readOnly}
          onCommit={(v) => appearance.edit(() => (v === "" ? undefined : v), "Edit appearance")} />
      </Field>
      <fieldset data-path={pp.path} aria-label="For any model">
        <legend>For any model</legend>
        <p className="hint">Plain words and comma-separated tags, with no weights, quality tags or trigger words, so that any picture model can use them.</p>
        <PromptFields writer={pp} prefix="" value={picture} readOnly={readOnly} />
      </fieldset>
      <section aria-label="Picture engines" data-path={engines.path}>
        <h3>For one family of models</h3>
        <p className="hint">Prompts in the family's own syntax, and the model file, LoRAs, seed and settings the pictures were made with.</p>
        {pairs.map(([key, value], i) => (
          <EngineFrame key={i} engines={engines} index={i} name={key} others={keys.filter((_, j) => j !== i)} value={value} readOnly={readOnly} keyCheck={lowercase}>
            {(entry, w) => (
              <>
                <PromptFields writer={w} prefix={key} value={entry} readOnly={readOnly} />
                <fieldset data-path={w.at("model").path} aria-label={`${key} model file`}>
                  <legend>{key} model file</legend>
                  {entry.model !== undefined && typeof entry.model !== "object" && <p className="hint">Not a model file: {JSON.stringify(entry.model)}. Typing below replaces it.</p>}
                  <ModelFileFields prefix={`${key} model`} writer={w.at("model")} value={dictOf(entry.model)} readOnly={readOnly} />
                </fieldset>
                <LoraList name={key} writer={w.at("loras")} value={entry.loras} readOnly={readOnly} />
                <div className="field" data-path={w.at("seed").path}>
                  <NumberInput label={`${key} seed`} value={typeof entry.seed === "number" ? entry.seed : undefined} optional integer min={0} max={MAX_SEED}
                    readOnly={readOnly} onCommit={(n) => w.at("seed").edit(() => n as Json | undefined, `Set ${key} seed`)} />
                  {entry.seed !== undefined && typeof entry.seed !== "number" && <span className="hint">Not a number: {JSON.stringify(entry.seed)}</span>}
                </div>
                <SettingsRows label={`${key} settings`} writer={w} entry={entry} reserved={PICTURE_ENTRY_FIELDS} readOnly={readOnly} />
              </>
            )}
          </EngineFrame>
        ))}
        <select aria-label="Add engine" value="" disabled={readOnly} onChange={(e) => { if (e.target.value) void addEngine(e.target.value); }}>
          <option value="">Add engine…</option>
          {PICTURE_FAMILIES.map((f) => (
            <option key={f.key} value={f.key} disabled={keys.includes(f.key)}>
              {f.key}: {f.models}{f.fallback ? ` (else ${f.fallback})` : ""}
            </option>
          ))}
          <option value={OTHER}>Another name…</option>
        </select>
      </section>
    </div>
  );
}
```

- [ ] **Step 7: Register the tab.** In `apps/web/src/editor/EditorTabs.tsx`, import `PictureTab`, add `{ tab: "picture", label: "Picture" }` to `CARD_TABS` between `meta` and `voice`, and set `picture: (id) => <PictureTab id={id} />` in `PANES`, replacing Task 4's placeholder.

- [ ] **Step 8: Take appearance and the picture prompt out of Meta.** In `apps/web/src/editor/MetaTab.tsx`:
  - delete `const picture = dictOf(data.picture_prompt);`
  - delete the three `<Field>` blocks: Appearance, "Picture prompt: draw" and "Picture prompt: avoid"
  - remove the `BufferedCodeField` import if it is now unused

- [ ] **Step 9: Update the Meta tests** in `apps/web/test/meta-variables.test.tsx`:
  - In "narration, user point of view and appearance write their V4 paths":
    - delete the `typeCode("Appearance", …)` line and the `/data/appearance` waitFor
    - remove `"/data/appearance"` from the data-path list
    - rename the test to "narration and user point of view write their V4 paths"
    - turn the narration `expect` into a `waitFor(async () => expect(…))`, because it no longer follows a waitFor
  - In the read-only test, delete the Appearance `contenteditable` line.
  - In "tabForPath sends meta fields…", add `expect(tabForPath("card", "/data/appearance")).toBe("picture");`.

- [ ] **Step 10: Run.** `pnpm vitest run apps/web/test/picture-tab.test.tsx apps/web/test/meta-variables.test.tsx` → pass. `pnpm typecheck` → clean. `pnpm test` → all pass.

- [ ] **Step 11: Commit.**

```bash
git add apps/web/src apps/web/test/picture-tab.test.tsx apps/web/test/meta-variables.test.tsx
git commit -m "feat(web): Picture tab: appearance, prompts, expressions and per-family engines with model, LoRAs, seed and settings"
```

```json:metadata
{"files": ["apps/web/src/editor/PromptFields.tsx", "apps/web/src/editor/ModelFileFields.tsx", "apps/web/src/editor/LoraList.tsx", "apps/web/src/editor/PictureTab.tsx", "apps/web/src/editor/EditorTabs.tsx", "apps/web/src/editor/MetaTab.tsx", "apps/web/test/meta-variables.test.tsx", "apps/web/test/picture-tab.test.tsx"], "verifyCommand": "pnpm vitest run apps/web/test/picture-tab.test.tsx apps/web/test/meta-variables.test.tsx", "acceptanceCriteria": ["appearance and top-level prompts write paths", "expressions add/type/rename/remove", "Appendix G menu, lowercase keys", "model sha/url strict", "LoRAs add/weight/move/remove", "seed and typed settings, reserved refused", "rename keeps order, unknown kept, empty picture_prompt removed", "routing and tab order", "Meta without moved fields; read-only"], "modelTier": "standard"}
```

---

### Task 6: Picture preview

**Goal:** A collapsed "Preview" in the Picture tab shows what `choosePicturePrompt` picks for a family, a hash and an expression, and where each part came from.

**Files:**
- Create: `apps/web/src/editor/PicturePreview.tsx`
- Modify: `apps/web/src/editor/PictureTab.tsx` (render it after the engines section)
- Create: `apps/web/test/picture-preview.test.tsx`

**Acceptance Criteria:**
- [ ] Family `pony` on a card with only an `sdxl` entry shows Draw "(from engine sdxl)" and the negative from the top level "(from top level)".
- [ ] A matching hash (whole or 10+ characters) shows the seed, LoRAs and settings; a 9-character hash shows "A file is matched by 10 to 64 hexadecimal characters of its SHA-256."
- [ ] An expression `joy` shows the `happy` text; with no `picture_prompt`, Draw comes "(from appearance)"; with nothing at all, "(nothing)".
- [ ] The preview never edits the card: `workspace.canUndo(id)` stays false.

**Verify:** `pnpm vitest run apps/web/test/picture-preview.test.tsx` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests** in `apps/web/test/picture-preview.test.tsx`:

```tsx
import { describe, expect, test } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { importCard, openWorkspace, renderWithWorkspace, v4Card } from "./helpers.tsx";
import { PictureTab } from "../src/editor/PictureTab.tsx";

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const PP = {
  positive: "tall woman", negative: "blurry", emotions: { happy: "wide grin" },
  engines: { sdxl: { positive: "(tall woman:1.3)", emotions: { happy: "(wide grin:1.3)" }, model: { name: "M", sha256: SHA }, loras: [{ name: "Ponytail", weight: 0.8 }], seed: 5104, steps: 6 } },
};
async function setup(data: Record<string, unknown>) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <PictureTab id={id} />);
  const user = userEvent.setup();
  await user.click(await screen.findByText("Preview"));
  return { workspace, id, user, result: () => within(screen.getByRole("region", { name: "Chosen prompt" })) };
}

describe("Picture preview", () => {
  test("pony falls back to sdxl; the negative comes from the top level", async () => {
    const { workspace, id, user, result } = await setup({ picture_prompt: PP });
    await user.type(screen.getByRole("combobox", { name: "Model family" }), "pony");
    expect(result().getByText("(tall woman:1.3)")).toBeTruthy();
    expect(result().getByText("(from engine sdxl)")).toBeTruthy();
    expect(result().getByText("blurry")).toBeTruthy();
    expect(result().getByText("(from top level)")).toBeTruthy();
    expect(result().queryByText("Seed")).toBeNull();
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("an exact file shows its seed, LoRAs and settings; a short hash says why it matches nothing", async () => {
    const { user, result } = await setup({ picture_prompt: PP });
    const hash = screen.getByRole("textbox", { name: "Model file SHA-256" });
    await user.type(hash, SHA.slice(0, 9));
    expect(screen.getByText("A file is matched by 10 to 64 hexadecimal characters of its SHA-256.")).toBeTruthy();
    await user.type(hash, SHA.slice(9, 12).toUpperCase());
    expect(result().getByText("5104")).toBeTruthy();
    expect(result().getByText("Ponytail (0.8)")).toBeTruthy();
    expect(result().getByText("steps: 6")).toBeTruthy();
  });

  test("an expression is read as one of the eight", async () => {
    const { user, result } = await setup({ picture_prompt: PP });
    await user.type(screen.getByRole("combobox", { name: "Expression" }), "joy");
    expect(result().getByText("wide grin")).toBeTruthy();
  });

  test("appearance, then nothing", async () => {
    const { result } = await setup({ appearance: "Tall, with a scar." });
    expect(result().getByText("Tall, with a scar.")).toBeTruthy();
    expect(result().getByText("(from appearance)")).toBeTruthy();
  });

  test("nothing to draw", async () => {
    const { result } = await setup({});
    expect(result().getAllByText("(nothing)").length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run, expect failure.** `pnpm vitest run apps/web/test/picture-preview.test.tsx` → FAIL (no "Preview").

- [ ] **Step 3: Write `apps/web/src/editor/PicturePreview.tsx`:**

```tsx
import { useId, useState } from "react";
import { choosePicturePrompt, dictOf, PICTURE_FAMILIES, STANDARD_EMOTIONS, type JsonObject } from "@ccedit/core";

const HASH = /^[0-9a-f]{10,64}$/i;
/** Whether engine `engine`'s entry has its own non-empty text `key` (else the choice took it from the top level). */
const engineHas = (card: JsonObject, engine: string | null, key: string): boolean => {
  if (engine === null) return false;
  const v = dictOf(dictOf(dictOf(dictOf(card.data).picture_prompt).engines)[engine])[key];
  return typeof v === "string" && v !== "";
};

/** What an application following V4 §5.6 would draw with, for a model family, a file's hash and an expression.
 * Read-only: it never edits the card. */
export function PicturePreview({ card, engineKeys }: { card: JsonObject; engineKeys: readonly string[] }) {
  const [family, setFamily] = useState("");
  const [sha256, setSha] = useState("");
  const [emotion, setEmotion] = useState("");
  const ids = { families: useId(), emotions: useId() };
  const c = choosePicturePrompt(card, { family, sha256, emotion });
  const positiveFrom = c.source === null ? "(nothing)" : c.source === "engine" ? `(from engine ${c.engine})` : c.source === "top" ? "(from top level)" : "(from appearance)";
  const short = sha256.trim() !== "" && !HASH.test(sha256.trim());
  return (
    <details className="picture-preview">
      <summary>Preview</summary>
      <p className="hint">What an application that follows V4 §5.6 draws with: the entry for the file, else the family's (or the one it falls back to), else the top level.</p>
      <label>Model family
        <input type="text" role="combobox" aria-label="Model family" list={ids.families} value={family} onChange={(e) => setFamily(e.target.value)} />
      </label>
      <datalist id={ids.families}>{[...new Set([...PICTURE_FAMILIES.map((f) => f.key), ...engineKeys])].map((k) => <option key={k} value={k} />)}</datalist>
      <label>Model file SHA-256
        <input type="text" aria-label="Model file SHA-256" value={sha256} onChange={(e) => setSha(e.target.value)} />
      </label>
      {short && <span className="hint">A file is matched by 10 to 64 hexadecimal characters of its SHA-256.</span>}
      <label>Expression
        <input type="text" role="combobox" aria-label="Expression" list={ids.emotions} value={emotion} onChange={(e) => setEmotion(e.target.value)} />
      </label>
      <datalist id={ids.emotions}>{STANDARD_EMOTIONS.map((k) => <option key={k} value={k} />)}</datalist>
      <section aria-label="Chosen prompt">
        <dl className="facts">
          <dt>Draw</dt><dd>{c.positive !== null && <code>{c.positive}</code>} <span className="hint">{positiveFrom}</span></dd>
          <dt>Avoid</dt><dd>{c.negative !== null && <code>{c.negative}</code>} <span className="hint">{c.negative === null ? "(nothing)" : engineHas(card, c.engine, "negative") ? `(from engine ${c.engine})` : "(from top level)"}</span></dd>
          {emotion.trim() !== "" && <><dt>Expression text</dt><dd>{c.emotionText !== null ? <code>{c.emotionText}</code> : <span className="hint">(nothing)</span>}</dd></>}
          {c.exact && (
            <>
              <dt>Seed</dt><dd>{c.seed !== null ? String(c.seed) : <span className="hint">(none)</span>}</dd>
              <dt>LoRAs</dt><dd>{c.loras.length === 0 ? <span className="hint">(none)</span> : <ul>{c.loras.map((l, i) => <li key={i}>{`${typeof l.name === "string" ? l.name : "unnamed"}${typeof l.weight === "number" ? ` (${l.weight})` : ""}`}</li>)}</ul>}</dd>
              <dt>Settings</dt><dd>{Object.keys(c.settings).length === 0 ? <span className="hint">(none)</span> : <ul>{Object.entries(c.settings).map(([k, v]) => <li key={k}>{`${k}: ${JSON.stringify(v)}`}</li>)}</ul>}</dd>
            </>
          )}
        </dl>
      </section>
    </details>
  );
}
```

- [ ] **Step 4: Render it.** In `apps/web/src/editor/PictureTab.tsx`, import `PicturePreview` and add after the engines `</section>`:

```tsx
      <PicturePreview card={record.card} engineKeys={keys} />
```

- [ ] **Step 5: Run.** `pnpm vitest run apps/web/test/picture-preview.test.tsx apps/web/test/picture-tab.test.tsx` → pass. `pnpm typecheck` → clean.

- [ ] **Step 6: Commit.**

```bash
git add apps/web/src/editor/PicturePreview.tsx apps/web/src/editor/PictureTab.tsx apps/web/test/picture-preview.test.tsx
git commit -m "feat(web): preview which picture prompt an application would choose"
```

```json:metadata
{"files": ["apps/web/src/editor/PicturePreview.tsx", "apps/web/src/editor/PictureTab.tsx", "apps/web/test/picture-preview.test.tsx"], "verifyCommand": "pnpm vitest run apps/web/test/picture-preview.test.tsx", "acceptanceCriteria": ["pony->sdxl with sources", "exact match shows seed/LoRAs/settings; short hash note", "joy reads happy; appearance; nothing", "never edits the card"], "modelTier": "standard"}
```

---

### Task 7: End to end and README

**Goal:** A Playwright test builds an sdxl engine and a voice engine in the real app, exports V4 JSON and reads it back. The README describes the new tabs and rules.

**Files:**
- Create: `apps/web/e2e/picture-voice.spec.ts`
- Modify: `README.md` (the tabs paragraph near line 372, the Problems rule list near line 439)

**Acceptance Criteria:**
- [ ] In all four Playwright projects (Chromium and Firefox, static and offline builds), the exported card read back with `liftFile` is form `v4`, has no error diagnostics, and holds the sdxl engine (model, sha256, seed, LoRA, `steps: 6`) and the voice engine `kokoro` with `voice_id`.
- [ ] The README names the Picture and Voice tabs and the four rules.
- [ ] `pnpm release-check` passes.

**Verify:** `pnpm release-check` → exit 0

**Steps:**

- [ ] **Step 1: Write `apps/web/e2e/picture-voice.spec.ts`:**

```ts
import { liftFile, validate, type JsonObject } from "../../../packages/core/src/index.ts";
import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const card = {
  spec: "chara_card_v4", spec_version: "4.0",
  data: {
    name: "E2E Picture", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "", mes_example: "",
    system_prompt: "", post_history_instructions: "", first_mes: "Hi.", alternate_greetings: [], group_only_greetings: [], creator_notes: "", extensions: {},
  },
};

async function enter(page: import("@playwright/test").Page, name: string, text: string) {
  const box = page.getByRole("textbox", { name, exact: true });
  await box.fill(text);
  await box.press("Enter");
}

test("an sdxl engine and a speech engine survive export and read-back", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "e2e-picture.json", mimeType: "application/json", buffer: json(card) }], ["E2E Picture"]);

  await openCard(page, "E2E Picture", "Picture");
  await page.getByLabel("Add engine").selectOption("sdxl");
  await enter(page, "sdxl model name", "Example Photo XL");
  await enter(page, "sdxl model sha256", SHA);
  const seed = page.getByRole("spinbutton", { name: "sdxl seed" });
  await seed.fill("5104");
  await seed.press("Enter");
  await page.getByRole("button", { name: "Add LoRA to sdxl" }).click();
  await enter(page, "sdxl LoRA 1 name", "Ponytail");
  await page.getByRole("button", { name: "Add setting to sdxl settings" }).click();
  await enter(page, "sdxl settings: name 1", "steps");
  await enter(page, "sdxl settings: steps", "6");

  await page.getByRole("tab", { name: "Voice", exact: true }).click();
  await page.getByRole("button", { name: "Add engine" }).click();
  await enter(page, "Key of engine engine", "kokoro");
  await page.getByRole("button", { name: "Add setting to kokoro settings" }).click();
  await enter(page, "kokoro settings: name 1", "voice_id");
  await enter(page, "kokoro settings: voice_id", "af_sarah");

  await cardList(page).getByText("E2E Picture", { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("JSON", { exact: true }).check();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);

  const lifted = liftFile(file.bytes, file.name);
  expect(lifted.report.form).toBe("v4");
  expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  const data = lifted.doc.data as JsonObject;
  expect((data.picture_prompt as JsonObject).engines).toEqual({
    sdxl: { model: { name: "Example Photo XL", sha256: SHA }, seed: 5104, loras: [{ name: "Ponytail" }], steps: 6 },
  });
  expect(data.voice).toEqual({ engines: { kokoro: { voice_id: "af_sarah" } } });
  expect(errors).toEqual([]);
});
```

  If JSON is not the dialog's default target for V4, check `editor.spec.ts`'s `exportOne` and copy the same target choice; the test asserts form `v4`.

- [ ] **Step 2: Run it.** `pnpm build:web && pnpm build:offline && pnpm exec playwright test apps/web/e2e/picture-voice.spec.ts` → 4 passed (two browsers × two builds).

- [ ] **Step 3: README.** Replace the tabs sentence's Meta part. It currently reads "**Meta & rating** (rating, content warnings, license, point of view, voice, appearance, and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**." Make it:

```markdown
**Meta & rating** (rating, content warnings, license, point of view, narration, and the kept originals under
`extensions.ccedit`), **Picture** (appearance; the picture prompt for any model, with an expression text for each of
the eight expressions; an entry per family of picture models, Appendix G, with its own prompts, model file, LoRAs,
seed and settings; and a preview of which prompt an application would choose for a family, a file's hash and an
expression), **Voice** (the voice in words, and each speech engine's own settings), **Raw JSON** and **Original**.
```

  In the Problems list, after the `remote-image-link` item, add:

```markdown
weights, quality tags or LoRA tags in the picture prompt meant for any model (`picture-top-level-syntax`), engine
keys that aren't lowercase or name a file (`picture-engine-key`), expression names outside the eight
(`expression-name`), LoRAs with a weight but no file named (`lora-without-file`), all advice only,
```

- [ ] **Step 4: Full check.** `pnpm release-check` → exit 0. Fix any failure in the code it points at, not in the test.

- [ ] **Step 5: Commit.**

```bash
git add apps/web/e2e/picture-voice.spec.ts README.md
git commit -m "test(web): picture and voice engines survive export end to end; README names the new tabs and rules"
```

```json:metadata
{"files": ["apps/web/e2e/picture-voice.spec.ts", "README.md"], "verifyCommand": "pnpm release-check", "acceptanceCriteria": ["e2e passes in 4 projects with values intact after export and liftFile", "README names Picture/Voice tabs and four rules", "release-check exits 0"], "modelTier": "standard"}
```
