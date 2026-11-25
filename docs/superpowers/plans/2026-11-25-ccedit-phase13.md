# Phase 13: AICC Card Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit imports aicharactercards.com ("AICC") PNG cards, whose `ccv3`/`chara` chunks hold an `aicc_card` 1.0 document, as V4 cards.

**Architecture:** A new source form `aicc-card`, detected by `spec: "aicc_card"`, gets one first lift step (`packages/core/src/lift/aicc.ts`, registered in `FIRST_STEPS` in `lift.ts`) that returns the V3-shaped card the existing steps upgrade, exactly as phase 7 did for Voxta. Without an embedded original the step converts AICC's fields (§3 of the spec); with one it returns the embedded V2/V3 card and records a judgement for each field AICC's copy changes in substance (§4).

**Tech Stack:** TypeScript 7 (strip-types, `.ts` imports), Node ≥ 26, vitest, Playwright, pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-11-25-ccedit-phase13-aicc-design.md` (read §2–§7 before any task). Pattern: `docs/superpowers/specs/2026-11-23-ccedit-phase7-design.md` §2.3 and `packages/core/src/lift/voxta.ts`.

## Global Constraints

- Nothing is lost silently: every key of the AICC document reaches the V4 card, `extensions.aicc`, or a recorded `loss` kept under `extensions.ccedit.original` (main spec §11). Unknown keys are kept, never dropped.
- `extensions.aicc` layout: top-level AICC keys other than `spec` and `data` at `extensions.aicc.<key>` (`id`, `aicc_id`, `aicc_version`, `org`, `imported_from` without `original`, `spec_version`, unknown keys); `data`'s unmapped keys at `extensions.aicc.data.<path below data>`. `extensions.aicc.data` and `extensions.aicc.data.metadata` are ALWAYS objects (judgement alternatives `add` into them).
- Core purity: no `node:` imports, no network, no Date.now in `packages/core/src` (`packages/core/test/purity.test.ts` enforces).
- Change records: the step name is `aicc` for the read/version/fallback/lorebook changes and `aicc.fold` / `aicc.differs` for judgements; `specRef` is `"phase 13 §3"` or `"phase 13 §4"`. Judgement paths and alternative patch paths are V4 pointers (`/data/<field>`).
- Exact message strings (tests assert them):
  - `Read as an AICC card` / `Read as an AICC card; built from the V2/V3 card it embeds`
  - `AICC's background history was added to the description.` (alternative label `Keep it in extensions.aicc only`)
  - `AICC's behaviour rules and speech style were added to the personality.` (alternative label `Keep them in extensions.aicc only`)
  - `AICC's display name was read as the nickname.` (alternative label `Keep it in extensions.aicc only`)
  - `AICC's copy of <field> differs from the original it embeds.` (alternative label `Use AICC's copy`)
  - `AICC's copy of the lorebook differs from the original it embeds; it is kept in extensions.aicc.data.world.`
  - `The original card AICC embeds couldn't be read; built from AICC's copy instead.`
  - `AICC spec_version "<v>" isn't 1.x; read as 1.0.`
  - `This AICC file has no card data.` (ReadError code `no-card`)
- Fold texts (exact): background → description + `"\n\n"` + background (background alone when description is empty). Personality fold → core, then (when rules non-empty) `"\n\nBehaviour rules:\n"` + rules joined as `"- " + rule` lines with `"\n"`, then (when any speech part non-empty) `"\n\nSpeech style:\n"` + lines `- Tone: …`, `- Verbosity: …`, `- Format: …` for each non-empty part, then one `- <pattern>` line per pattern; when core is empty the leading `"\n\n"` of the first block is dropped.
- Commits: conventional style as in `git log` (`feat(core): …`, `test: …`, `docs: …`); no Co-Authored-By, Claude, or "Generated with" lines.
- Never touch `.claude/worktrees/phase12` or the main checkout; work only in this worktree.

**User decisions (already made):**
- 2026-11-25: when an embedded original is present, build from it and raise a judgement for each field AICC's copy changes in substance.
- 2026-11-25: without an original, fold background, rules and speech style into the text fields as judgements whose alternative keeps them in `extensions.aicc` only.
- 2026-11-25: AICC is read only; no AICC export. The 22 real files stay out of the repo.

---

### Task 1: The `aicc-card` form, detection, and the plain conversion

**Goal:** `detect()` reports `aicc-card`, and an AICC document with no original lifts to a V4 card with every §3 mapping except the folds.

**Files:**
- Modify: `packages/core/src/model.ts:4-5` (SourceForm union)
- Modify: `packages/core/src/detect.ts` (spec switch)
- Create: `packages/core/src/lift/aicc.ts`
- Modify: `packages/core/src/lift/lift.ts` (import + `FIRST_STEPS` entry)
- Create: `packages/core/test/helpers/aicc-docs.ts` (shared test documents)
- Create: `packages/core/test/aicc.test.ts`
- Modify: `packages/core/test/detect.test.ts` (new case)

**Acceptance Criteria:**
- [ ] `detect({spec:"aicc_card", spec_version:"1.0", data:{…}})` → `{kind:"card", form:"aicc-card", specVersion:[1,0]}`; `data` missing or not an object → `ReadError("no-card", "This AICC file has no card data.")`; every existing form still detects as before.
- [ ] Each §3 table row without a judgement maps as the spec says (name, description, appearance, personality.core, scenario, greetings, group greetings, examples with `<START>`, system/post-history prompts, depth prompt with text, worldbook, creator, notes, version, tags).
- [ ] An empty depth-prompt text goes to `extensions.aicc.data.prompts.depth_prompt`; every unmapped key lands in `extensions.aicc` per the Global Constraints layout.
- [ ] The first change is `{step:"aicc", kind:"mechanical", path:"", message:"Read as an AICC card"}`; a `spec_version` other than 1.x adds the `info` change.
- [ ] Wrong-typed values (e.g. `greetings: "hi"`) are read as absent with a `loss` change and kept via `keepOriginal`.

**Verify:** `npx vitest run packages/core/test/aicc.test.ts packages/core/test/detect.test.ts` → all pass; `pnpm typecheck` → exit 0.

**Steps:**

- [ ] **Step 1: Shared test documents.** Create `packages/core/test/helpers/aicc-docs.ts` exporting builders used by every later task. Invented text only.

```ts
import type { JsonObject } from "../../src/json.ts";

/** An AICC 1.0 document shaped like the real files (spec §2), every field present. Override any part. */
export function aiccDoc(data: JsonObject = {}, top: JsonObject = {}): JsonObject {
  return {
    spec: "aicc_card", spec_version: "1.0", id: "c0ffee00-0000-4000-8000-000000000001",
    data: {
      name: "Wren Calder", general_description: "{{char}} keeps the lighthouse at Gull Point.",
      appearance: "", background_history: "", world_setting_context: "{{user}} arrives by the last ferry.",
      personality: { core: "Dry, patient, curious.", behavior_rules: [], speech_style: { tone: "", verbosity: "", format: "", patterns: [] } },
      dialogue: { greetings: ["*The lamp turns.* You're late."], dialogue_examples: [], group_only_greetings: [] },
      prompts: { system_prompt: "", post_history_instructions: "", depth_prompt: { text: "", depth: 4, role: "system" } },
      world: { worldbook_name: "", worldbook_entries: [] },
      metadata: { card_format: "AICC-Chat", char_ui_name: "", creator: "tester", notes: "Made for tests.", version: "1.0", tags: ["Original"] },
      ...data,
    },
    aicc_id: "c0ffee00-0000-4000-8000-000000000002", aicc_version: { id: 7, number: 1 },
    ...top,
  };
}

/** A V2 lorebook entry as AICC writes them. */
export const aiccEntry = (id: number, keys: string[], content: string, position = "before_char"): JsonObject => ({
  id, keys, secondary_keys: [], content, comment: "", enabled: true, constant: false, selective: false,
  insertion_order: 100, position, use_regex: false, extensions: {},
});
```

- [ ] **Step 2: Failing tests.** In `packages/core/test/detect.test.ts` add the detection cases from the acceptance criteria (copy the file's existing assertion style). Create `packages/core/test/aicc.test.ts` with `liftJson` (from `../src/lift/lift.ts`) tests, one `test` per mapping row. Example shape:

```ts
import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { aiccDoc, aiccEntry } from "./helpers/aicc-docs.ts";

const data = (doc: object) => liftJson(doc).doc.data as Record<string, unknown>;

describe("AICC, no original (phase 13 §3)", () => {
  test("is read as an AICC card", () => {
    const { report } = liftJson(aiccDoc());
    expect(report.form).toBe("aicc-card");
    expect(report.changes[0]).toMatchObject({ step: "aicc", kind: "mechanical", path: "", message: "Read as an AICC card" });
  });
  test("greetings split into first_mes and alternate_greetings", () => {
    const d = data(aiccDoc({ dialogue: { greetings: ["one", "two", "three"], dialogue_examples: [], group_only_greetings: ["g"] } }));
    expect(d.first_mes).toBe("one");
    expect(d.alternate_greetings).toEqual(["two", "three"]);
    expect(d.group_only_greetings).toEqual(["g"]);
  });
  test("examples become mes_example blocks", () => {
    const d = data(aiccDoc({ dialogue: { greetings: ["hi"], dialogue_examples: ["{{char}}: a", "{{char}}: b"], group_only_greetings: [] } }));
    expect(d.mes_example).toBe("<START>\n{{char}}: a\n<START>\n{{char}}: b");
  });
  test("a depth prompt with text maps; an empty one is kept in extensions.aicc", () => {
    expect(data(aiccDoc({ prompts: { system_prompt: "", post_history_instructions: "", depth_prompt: { text: "Stay in character.", depth: 2, role: "system" } } })).depth_prompt)
      .toEqual({ prompt: "Stay in character.", depth: 2, role: "system" });
    const ext = (data(aiccDoc()).extensions as any).aicc;
    expect(ext.data.prompts.depth_prompt).toEqual({ text: "", depth: 4, role: "system" });
  });
  test("worldbook entries become the character book", () => {
    const d = data(aiccDoc({ world: { worldbook_name: "Gull Point", worldbook_entries: [aiccEntry(0, ["lamp"], "The lamp is old.")] } }));
    expect((d.character_book as any).name).toBe("Gull Point");
    expect((d.character_book as any).entries[0].content).toBe("The lamp is old.");
  });
  test("unmapped keys are kept in extensions.aicc", () => {
    const ext = (data(aiccDoc({}, { org: { tags: ["x"] } })).extensions as any).aicc;
    expect(ext).toMatchObject({ id: "c0ffee00-0000-4000-8000-000000000001", aicc_id: "c0ffee00-0000-4000-8000-000000000002",
      aicc_version: { id: 7, number: 1 }, org: { tags: ["x"] }, spec_version: "1.0", data: { metadata: { card_format: "AICC-Chat" } } });
  });
  // …one test each for: name, description, appearance, personality.core, scenario, system_prompt,
  // post_history_instructions, creator, creator_notes, character_version, tags; spec_version "2.0" info change;
  // a wrong-typed value (greetings: "hi") → loss change + extensions.ccedit.original.
});
```

Run: `npx vitest run packages/core/test/aicc.test.ts packages/core/test/detect.test.ts` → FAIL (form unknown).

- [ ] **Step 3: Form and detection.** In `model.ts` add `| "aicc-card"` to `SourceForm`. In `detect.ts` add before `default:`:

```ts
    case "aicc_card":
      // Phase 13 §5: aicharactercards.com's own format. Its data is required: there is nothing else to read.
      if (!isObject(json.data)) throw new ReadError("no-card", "This AICC file has no card data.");
      return { kind: "card", form: "aicc-card", specVersion: version };
```

- [ ] **Step 4: The converter.** Create `packages/core/src/lift/aicc.ts`. Read `packages/core/src/lift/voxta.ts` first and follow its patterns for typed reads, `loss` changes and `keepOriginal` (wrong-typed values). Export:

```ts
/** An AICC 1.0 document (phase 13 §2) as the V3 card the later lift steps upgrade (§3). (In Task 1 the background,
 * rules, speech style and display name stay in extensions.aicc; Task 2 adds their folds.) */
export function aiccCardAsV3(json: JsonObject, rec: Recorder): JsonObject
```

It builds `{ spec: "chara_card_v3", spec_version: "3.0", data }` where `data` holds the §3 mappings, `data.extensions.depth_prompt` for a depth prompt with text, and `data.extensions.aicc` per the Global Constraints layout (`data.appearance` is written directly into the V3 data as the Voxta step does). For this task `background_history`, `behavior_rules`, `speech_style` and `char_ui_name` all go to `extensions.aicc.data` at their own paths. Record, in order: the `Read as an AICC card` mechanical change (path `""`), then the version `info` change when `parseVersion(json.spec_version)` is not `[1, n]`, then the mechanical change for examples (`step:"aicc", path:"/data/mes_example", message:"AICC's dialogue examples were joined with <START> markers."`) when there is at least one example.

Register in `lift.ts`:

```ts
import { aiccCardAsV3 } from "./aicc.ts";
// …in FIRST_STEPS:
  // An AICC card is first read as the V3 card it describes (phase 13 §3–§4).
  "aicc-card": (json, rec) => ({ read: aiccCardAsV3(json, rec), form: "v3" }),
```

- [ ] **Step 5: Pass.** Run the Verify command; then `npx vitest run packages/core` once (the whole core suite must stay green; `forms.test.ts` or similar may enumerate SourceForm — add `aicc-card` where it lists forms).

- [ ] **Step 6: Commit.** `git add -A packages/core && git commit -m "feat(core): read AICC cards (phase 13 §3, plain mappings)"`

```json:metadata
{"files": ["packages/core/src/model.ts", "packages/core/src/detect.ts", "packages/core/src/lift/aicc.ts", "packages/core/src/lift/lift.ts", "packages/core/test/helpers/aicc-docs.ts", "packages/core/test/aicc.test.ts", "packages/core/test/detect.test.ts"], "verifyCommand": "npx vitest run packages/core/test/aicc.test.ts packages/core/test/detect.test.ts && pnpm typecheck", "acceptanceCriteria": ["detect reports aicc-card; missing data refused; existing forms unchanged", "every non-judgement §3 row maps", "unmapped keys in extensions.aicc per layout", "read change first; version info change", "wrong-typed values: loss + keepOriginal"], "modelTier": "standard"}
```

### Task 2: The folds as judgements

**Goal:** Background, behaviour rules + speech style, and the display name fold into the card as three judgements whose rejection moves them back to `extensions.aicc`.

**Files:**
- Modify: `packages/core/src/lift/aicc.ts`
- Modify: `packages/core/test/aicc.test.ts`

**Acceptance Criteria:**
- [ ] Non-empty `background_history` → description fold text (Global Constraints) and one `aicc.fold` judgement at `/data/description`, `before` = description without it, `after` = with it; rejecting (`applyDecisions` from `packages/core/src/decisions.ts`, or `applyPatch` of `alternatives[0].apply`) restores the description and adds `extensions.aicc.data.background_history`.
- [ ] Non-empty rules or any non-empty speech part → ONE `aicc.fold` judgement at `/data/personality` with the exact fold text; rejecting restores `core` and adds `extensions.aicc.data.personality = {behavior_rules, speech_style}` (the source values).
- [ ] Non-empty `char_ui_name` → `data.nickname` and one `aicc.fold` judgement at `/data/nickname`; rejecting removes the nickname and adds `extensions.aicc.data.metadata.char_ui_name`.
- [ ] Empty parts fold nothing, record nothing, and are kept at their own path in `extensions.aicc.data`.
- [ ] Accepted folds do NOT also copy the folded value into `extensions.aicc` (no duplication).

**Verify:** `npx vitest run packages/core/test/aicc.test.ts packages/core/test/decisions.test.ts` → all pass.

**Steps:**

- [ ] **Step 1: Failing tests.** Add a `describe("AICC folds (phase 13 §3)")` block. Find how existing tests apply a rejection (`grep -n "reject" packages/core/test/decisions.test.ts` and `packages/core/test/helpers/judgements.ts`) and use the same helper. Required cases:

```ts
test("background history folds into the description, as a judgement", () => {
  const { doc, report } = liftJson(aiccDoc({ background_history: "Raised on the ferry." }));
  expect((doc.data as any).description).toBe("{{char}} keeps the lighthouse at Gull Point.\n\nRaised on the ferry.");
  const j = report.changes.find((c) => c.step === "aicc.fold" && c.path === "/data/description")!;
  expect(j).toMatchObject({ kind: "judgement", message: "AICC's background history was added to the description." });
  expect(j.alternatives![0]!.label).toBe("Keep it in extensions.aicc only");
  // reject → description restored, value kept (use the repo's reject helper here)
});
test("rules and speech style fold into the personality as one judgement", () => {
  const { doc, report } = liftJson(aiccDoc({ personality: { core: "Dry.", behavior_rules: ["Never lies."],
    speech_style: { tone: "wry", verbosity: "", format: "", patterns: ["Answers with a question."] } } }));
  expect((doc.data as any).personality).toBe("Dry.\n\nBehaviour rules:\n- Never lies.\n\nSpeech style:\n- Tone: wry\n- Answers with a question.");
  expect(report.changes.filter((c) => c.step === "aicc.fold" && c.path === "/data/personality")).toHaveLength(1);
});
// plus: empty core (no leading blank line); char_ui_name → nickname + reject; all-empty → no aicc.fold changes;
// accepted fold leaves no copy in extensions.aicc.data.
```

Run: FAIL.

- [ ] **Step 2: Implement** in `aiccCardAsV3`: build each fold's text with a small pure helper (`foldPersonality(core, rules, speech): string | undefined` returning undefined when nothing to fold), write it, and `rec.add({ step: "aicc.fold", kind: "judgement", path, before, after, specRef: "phase 13 §3", message, alternatives: [{ label, apply }] })` where `apply` uses `setOrRemove` / `{op:"add", …}` ops from `packages/core/src/patch.ts`, targeting the Global Constraints paths. Known limit (accepted): a later macro tidy of the folded field is undone by rejecting its fold, as for the other first-step readings.

- [ ] **Step 3: Pass.** Run Verify, then `npx vitest run packages/core` once.

- [ ] **Step 4: Commit.** `git commit -am "feat(core): AICC folds as judgements (phase 13 §3)"`

```json:metadata
{"files": ["packages/core/src/lift/aicc.ts", "packages/core/test/aicc.test.ts"], "verifyCommand": "npx vitest run packages/core/test/aicc.test.ts packages/core/test/decisions.test.ts", "acceptanceCriteria": ["background fold judgement + reject", "one personality fold judgement + reject", "nickname judgement + reject", "empty parts: no fold, kept", "no duplication on accept"], "modelTier": "standard"}
```

### Task 3: Cards that embed their original

**Goal:** An AICC document with a readable V2/V3 `imported_from.original` lifts from that original, with a judgement per field AICC's copy changes in substance, and falls back to Tasks 1–2 otherwise.

**Files:**
- Modify: `packages/core/src/lift/aicc.ts`
- Create: `packages/core/src/lift/aicc-compare.ts` (normalisations and comparison, pure)
- Modify: `packages/core/src/lift/lift.ts` (the `aicc-card` entry returns the original's form)
- Modify: `packages/core/test/helpers/aicc-docs.ts` (add `withOriginal`)
- Create: `packages/core/test/aicc-original.test.ts`

**Acceptance Criteria:**
- [ ] With a V3 original that AICC copied faithfully (only §2's differences: rewritten upload line, split examples, entry `position` `after_char`→`before_char`, `name`→`comment`, renumbered ids): the V4 card equals `liftJson(original)`'s card plus `extensions.aicc`, the first change is `Read as an AICC card; built from the V2/V3 card it embeds`, and there are NO `aicc.differs` judgements and NO lorebook info change; the entry keeps `after_char` (V4 position as the ordinary lift gives it).
- [ ] With the same original plus a changed `general_description` and an extra greeting in AICC's copy: exactly two `aicc.differs` judgements, at `/data/description` and `/data/first_mes`; rejecting the second sets both `first_mes` and `alternate_greetings` to AICC's.
- [ ] A non-empty AICC `background_history` with an original → the description judgement's alternative is AICC's description with the fold.
- [ ] Lorebook entries differing in keys/secondary_keys/content → one `info` change with the exact lorebook message; no judgement.
- [ ] `extensions.aicc` holds the AICC document minus `imported_from.original` (so `extensions.aicc.imported_from` = `{format, source}`).
- [ ] `imported_from.original` a string, or a V1 card, or a document `detect()` refuses → §3 conversion, `info` change with the exact fallback message, original kept at `extensions.aicc.imported_from.original`.

**Verify:** `npx vitest run packages/core/test/aicc-original.test.ts packages/core/test/aicc.test.ts` → all pass.

**Steps:**

- [ ] **Step 1: Test documents.** Add to `aicc-docs.ts`:

```ts
/** A V3 card as an original, and the AICC document AICC makes from it (spec §2's own differences only). */
export function withOriginal(): { original: JsonObject; aicc: JsonObject } {
  const original: JsonObject = { spec: "chara_card_v3", spec_version: "3.0", data: {
    name: "Wren Calder", description: "{{char}} keeps the lighthouse at Gull Point.", personality: "Dry, patient, curious.",
    scenario: "{{user}} arrives by the last ferry.", first_mes: "*The lamp turns.* You're late.", alternate_greetings: [],
    mes_example: "<START>\n{{char}}: a\n<START>\n{{char}}: b", creator_notes: "Made for tests.\nThis card was uploaded to https://aicharactercards.com, please come back and rate the card if you enjoy it to help other users find the card.",
    system_prompt: "", post_history_instructions: "", tags: ["Original"], creator: "tester", character_version: "1.0",
    group_only_greetings: [], extensions: { depth_prompt: { prompt: "", depth: 4, role: "system" } },
    character_book: { name: "Gull Point", entries: [{ id: 1, name: "Lamp", keys: ["lamp"], secondary_keys: [], content: "The lamp is old.",
      comment: "", enabled: true, constant: false, selective: false, insertion_order: 100, position: "after_char", priority: 100, extensions: {} }] } } };
  const aicc = aiccDoc({
    dialogue: { greetings: ["*The lamp turns.* You're late."], dialogue_examples: ["{{char}}: a", "{{char}}: b"], group_only_greetings: [] },
    world: { worldbook_name: "Gull Point", worldbook_entries: [{ ...aiccEntry(0, ["lamp"], "The lamp is old."), comment: "Lamp" }] },
    metadata: { card_format: "AICC-Chat", char_ui_name: "", creator: "tester", notes: "Made for tests.\n\nThis character was uploaded to aicharactercards.com", version: "1.0", tags: ["Original"] },
  }, { imported_from: { format: "chara_card_v3", source: "json", original } });
  return { original, aicc };
}
```

- [ ] **Step 2: Failing tests** in `aicc-original.test.ts`, one per acceptance criterion, using `withOriginal()` and modifying a clone for the edited/broken cases (`structuredClone`). Compare the faithful case's card with `liftJson(original).doc` after deleting `data.extensions.aicc` from the AICC result. Run: FAIL.

- [ ] **Step 3: Comparison module.** `aicc-compare.ts` exports pure functions (no Recorder):

```ts
/** Creator notes without AICC's upload line (§4): lines containing aicharactercards.com removed, blank runs collapsed, trimmed. */
export function notesForCompare(text: string): string
/** mes_example as AICC's list: split at <START> (any case), markers removed, parts trimmed, empties dropped. */
export function examplesForCompare(text: string): string[]
/** Lorebook entries by keys, secondary_keys and content only, in order. */
export function entriesForCompare(entries: readonly unknown[]): { keys: string[]; secondary: string[]; content: string }[]
/** The V3 fields (data-level names) whose values differ after §4's normalisations; greetings compared as one list.
 * `book` true when the lorebook entries differ. */
export function differingFields(original: JsonObject, aiccRead: JsonObject): { fields: string[]; book: boolean }
```

Fields compared (V3 data names): `name`, `description`, `appearance`, `personality`, `scenario`, `greetings` (pseudo-field: `[first_mes, ...alternate_greetings]` without empties), `group_only_greetings`, `mes_example` (as `examplesForCompare` vs. the AICC list), `system_prompt`, `post_history_instructions`, `creator`, `creator_notes` (via `notesForCompare`), `character_version`, `tags` (as sets), `nickname`, `depth_prompt` (`extensions.depth_prompt.prompt` vs. AICC text; depth/role only when the text is non-empty). Strings compared trimmed; a field absent on one side equals `""`/`[]`.

- [ ] **Step 4: The original path.** Change the `FIRST_STEPS` entry to let the step choose the form:

```ts
  "aicc-card": (json, rec) => aiccFirstStep(json, rec),
```

and export from `aicc.ts`:

```ts
/** Phase 13 §4: a readable V2/V3 original is lifted as itself (its own form), with a judgement per field AICC's copy
 * changes; otherwise the AICC document is converted (§3). */
export function aiccFirstStep(json: JsonObject, rec: Recorder): { read: JsonObject; form: SourceForm }
```

Inside: take `imported_from.original`; if an object, `try { detect(original) }` (catch `ReadError` → fallback); accept only kind `card` with form `v2`, `v3`, `v3+3.1`, `v2-labelled+3.1`. Then: clone the original; run `aiccCardAsV3(json, new Recorder())` (scratch recorder, its changes discarded) to get AICC's reading; record the `Read as … it embeds` mechanical change; for each differing field record `{ step: "aicc.differs", kind: "judgement", path: "/data/<v4 field>", before: original's value, after: original's value, specRef: "phase 13 §4", message: "AICC's copy of <field> differs from the original it embeds.", alternatives: [{ label: "Use AICC's copy", apply: [...] }] }` — `greetings` → path `/data/first_mes`, ops set `first_mes` and `alternate_greetings`; `depth_prompt` → `/data/depth_prompt`; others → `/data/<name>`. Lorebook difference → the `info` change. Put the AICC document minus `imported_from.original` into the clone's `data.extensions.aicc` (create `data.extensions` if absent). Return `{ read: clone, form: detectedOriginal.form }`. Fallback: `aiccCardAsV3` with the fallback `info` change and the original kept at `extensions.aicc.imported_from.original`, form `v3`.

- [ ] **Step 5: Pass.** Run Verify, then `npx vitest run packages/core` once.

- [ ] **Step 6: Commit.** `git add -A packages/core && git commit -m "feat(core): AICC cards that embed their original (phase 13 §4)"`

```json:metadata
{"files": ["packages/core/src/lift/aicc.ts", "packages/core/src/lift/aicc-compare.ts", "packages/core/src/lift/lift.ts", "packages/core/test/helpers/aicc-docs.ts", "packages/core/test/aicc-original.test.ts"], "verifyCommand": "npx vitest run packages/core/test/aicc-original.test.ts packages/core/test/aicc.test.ts", "acceptanceCriteria": ["faithful copy: card from original, no differs judgements, after_char kept", "edited copy: exactly two judgements, greetings alternative sets both", "fold in alternative", "lorebook diff is info", "extensions.aicc without original", "fallback for string/V1/refused original"], "modelTier": "frontier"}
```

### Task 4: PNG fixtures, cross-check entries, CLI, and the key-coverage property

**Goal:** Four committed `.aicc.png` fixtures built by a generator, registered with the suites that enumerate `fixtures/apps`, exercised by the CLI, and a property test that no AICC key is lost.

**Files:**
- Create: `packages/core/test/helpers/aicc-fixtures.ts` (generator; runnable with `node`)
- Create: `fixtures/apps/aicc/no-original.aicc.png`, `original-unchanged.aicc.png`, `original-edited.aicc.png`, `original-broken.aicc.png`
- Create: `packages/core/test/aicc-fixtures.test.ts`
- Modify: `packages/core/test/cross-check-known.ts` (entries for the four fixtures)
- Modify: `packages/core/test/derived.test.ts` (fingerprint pins, if its table must list every `fixtures/apps` file)
- Create: `packages/cli/test/aicc.test.ts`

**Acceptance Criteria:**
- [ ] `node packages/core/test/helpers/aicc-fixtures.ts` rewrites the four PNGs; a test asserts the committed files equal the generated bytes.
- [ ] Each PNG has identical `ccv3` and `chara` chunks (base64 AICC JSON, via `cardChunk` from `helpers/png.ts`) plus `aicc_id` and `aicc-site-id` text chunks, as the real files do.
- [ ] `no-original` has every §3 field non-empty (rules, speech style, background, `char_ui_name`, a depth prompt with text, a two-entry worldbook); `original-unchanged` = `withOriginal().aicc`; `original-edited` adds the two Task 3 edits; `original-broken` has `imported_from.original: "missing"`.
- [ ] Property (fast-check, as other `*-property`/`fc.` tests in `packages/core/test` do): for generated AICC documents, every leaf key path of the input appears in the V4 card or under `extensions.aicc` / `extensions.ccedit.original` — the spec §7 property.
- [ ] `npx vitest run packages/core` passes in full, including `cross-check.test.ts` and `derived.test.ts` with the new fixtures.
- [ ] CLI: `ccedit inspect` on each fixture prints `form       aicc-card`; `ccedit upgrade` on `original-edited.aicc.png` writes a V4 card and exits 0; `ccedit validate` of the output passes.

**Verify:** `npx vitest run packages/core packages/cli` → all pass.

**Steps:**

- [ ] **Step 1: Generator.** Model `aicc-fixtures.ts` on `packages/core/test/helpers/voxta-fixtures.ts` (header comment, `import.meta.main`-style "run me to rewrite" block, `mkdirSync`/`writeFileSync` only when run directly, an exported `aiccFixtures(): Record<string, Uint8Array>`). Use `makePng` and `cardChunk` from `./png.ts` and `textChunk` from `../../src/container/png.ts` for `aicc_id` / `aicc-site-id`. Build documents from `aiccDoc` / `withOriginal`. Run it once to write the files.

- [ ] **Step 2: Tests.** `aicc-fixtures.test.ts`: committed bytes equal generated; `liftFile` (find it in `packages/core/src/lift/file.ts`) on each gives form `aicc-card` and the expected first change message; the property test.

- [ ] **Step 3: Suites that enumerate fixtures.** Run `npx vitest run packages/core/test/cross-check.test.ts packages/core/test/derived.test.ts`. For each new fixture the reference refuses or reads differently, add a `cross-check-known.ts` entry in the existing style: `{ input: "fixtures/apps/aicc/<name>", aspect: "read", row: "ccedit extra", reason: "[§1.2 ccedit-only format] ccedit reads an AICC card (spec aicc_card); the reference finds no card", pointer: "/card" }` — use the pointer/aspect the failure reports. If `derived.test.ts` needs fingerprints, pin the values it prints, after checking the lifted cards are right.

- [ ] **Step 4: CLI.** `packages/cli/test/aicc.test.ts` following `packages/cli/test/agnai.test.ts` (its helpers for running the CLI and temp dirs): the three CLI criteria.

- [ ] **Step 5: Pass and commit.** Run Verify. `git add -A fixtures/apps/aicc packages && git commit -m "test: AICC fixtures, cross-check entries, CLI and key-coverage property (phase 13 §7)"`

```json:metadata
{"files": ["packages/core/test/helpers/aicc-fixtures.ts", "fixtures/apps/aicc/no-original.aicc.png", "fixtures/apps/aicc/original-unchanged.aicc.png", "fixtures/apps/aicc/original-edited.aicc.png", "fixtures/apps/aicc/original-broken.aicc.png", "packages/core/test/aicc-fixtures.test.ts", "packages/core/test/cross-check-known.ts", "packages/core/test/derived.test.ts", "packages/cli/test/aicc.test.ts"], "verifyCommand": "npx vitest run packages/core packages/cli", "acceptanceCriteria": ["generator rewrites fixtures; bytes pinned", "chunks as real files", "fixture contents as specified", "key-coverage property", "full core suite passes", "CLI inspect/upgrade/validate"], "modelTier": "standard"}
```

### Task 5: Playwright, README, main spec entry, local check, final verification

**Goal:** The web app imports AICC fixtures end to end, the docs say AICC is supported, and a local script proves the owner's real files import.

**Files:**
- Create: `apps/web/e2e/phase13.spec.ts`
- Create: `tools/check-aicc.mjs`
- Modify: `README.md` (Imports from other apps)
- Modify: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 Phasing: phase 13 entry)

**Acceptance Criteria:**
- [ ] Playwright (both browsers, both builds, network guard — as `apps/web/e2e/phase7.spec.ts`): importing `no-original.aicc.png` and `original-edited.aicc.png` lists both cards with form `aicc-card → V4`; opening the second shows its two judgements in the Review panel.
- [ ] `node tools/check-aicc.mjs <folder>` runs the built CLI's `upgrade` over every `*.aicc.png` in the folder into a temp dir, prints one line per file (`ok` or the error) and a total, and exits non-zero if any failed. It is not run by any test or CI step.
- [ ] README "Imports from other apps" gains an **AICC** bullet (what is read, embedded originals and judgements, `extensions.aicc`, read-only) and the intro's app list mentions AICC.
- [ ] Main spec §13 has a phase 13 entry in the style of the others, naming `2026-11-25-ccedit-phase13-aicc-design.md`.
- [ ] `pnpm release-check` passes.

**Verify:** `pnpm release-check` → exit 0; then (controller, outside the repo's tests) `pnpm build && node tools/check-aicc.mjs ~/Downloads/Chub/characters` → `22 ok, 0 failed`.

**Steps:**

- [ ] **Step 1: Playwright.** Copy `phase7.spec.ts`'s structure (its `fixture()` helper, `importFiles`, `cardList`, `watchErrors`). For the Review-panel check, find how an existing e2e test opens a card and reads the Review tab (`grep -rn "Review" apps/web/e2e/*.ts`).
- [ ] **Step 2: Local check script.** `tools/check-aicc.mjs`: plain Node ESM, args `<folder>`; uses `fs.readdirSync` filter `/\.aicc\.png$/i`, `child_process.spawnSync(process.execPath, ["packages/cli/dist/ccedit.js", "upgrade", file, "-o", tmp])`, `fs.mkdtempSync(os.tmpdir() + "/ccedit-aicc-")`, removes the temp dir at the end.
- [ ] **Step 3: Docs.** README bullet and intro; main spec §13 entry.
- [ ] **Step 4: Verify and commit.** `pnpm release-check`. `git add -A apps/web/e2e tools README.md docs && git commit -m "docs: phase 13 AICC import in README and main spec; e2e and local check"`

```json:metadata
{"files": ["apps/web/e2e/phase13.spec.ts", "tools/check-aicc.mjs", "README.md", "docs/superpowers/specs/2026-11-22-character-card-editor-design.md"], "verifyCommand": "pnpm release-check", "acceptanceCriteria": ["e2e lists both fixtures and shows two judgements", "local check script", "README AICC bullet", "main spec phase 13 entry", "release-check passes"], "modelTier": "standard"}
```
