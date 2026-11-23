# Character Card Editor — Phase 6 (Library Comforts, World Info and Two Lint Rules) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read SillyTavern World Info lorebooks, add the `repeated-text` and `remote-image-link` lint rules, and give the web editor a sortable card list, read-only folder import and a full-size picture view.

**Architecture:** Core gains a `world-info` lift step behind a new `st-world-info` source form (mapped to the V2 book the existing steps read, so Appendix F decorators come for free), and two lint rules in the one-file-per-rule registry — so CLI and web get all three with no other change. The web app gains `sortSummaries` beside `filterSummaries`, a folder import on the existing `ImportZone` (webkitdirectory input and folder drop, batched through `workspace.importFiles`), and a picture dialog opened from the list thumbnail and the Assets tab.

**Tech Stack:** unchanged from phase 5 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, React 19.3.1, Vite 8.3.6, radix-ui 1.8.1, Testing Library, @playwright/test 1.65.0). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md` ("§" below). It builds on `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–5 specs. World Info field names: SillyTavern's export, as read by `../chatbot/companion/lorebooks.py` (`as_v3`, read-only reference) and SPEC_V4 Appendix F in `../chatbot/docs/reference/character-card-spec-v3/`.

## Global Constraints

- **Originals are never overwritten.** Web: no write-back API (`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, read-write `showOpenFilePicker`); folder import uses only `<input type="file" webkitdirectory>` and the read-only drop entries API; files leave only through `apps/web/src/download.ts`. CLI: unchanged guard.
- **Nothing lost silently.** Every World Info field reaches the V4 book or an `extensions` entry; a wrong-typed value is a `loss` change kept under `extensions.ccedit.original` (main §11). Folder import counts and reports every skipped file.
- **No network.** CSPs unchanged; `remote-image-link` never fetches; every Playwright test runs under the network guard.
- **One lint registry** (main §8): each rule one file `packages/core/src/validate/rules/<id>.ts`, same diagnostics in CLI `validate` and the web Problems panel; rules added to main §8's table.
- **One editing tab** and every phase 2 editing rule: controls disabled when `useLock().readOnly` (sort and the picture dialog stay enabled — they change nothing); failures shown through `panels/useRun.ts`; read-only tests assert inside `waitFor`.
- **Purity.** `packages/core/src` has no `node:`, `process`, `Buffer`, DOM (purity test). `__proto__` safety: input-keyed assignments in core use `own()`.
- **Storage access** for the sort choice is wrapped in try/catch; missing, unknown or throwing storage means the default order.
- **Tooling:** ESM, TypeScript 7.0.2 strict, `.ts`/`.tsx` relative imports, exact pins. Every web task runs `pnpm build:web && pnpm build:offline` and `CI=1 npx playwright test` (all four projects) before it reports done.
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Phase 6 = six features in one spec and one plan: sort, folder import, full-size picture (ST-CardGen comparison); SillyTavern World Info, `repeated-text`, `remote-image-link` (character-architect comparison).
- Out: AI generation, prompt simulation and lorebook trigger testing, network integrations, a library that moves or deletes files, V2-only output.
- A phase 5 card folder inside an imported folder is skipped and listed ("pack it with `ccedit pack`"), not packed in the browser.

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Core: SillyTavern World Info (`st-world-info` form, `world-info` lift step, change record) | core6 |
| 1 | Core: lint rules `repeated-text` and `remote-image-link` | core6 |
| 2 | Web: sort the card list | web6 |
| 3 | Web: folder import (input, folder drop, batches, progress/Cancel, summary, storage check) | web6 |
| 4 | Web: full-size picture dialog (list thumbnail, Assets tab) | web6 |
| 5 | Playwright, README, main §8/§13, final verification | web6 |

## Shared interfaces (binding)

```ts
// packages/core/src/model.ts (Task 0)
export type SourceForm = /* existing */ | "st-world-info";
// packages/core/src/detect.ts: no `spec`, `entries` a non-array object that is empty or has at least one object value → { kind: "lorebook", form: "st-world-info", specVersion: null } (non-object values are loss changes, §8); a top-level string `name` becomes the book name
// packages/core/src/lift/world-info.ts (Task 0)
/** The V2 lorebook SillyTavern itself would make from a World Info export (§5), and the changes recorded. */
export function worldInfoAsV2(json: JsonObject, rec: Recorder): JsonObject;
// change step id: "world-info"

// packages/core/src/validate/rules/repeated-text.ts, remote-image-link.ts (Task 1) — LintRule, ids exactly:
//   "repeated-text" (warning), "remote-image-link" (warning); no fix().

// apps/web/src/list/filter.ts (Task 2)
export type SortKey = "edited" | "name" | "creator" | "problems" | "form";
export const DEFAULT_SORT: SortKey = "name";          // today's order (Workspace.summaries sorts by name, then id)
export function sortSummaries(list: readonly CardSummary[], key: SortKey): CardSummary[];
// localStorage key "ccedit.sort"

// apps/web/src/list/folder.ts (Task 3) — pure
export interface FolderPick { cards: File[]; skipped: number; cardFolders: string[] }   // cardFolders: relative folder paths
export function pickFolderFiles(files: readonly { path: string; file: File }[]): FolderPick;
// batch size 20; summary "Imported N cards; D already in the workspace; F failed; S other files skipped"

// apps/web/src/picture/PictureDialog.tsx (Task 4)
export function PictureDialog(props: { open: boolean; onOpenChange(open: boolean): void; bytes: Uint8Array | undefined; label: string }): JSX.Element;
```

## Cross-task agreements (binding)

- Tasks 0–1 (core) and Tasks 2–4 (web) are written in parallel from master; Task 5 builds on all five.
- Task 5 owns every README edit and the main spec edits (§8 lint table rows for both rules; §13 phase 6 entry); earlier tasks leave both alone.
- The summary form label for World Info reads "st-world-info → V4" through the existing `formLabel` (no web change needed beyond what Task 0's type addition requires to type-check).

## Contract additions from the writers (accepted)

- Task 0: detect takes `entries` objects that are empty or have at least one object value (non-object values are loss
  changes); SillyTavern fields with no V2 name go to the entry's `extensions` under SillyTavern's character-book names
  (`exclude_recursion`, `match_whole_words`, …), which `appendix-f-entries.ts` reads; a top-level string `name` becomes
  the book `name` (a non-string one is a `world-info` loss kept under `/name`); other top-level fields go to the book's
  `extensions`. Neither new lint rule fires on the golden corpus.
- Tasks 2-5: `DEFAULT_SORT = "name"` (today's order: `Workspace.summaries()` sorts by name, then id); folder drops live
  in `apps/web/src/list/drop-entries.ts` so `folder.ts` stays pure; a list thumbnail is its own button (opens the
  picture, doesn't select the card); summary text is pluralised and prefixed "Cancelled after N of M files. " after
  Cancel; Assets-tab picture buttons stay enabled read-only.

---

### Task 0: Core: SillyTavern World Info (`st-world-info` form, `world-info` lift step, change record)

**Goal:** A SillyTavern World Info export (`{"entries": {"<uid>": {...}}}`) is detected as `st-world-info`, read by a first lift step `worldInfoAsV2` into the V2 lorebook SillyTavern itself would make, and from there lifted by the existing steps (Appendix F entry decorators included), with one `world-info` mechanical change and nothing lost.

**Files:**
- Create: `fixtures/world-info/saltmarsh.json` (a World Info export with SillyTavern's full entry field set), `packages/core/src/lift/world-info.ts`
- Modify: `packages/core/src/model.ts` (`SourceForm` gains `"st-world-info"`), `packages/core/src/detect.ts` (the form), `packages/core/src/lift/lift.ts` (the first lift step)
- Test: `packages/core/test/world-info.test.ts` (new), `packages/cli/test/world-info.test.ts` (new), `packages/workspace/test/workspace.test.ts` (one test added)

**Acceptance Criteria:**
- [ ] `detect({entries: {"0": {...}}})` is `{ kind: "lorebook", form: "st-world-info", specVersion: null }`; `{entries: {}}` too; `{entries: [...]}` stays `lorebook-v2`; an `entries` object with some non-object values is still `st-world-info` when at least one value is an object; one whose values are all non-objects is not (no-card, or `v1` when it has a string `name`); a `spec` or a `data` object wins as today.
- [ ] `worldInfoAsV2` maps `uid`→`id` (the entry's key when there is no `uid`), `key`→`keys`, `keysecondary`→`secondary_keys`, `comment`, `content`, `constant`, `selective`, `order`→`insertion_order`, `disable`→`enabled` (negated), `caseSensitive`→`case_sensitive` (when a boolean), `position`→`"before_char"` for 0 and `"after_char"` otherwise; every other field goes to the entry's `extensions` under the name SillyTavern's own character-book conversion uses (`ST_EXTENSION_NAMES`, e.g. `excludeRecursion`→`exclude_recursion`, `displayIndex`→`display_index`, `matchWholeWords`→`match_whole_words`; `position` and `caseSensitive` also land there), and a field in no table keeps its own name (`addMemo`).
- [ ] Entries come out in `displayIndex` order, then by key (keys of digits first, numerically; entries without a numeric `displayIndex` last); a top-level string `name` becomes the book's `name` (V4 `data.name`; absent when the export has none); a non-string `name` is a `world-info` `loss` at `/data/name`, kept in the book's `extensions.ccedit.original` under `/name`; every other top-level field except `entries` (`originalData`, …) goes to the book's `extensions` under its own name.
- [ ] `liftJson(fixture)` is a schema-valid V4 lorebook with `report.form === "st-world-info"`; the first change is `{ id: "world-info:/data", step: "world-info", kind: "mechanical", path: "/data", specRef: "App. F.1", message: "Read as SillyTavern World Info (entries keyed by uid, ordered by displayIndex)" }`; each of the fixture's five entries gets one `appendix-f.sillytavern-entry` judgement (e.g. `@@exclude_keys night`, `@@depth 2`/`@@role user`, `@@probability 40`, `@@match_full_word`, `@@unrecursive`, `@@activate_only_after 3`, `@@no_recursive_search`, `@@match_partial_word`), and rejecting them equals `liftJson(fixture, { appendixF: false })`.
- [ ] A non-object entry is a `world-info` `loss` at `/data/entries`, kept in the book's `extensions.ccedit.original` under `/entries/<key>`; a non-boolean `disable` or a `position` that is neither number nor text is a `loss` read as absent and kept in the entry's `extensions.ccedit.original`; a null `disable`/`position` is kept in `extensions`; `{entries: {}}` lifts to an empty V4 lorebook.
- [ ] A fast-check property: for random entries over the whole SillyTavern field set plus unknown keys, every key reaches the V4 entry (field, decorator or a recorded `lorebook.secondary-keys` change) or its `extensions` (by `ST_EXTENSION_NAMES` or own name).
- [ ] `ccedit inspect` prints `form       st-world-info` for the fixture; `ccedit upgrade --guesses accept` writes a V4 lorebook (`extensions.ccedit.source.form` `st-world-info`) that validates and re-lifts with no non-info change; the workspace imports it as a lorebook with form `st-world-info`, 0 errors, 5 pending; `pnpm typecheck` passes (workspace `CardSummary.form`, web `formLabel` → "st-world-info → V4" and the CardList form filter take the new member with no change).

**Verify:** `npx vitest run packages/core/test/world-info.test.ts packages/cli/test/world-info.test.ts packages/workspace/test/workspace.test.ts` → 3 files, 43 tests passed (20 + 2 + 21); `pnpm typecheck` → exit 0; `pnpm test` → 117 files, 1617 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: the fixture.** Create `fixtures/world-info/saltmarsh.json` with exactly this content (a World Info export as SillyTavern writes it: entries keyed by uid, every field of its entry template, and the `originalData` it keeps when the book came from a card):

```json
{
    "entries": {
        "0": {
            "uid": 0,
            "key": [
                "old road",
                "causeway"
            ],
            "keysecondary": [],
            "comment": "The Old Road",
            "content": "The old road crosses the marsh on a stone causeway. At high tide {{user}} must wait at the toll house.",
            "constant": true,
            "vectorized": false,
            "selective": true,
            "selectiveLogic": 0,
            "addMemo": true,
            "order": 90,
            "position": 1,
            "disable": false,
            "ignoreBudget": false,
            "excludeRecursion": false,
            "preventRecursion": true,
            "matchPersonaDescription": false,
            "matchCharacterDescription": false,
            "matchCharacterPersonality": false,
            "matchCharacterDepthPrompt": false,
            "matchScenario": false,
            "matchCreatorNotes": false,
            "delayUntilRecursion": false,
            "probability": 100,
            "useProbability": true,
            "depth": 4,
            "outletName": "",
            "group": "roads",
            "groupOverride": false,
            "groupWeight": 100,
            "scanDepth": null,
            "caseSensitive": null,
            "matchWholeWords": null,
            "useGroupScoring": null,
            "automationId": "",
            "role": null,
            "sticky": 0,
            "cooldown": 0,
            "delay": 3,
            "triggers": [],
            "displayIndex": 2,
            "characterFilter": {
                "isExclude": false,
                "names": [],
                "tags": []
            }
        },
        "1": {
            "uid": 1,
            "key": [
                "tower",
                "spire"
            ],
            "keysecondary": [
                "night"
            ],
            "comment": "The Tower",
            "content": "The tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.",
            "constant": false,
            "vectorized": false,
            "selective": true,
            "selectiveLogic": 2,
            "addMemo": true,
            "order": 100,
            "position": 0,
            "disable": false,
            "ignoreBudget": false,
            "excludeRecursion": true,
            "preventRecursion": false,
            "matchPersonaDescription": false,
            "matchCharacterDescription": false,
            "matchCharacterPersonality": false,
            "matchCharacterDepthPrompt": false,
            "matchScenario": false,
            "matchCreatorNotes": false,
            "delayUntilRecursion": false,
            "probability": 100,
            "useProbability": true,
            "depth": 4,
            "outletName": "",
            "group": "",
            "groupOverride": false,
            "groupWeight": 100,
            "scanDepth": null,
            "caseSensitive": null,
            "matchWholeWords": null,
            "useGroupScoring": null,
            "automationId": "",
            "role": null,
            "sticky": 0,
            "cooldown": 0,
            "delay": 0,
            "triggers": [],
            "displayIndex": 0,
            "characterFilter": {
                "isExclude": false,
                "names": [],
                "tags": []
            }
        },
        "2": {
            "uid": 2,
            "key": [
                "Mira"
            ],
            "keysecondary": [],
            "comment": "Mira",
            "content": "Mira keeps the toll house and knows every boat by its sail.",
            "constant": false,
            "vectorized": false,
            "selective": true,
            "selectiveLogic": 0,
            "addMemo": true,
            "order": 100,
            "position": 4,
            "disable": false,
            "ignoreBudget": false,
            "excludeRecursion": false,
            "preventRecursion": false,
            "matchPersonaDescription": false,
            "matchCharacterDescription": false,
            "matchCharacterPersonality": false,
            "matchCharacterDepthPrompt": false,
            "matchScenario": false,
            "matchCreatorNotes": false,
            "delayUntilRecursion": false,
            "probability": 40,
            "useProbability": true,
            "depth": 2,
            "outletName": "",
            "group": "",
            "groupOverride": false,
            "groupWeight": 100,
            "scanDepth": null,
            "caseSensitive": true,
            "matchWholeWords": true,
            "useGroupScoring": null,
            "automationId": "",
            "role": 1,
            "sticky": 2,
            "cooldown": 0,
            "delay": 0,
            "triggers": [
                "normal",
                "continue"
            ],
            "displayIndex": 1,
            "characterFilter": {
                "isExclude": false,
                "names": [],
                "tags": []
            }
        },
        "3": {
            "uid": 3,
            "key": [
                "harbour",
                "dock"
            ],
            "keysecondary": [
                "ship",
                "boat"
            ],
            "comment": "Harbour",
            "content": "The harbour silts up every spring; only flat-bottomed boats can reach the quay.",
            "constant": false,
            "vectorized": false,
            "selective": true,
            "selectiveLogic": 3,
            "addMemo": true,
            "order": 80,
            "position": 2,
            "disable": false,
            "ignoreBudget": false,
            "excludeRecursion": false,
            "preventRecursion": false,
            "matchPersonaDescription": false,
            "matchCharacterDescription": false,
            "matchCharacterPersonality": false,
            "matchCharacterDepthPrompt": false,
            "matchScenario": false,
            "matchCreatorNotes": false,
            "delayUntilRecursion": false,
            "probability": 100,
            "useProbability": true,
            "depth": 4,
            "outletName": "",
            "group": "",
            "groupOverride": false,
            "groupWeight": 100,
            "scanDepth": 6,
            "caseSensitive": false,
            "matchWholeWords": false,
            "useGroupScoring": null,
            "automationId": "",
            "role": null,
            "sticky": 0,
            "cooldown": 1,
            "delay": 0,
            "triggers": [],
            "displayIndex": 3,
            "characterFilter": {
                "isExclude": false,
                "names": [],
                "tags": []
            }
        },
        "4": {
            "uid": 4,
            "key": [
                "smuggler"
            ],
            "keysecondary": [],
            "comment": "Smugglers (unused)",
            "content": "Nobody in Saltmarsh admits to knowing the smugglers.",
            "constant": false,
            "vectorized": false,
            "selective": true,
            "selectiveLogic": 0,
            "addMemo": true,
            "order": 100,
            "position": 7,
            "disable": true,
            "ignoreBudget": true,
            "excludeRecursion": false,
            "preventRecursion": false,
            "matchPersonaDescription": false,
            "matchCharacterDescription": false,
            "matchCharacterPersonality": false,
            "matchCharacterDepthPrompt": false,
            "matchScenario": false,
            "matchCreatorNotes": false,
            "delayUntilRecursion": false,
            "probability": 100,
            "useProbability": true,
            "depth": 4,
            "outletName": "rumours",
            "group": "",
            "groupOverride": false,
            "groupWeight": 100,
            "scanDepth": null,
            "caseSensitive": null,
            "matchWholeWords": null,
            "useGroupScoring": null,
            "automationId": "",
            "role": null,
            "sticky": 0,
            "cooldown": 0,
            "delay": 0,
            "triggers": [],
            "displayIndex": 4,
            "characterFilter": {
                "isExclude": true,
                "names": [
                    "Mira"
                ],
                "tags": []
            }
        }
    },
    "originalData": {
        "name": "Saltmarsh",
        "description": "Places and people of a tidal town.",
        "scan_depth": 2,
        "token_budget": 512,
        "recursive_scanning": false,
        "extensions": {},
        "entries": []
    }
}
```

- [ ] **Step 2: failing tests.** Create `packages/core/test/world-info.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { applyGuesses } from "../src/lift/file.ts";
import { ST_EXTENSION_NAMES, worldInfoAsV2 } from "../src/lift/world-info.ts";
import { Recorder } from "../src/recorder.ts";
import { validate } from "../src/validate/index.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";

const fixture = (): JsonObject =>
  JSON.parse(readFileSync(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url), "utf8")) as JsonObject;
const entriesOf = (doc: JsonObject) => (doc.data as JsonObject).entries as JsonObject[];
const extOf = (e: JsonObject) => e.extensions as JsonObject;
/** World Info names that have a V2 entry field (§5). */
const V2_NAMES = new Set(["uid", "key", "keysecondary", "comment", "content", "constant", "selective", "order", "disable", "caseSensitive", "position"]);

describe("detect", () => {
  test("entries keyed by uid is World Info", () => {
    expect(detect({ entries: { 0: { uid: 0 }, 7: { uid: 7 } } })).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
    expect(detect(fixture())).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
  });
  test("an empty entries object is World Info; an entries array stays lorebook-v2", () => {
    expect(detect({ entries: {} }).form).toBe("st-world-info");
    expect(detect({ entries: [{ keys: [] }] }).form).toBe("lorebook-v2");
  });
  test("some values not objects: still World Info when one is; none an object: not World Info", () => {
    expect(detect({ entries: { 0: { uid: 0 }, 1: "broken" } }).form).toBe("st-world-info");
    expect(() => detect({ entries: { 0: "a", 1: [1] } })).toThrow(/not a character card/);
    expect(detect({ name: "Old", entries: { 0: 1 } }).form).toBe("v1");
  });
  test("a spec or a data object wins", () => {
    expect(detect({ spec: "lorebook_v3", data: { entries: [] }, entries: { 0: {} } }).form).toBe("lorebook-v3");
    expect(detect({ data: { name: "C" }, entries: { 0: {} } }).form).toBe("v2");
  });
});

describe("worldInfoAsV2", () => {
  test("field by field", () => {
    const rec = new Recorder();
    const v2 = worldInfoAsV2(fixture(), rec);
    const rows = v2.entries as JsonObject[];
    expect(rows.map((r) => r.id)).toEqual([1, 2, 0, 3, 4]);
    expect(rows[0]).toEqual({
      id: 1, keys: ["tower", "spire"], secondary_keys: ["night"], comment: "The Tower",
      content: "The tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.",
      constant: false, selective: true, insertion_order: 100, enabled: true, position: "before_char",
      extensions: {
        position: 0, display_index: 0, exclude_recursion: true, prevent_recursion: false, delay_until_recursion: false,
        probability: 100, useProbability: true, depth: 4, selectiveLogic: 2, outlet_name: "", group: "", group_override: false,
        group_weight: 100, scan_depth: null, case_sensitive: null, match_whole_words: null, use_group_scoring: null,
        automation_id: "", role: null, vectorized: false, sticky: 0, cooldown: 0, delay: 0,
        match_persona_description: false, match_character_description: false, match_character_personality: false,
        match_character_depth_prompt: false, match_scenario: false, match_creator_notes: false, triggers: [],
        ignore_budget: false, character_filter: { isExclude: false, names: [], tags: [] }, addMemo: true,
      },
    });
    expect(rows[1]).toMatchObject({ id: 2, position: "after_char", case_sensitive: true, extensions: { position: 4, depth: 2, role: 1, case_sensitive: true } });
    expect(rows[4]).toMatchObject({ id: 4, enabled: false, extensions: { position: 7, outlet_name: "rumours" } });
    expect(v2.extensions).toEqual({ originalData: fixture().originalData! });
    expect(rec.changes).toEqual([{
      id: "world-info:/data", step: "world-info", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "App. F.1",
      message: "Read as SillyTavern World Info (entries keyed by uid, ordered by displayIndex)",
    }]);
  });
  test("order: displayIndex, then uid (numbers before other keys); no displayIndex goes last", () => {
    const v2 = worldInfoAsV2({ entries: { b: { content: "b" }, 10: { content: "10" }, 2: { content: "2" }, 5: { displayIndex: 1, content: "5" }, 9: { displayIndex: 0, content: "9" } } }, new Recorder());
    expect((v2.entries as JsonObject[]).map((e) => e.content)).toEqual(["9", "5", "2", "10", "b"]);
  });
  test("no uid: the id is the entry's key", () => {
    const rows = worldInfoAsV2({ entries: { 3: { content: "x" }, tower: { content: "y" } } }, new Recorder()).entries as JsonObject[];
    expect(rows.map((r) => r.id)).toEqual([3, "tower"]);
  });
  test("the input is not changed", () => {
    const input = fixture();
    const copy = structuredClone(input);
    worldInfoAsV2(input, new Recorder());
    liftJson(input);
    expect(input).toEqual(copy);
  });
  test("a name is the book's name; other top-level fields go to the book's extensions", () => {
    const v2 = worldInfoAsV2({ name: "Book", entries: {}, extensions: { x: 1 } }, new Recorder());
    expect(v2).toEqual({ name: "Book", entries: [], extensions: { extensions: { x: 1 } } });
    expect((liftJson({ name: "Saltmarsh", entries: { 0: { uid: 0, content: "A" } } }).doc.data as JsonObject).name).toBe("Saltmarsh");
    expect("name" in (liftJson(fixture()).doc.data as JsonObject)).toBe(false);
  });
  test("a name that isn't text is read as absent, a loss kept in the book's extensions.ccedit.original", () => {
    const { doc, report } = liftJson({ name: 7, entries: {} });
    const data = doc.data as JsonObject;
    expect("name" in data).toBe(false);
    expect((extOf(data).ccedit as JsonObject).original).toEqual({ "/name": 7 });
    expect(report.changes.find((c) => c.step === "world-info" && c.kind === "loss")).toMatchObject({ path: "/data/name", before: 7 });
  });
  test("an entry's own extensions are merged; a value SillyTavern's names replace is kept", () => {
    const rows = worldInfoAsV2({ entries: { 0: { uid: 0, extensions: { mine: 1, depth: 9 }, depth: 2 } } }, new Recorder()).entries as JsonObject[];
    expect(rows[0]!.extensions).toEqual({ mine: 1, depth: 2, ccedit: { original: { "/extensions/depth": 9 } } });
  });
});

describe("wrong types and non-objects (main §11, §8)", () => {
  test("an entry that isn't an object is a loss, kept in the book's extensions.ccedit.original", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, key: ["a"], content: "A" }, "1/x": "broken", 2: null } });
    expect(entriesOf(doc)).toHaveLength(1);
    expect(((extOf(doc.data as JsonObject).ccedit as JsonObject).original as JsonObject)).toEqual({ "/entries/1~1x": "broken", "/entries/2": null });
    const loss = report.changes.find((c) => c.step === "world-info" && c.kind === "loss")!;
    expect(loss).toMatchObject({ path: "/data/entries", before: { "1/x": "broken", 2: null } });
    expect(loss.message).toBe("2 World Info entries weren't objects and were left out; they are kept in extensions.ccedit.original.");
  });
  test("disable that isn't a boolean is read as absent (enabled), a loss", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, content: "A", disable: "yes" } } });
    const e = entriesOf(doc)[0]!;
    expect(e.enabled).toBe(true);
    expect((extOf(e).ccedit as JsonObject).original).toEqual({ "/disable": "yes" });
    expect(report.changes.find((c) => c.step === "world-info" && c.kind === "loss")).toMatchObject({ path: "/data/entries/0/enabled", before: "yes" });
  });
  test("null disable and null position are kept in extensions, with no V2 field", () => {
    const rows = worldInfoAsV2({ entries: { 0: { uid: 0, disable: null, position: null } } }, new Recorder()).entries as JsonObject[];
    expect(rows[0]).toEqual({ id: 0, extensions: { disable: null, position: null } });
  });
  test("position that is neither a number nor text is read as absent, a loss", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, content: "A", position: [1] } } });
    const e = entriesOf(doc)[0]!;
    expect(e.content).toBe("A");
    expect(extOf(e).position).toBeUndefined();
    expect((extOf(e).ccedit as JsonObject).original).toEqual({ "/position": [1] });
    expect(report.changes.find((c) => c.step === "world-info" && c.kind === "loss")).toMatchObject({ path: "/data/entries/0", before: [1] });
  });
  test("empty entries: an empty lorebook", () => {
    const { doc, kind, report } = liftJson({ entries: {} });
    expect(kind).toBe("lorebook");
    expect(report.form).toBe("st-world-info");
    expect(doc).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [], extensions: {} } });
  });
});

describe("the lifted fixture", () => {
  test("a valid V4 lorebook, entries in displayIndex order, with Appendix F decorators", () => {
    const { doc, kind, report } = liftJson(fixture());
    expect(kind).toBe("lorebook");
    expect(report.form).toBe("st-world-info");
    expect(validate(doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    const entries = entriesOf(doc);
    expect(entries.map((e) => [e.id, e.name ?? e.comment, e.enabled, e.insertion_order, e.case_sensitive])).toEqual([
      [1, "The Tower", true, 100, undefined],
      [2, "Mira", true, 100, true],
      [0, "The Old Road", true, 90, undefined],
      [3, "Harbour", true, 80, false],
      [4, "Smugglers (unused)", false, 100, undefined],
    ]);
    expect(entries.map((e) => e.content)).toEqual([
      "@@exclude_keys night\n@@position before_char\n@@no_recursive_search\n\nThe tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.",
      "@@depth 2\n@@role user\n@@probability 40\n@@match_full_word\n\nMira keeps the toll house and knows every boat by its sail.",
      "@@position after_char\n@@unrecursive\n@@activate_only_after 3\n\nThe old road crosses the marsh on a stone causeway. At high tide {{user}} must wait at the toll house.",
      "@@additional_keys ship\n@@additional_keys boat\n@@match_partial_word\n\nThe harbour silts up every spring; only flat-bottomed boats can reach the quay.",
      "Nobody in Saltmarsh admits to knowing the smugglers.",
    ]);
    expect(extOf(entries[4]!)).toMatchObject({ position: 7, outlet_name: "rumours", ignore_budget: true, character_filter: { isExclude: true, names: ["Mira"], tags: [] } });
    expect(extOf(doc.data as JsonObject)).toEqual({ originalData: fixture().originalData! });
  });
  test("the change record: world-info first, one Appendix F judgement per changed entry", () => {
    const { report } = liftJson(fixture());
    expect(report.changes[0]).toMatchObject({ step: "world-info", kind: "mechanical" });
    expect(report.changes.filter((c) => c.step === "world-info")).toHaveLength(1);
    const f = report.changes.filter((c) => c.step === "appendix-f.sillytavern-entry");
    expect(f.map((c) => [c.kind, c.path])).toEqual([0, 1, 2, 3, 4].map((i) => ["judgement", `/data/entries/${i}`]));
    expect(f[4]!.message).toMatch(/extensions.position 7 has no V4 equivalent/);
  });
  test("rejecting the Appendix F judgements gives the plain §13 conversion", () => {
    const { doc, report } = liftJson(fixture());
    const plain = applyGuesses(doc, report, "reject");
    expect(entriesOf(plain)[0]!.content).toBe("@@additional_keys night\n@@position before_char\n\nThe tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.");
    expect(liftJson(fixture(), { appendixF: false }).doc).toEqual(plain);
  });
});

describe("nothing lost (property)", () => {
  const value = fc.oneof(fc.boolean(), fc.integer(), fc.string(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
  const words = fc.array(fc.constantFrom("tide", "salt", "road", "tower"), { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));
  const known = fc.record({
    uid: fc.integer({ min: 0, max: 50 }),
    key: fc.array(fc.string(), { maxLength: 3 }),
    keysecondary: fc.array(fc.string(), { maxLength: 3 }),
    comment: fc.string(),
    content: words,
    constant: fc.boolean(),
    selective: fc.boolean(),
    order: fc.integer(),
    disable: fc.boolean(),
    caseSensitive: fc.option(fc.boolean()),
    position: fc.integer({ min: 0, max: 7 }),
    ...Object.fromEntries(Object.keys(ST_EXTENSION_NAMES).filter((k) => k !== "position" && k !== "caseSensitive").map((k) => [k, value])),
  }, { requiredKeys: [] });
  const RESERVED = new Set(["extensions", "ccedit", "localizations"]);
  const unknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !Object.hasOwn(ST_EXTENSION_NAMES, k) && !RESERVED.has(k) && !V2_NAMES.has(k)), value, { maxKeys: 3 });

  test("every key of an entry reaches the V4 book or an extensions entry", () => {
    fc.assert(fc.property(known, unknown, (k, u) => {
      const raw: JsonObject = { ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const { doc, report } = liftJson({ entries: { 0: raw } });
      const e = entriesOf(doc)[0]!;
      const ext = extOf(e);
      const kept = ((ext.ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
      const recorded = (step: string) => report.changes.some((c) => c.step === step && c.path.startsWith("/data/entries/0"));
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          switch (name) {
            case "uid": return e.id === v;
            case "key": return deepEqual(e.keys, v) || deepEqual(kept["/keys"], v);
            case "comment": return e.comment === v;
            case "content": return typeof e.content === "string" && e.content.endsWith(v as string);
            case "constant": return e.constant === v;
            case "order": return e.insertion_order === v;
            case "disable": return e.enabled === !v;
            case "keysecondary": case "selective": return recorded("lorebook.secondary-keys") || /@@(additional|exclude)_keys/.test(e.content as string);
            default: {
              const where = Object.hasOwn(ST_EXTENSION_NAMES, name) ? ST_EXTENSION_NAMES[name]! : name;
              return Object.hasOwn(ext, where) && deepEqual(ext[where], v as Json);
            }
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(e)}`);
      }
      if (typeof raw.caseSensitive === "boolean" && e.case_sensitive !== raw.caseSensitive) throw new Error("case_sensitive");
    }), { numRuns: 300 });
  });
});
```

Create `packages/cli/test/world-info.test.ts` with exactly:

```ts
import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile, type JsonObject } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const fixture = fileURLToPath(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url));

test("inspect reads SillyTavern World Info", async () => {
  const text = await cliKeeping([fixture], "inspect", fixture);
  expect(text.code).toBe(0);
  expect(text.out).toContain("form       st-world-info");
  expect(text.out).toMatch(/5 judgements/);
  const json = await cliKeeping([fixture], "inspect", "--json", fixture);
  expect(JSON.parse(json.out)[0]).toMatchObject({ file: fixture, form: "st-world-info" });
});

test("upgrade writes a V4 lorebook that validates and re-reads with nothing to change", async () => {
  const w = await workspace();
  const skipped = await cliKeeping([fixture], "upgrade", fixture, "-o", w.outDir);
  expect(skipped.code).toBe(2);
  expect(skipped.out + skipped.err).toMatch(/saltmarsh\.json: skipped, 5 judgements/);
  const r = await cliKeeping([fixture], "upgrade", fixture, "-o", w.outDir, "--guesses", "accept");
  expect(r.code).toBe(0);
  const out = join(w.outDir, "saltmarsh.v4.json");
  const doc = JSON.parse(await readFile(out, "utf8")) as JsonObject;
  expect(doc).toMatchObject({ spec: "lorebook_v4", spec_version: "4.0" });
  expect(((doc.data as JsonObject).entries as JsonObject[]).map((e) => e.id)).toEqual([1, 2, 0, 3, 4]);
  expect(((doc.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: "saltmarsh.json", form: "st-world-info" } });
  const again = liftFile(new Uint8Array(await readFile(out)), "saltmarsh.v4.json");
  expect(again.report.form).toBe("lorebook-v4");
  expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  const v = await cliKeeping([out], "validate", out);
  expect(v.code).toBe(0);
  expect(v.out).toContain("ok");
});
```

Apply to `packages/workspace/test/workspace.test.ts` (`git apply`):

```diff
diff --git a/packages/workspace/test/workspace.test.ts b/packages/workspace/test/workspace.test.ts
index 97616af..2cebcdb 100644
--- a/packages/workspace/test/workspace.test.ts
+++ b/packages/workspace/test/workspace.test.ts
@@ -1,4 +1,5 @@
 import { describe, expect, test, vi } from "vitest";
+import { readFileSync } from "node:fs";
 import { PatchError, pointer, writeV4, liftJson, type JsonObject } from "@ccedit/core";
 import { ReadOnlyWorkspaceError, Workspace, type WorkspaceEvent } from "../src/workspace.ts";
 import { MemoryStore } from "../src/memory-store.ts";
@@ -79,6 +80,15 @@ describe("importFiles", () => {
     expect((await ws.card("id-2"))?.summary.name).toBe("World");
   });
 
+  test("SillyTavern World Info imports as a lorebook, form st-world-info", async () => {
+    const { ws } = await setup();
+    const bytes = new Uint8Array(readFileSync(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url)));
+    await ws.importFiles([{ name: "saltmarsh.json", bytes }]);
+    const stored = await ws.card("id-1");
+    expect(stored?.kind).toBe("lorebook");
+    expect(stored?.summary).toMatchObject({ kind: "lorebook", form: "st-world-info", errors: 0, pending: 5 });
+  });
+
   test("a file already in the workspace is a duplicate, also within one batch", async () => {
     const { ws } = await setup();
     const file = jsonFile("kaylee.json", v3Card());
```

- [ ] **Step 3: run them; they fail.**

`npx vitest run packages/core/test/world-info.test.ts` → the file fails to load: `Error: Cannot find module '../src/lift/world-info.ts'`.
`npx vitest run packages/cli/test/world-info.test.ts packages/workspace/test/workspace.test.ts` → 3 failed, 20 passed: `inspect` exits 1 (`expected 1 to be +0`; the fixture is "not a character card or a lorebook" today), `upgrade` exits 1 (`expected 1 to be 2`), and the import stores nothing (`expected undefined to be 'lorebook'`).

- [ ] **Step 4: implement.** Create `packages/core/src/lift/world-info.ts` with exactly:

```ts
import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { wholeNumber } from "./appendix-f-entries.ts";

/** World Info fields SillyTavern keeps in a character book entry's `extensions` when it turns World Info into a
 * character book, and the names it gives them there (the names the Appendix F entry step reads). A field in neither
 * this table nor V2_FIELDS keeps its own name in `extensions`. */
export const ST_EXTENSION_NAMES: Readonly<Record<string, string>> = {
  position: "position",
  displayIndex: "display_index",
  excludeRecursion: "exclude_recursion",
  preventRecursion: "prevent_recursion",
  delayUntilRecursion: "delay_until_recursion",
  probability: "probability",
  useProbability: "useProbability",
  depth: "depth",
  selectiveLogic: "selectiveLogic",
  outletName: "outlet_name",
  group: "group",
  groupOverride: "group_override",
  groupWeight: "group_weight",
  scanDepth: "scan_depth",
  caseSensitive: "case_sensitive",
  matchWholeWords: "match_whole_words",
  useGroupScoring: "use_group_scoring",
  automationId: "automation_id",
  role: "role",
  vectorized: "vectorized",
  sticky: "sticky",
  cooldown: "cooldown",
  delay: "delay",
  matchPersonaDescription: "match_persona_description",
  matchCharacterDescription: "match_character_description",
  matchCharacterPersonality: "match_character_personality",
  matchCharacterDepthPrompt: "match_character_depth_prompt",
  matchScenario: "match_scenario",
  matchCreatorNotes: "match_creator_notes",
  triggers: "triggers",
  ignoreBudget: "ignore_budget",
  characterFilter: "character_filter",
};

/** World Info fields with a V2 entry field of their own (§5); `position` and `caseSensitive` also go to extensions. */
const V2_FIELDS: Readonly<Record<string, string>> = {
  uid: "id", key: "keys", keysecondary: "secondary_keys", comment: "comment", content: "content",
  constant: "constant", selective: "selective", order: "insertion_order",
};

/** lorebooks.py entry_order: keys of ASCII digits first, by number; then the others, as text. */
function keyOrder(a: string, b: string): number {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na !== nb) return na ? -1 : 1;
  if (na && nb && BigInt(a) !== BigInt(b)) return BigInt(a) < BigInt(b) ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

const displayIndex = (e: JsonObject): number | undefined =>
  typeof e.displayIndex === "number" && Number.isFinite(e.displayIndex) ? e.displayIndex : undefined;

/** One World Info entry as the V2 entry SillyTavern would put in a character book. `at` is its V4 pointer. */
function asV2Entry(key: string, e: JsonObject, at: string, rec: Recorder): JsonObject {
  const row: JsonObject = {};
  const ext: JsonObject = {};
  row.extensions = ext;
  const own0 = e.extensions;
  if (isObject(own0)) for (const [k, v] of Object.entries(own0)) own(ext, k, clone(v));
  /** A value into extensions; one the entry's own extensions held there before is kept. */
  const put = (name: string, v: Json) => {
    if (Object.hasOwn(ext, name) && !deepEqual(ext[name], v)) keepOriginal(row, pointer("extensions", name), ext[name]!);
    own(ext, name, clone(v));
  };
  if (!Object.hasOwn(e, "uid")) row.id = /^\d{1,15}$/.test(key) ? Number(key) : key;
  for (const [name, v] of Object.entries(e)) {
    if (name === "extensions") {
      if (!isObject(v)) {
        keepOriginal(row, "/extensions", v);
        rec.add({ step: "world-info", kind: "loss", path: `${at}/extensions`, before: v, after: {}, specRef: "§2.3",
          message: "This World Info entry's extensions weren't an object and were read as empty." });
      }
    } else if (Object.hasOwn(V2_FIELDS, name)) {
      own(row, V2_FIELDS[name]!, clone(v));
    } else if (name === "disable") {
      if (typeof v === "boolean") row.enabled = !v;
      else if (v === null) put("disable", v);
      else {
        keepOriginal(row, "/disable", v);
        rec.add({ step: "world-info", kind: "loss", path: `${at}/enabled`, before: v, after: undefined, specRef: "§2.3",
          message: "This World Info entry's disable wasn't true or false and was read as absent." });
      }
    } else if (name === "position") {
      if (typeof v === "number" || typeof v === "string") {
        row.position = wholeNumber(v) === 0 ? "before_char" : "after_char";
        put("position", v);
      } else if (v !== null) {
        keepOriginal(row, "/position", v);
        rec.add({ step: "world-info", kind: "loss", path: at, before: v, after: undefined, specRef: "§2.3, App. F.1",
          message: "This World Info entry's position wasn't a number and was read as absent." });
      } else put("position", v);
    } else if (name === "caseSensitive") {
      if (typeof v === "boolean") row.case_sensitive = v;
      put("case_sensitive", v);
    } else {
      put(Object.hasOwn(ST_EXTENSION_NAMES, name) ? ST_EXTENSION_NAMES[name]! : name, v);
    }
  }
  return row;
}

/** The V2 lorebook SillyTavern itself would make from a World Info export (§5), and the changes recorded. */
export function worldInfoAsV2(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "world-info", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "App. F.1",
    message: "Read as SillyTavern World Info (entries keyed by uid, ordered by displayIndex)" });
  // A name is the lorebook's own field (V2 and V4 both have it); every other top-level field goes to extensions.
  const book: JsonObject = { entries: [], extensions: {} };
  const bookExt = book.extensions as JsonObject;
  for (const [k, v] of Object.entries(json)) {
    if (k === "entries") continue;
    if (k !== "name") own(bookExt, k, clone(v));
    else if (typeof v === "string") book.name = v;
    else {
      keepOriginal(book, "/name", clone(v));
      rec.add({ step: "world-info", kind: "loss", path: "/data/name", before: v, after: undefined, specRef: "§2.3",
        message: "The World Info name wasn't text and was read as absent." });
    }
  }
  const source = isObject(json.entries) ? json.entries : {};
  const keys = Object.keys(source).sort(keyOrder);
  const dropped: JsonObject = {};
  for (const k of keys) {
    const v = source[k]!;
    if (isObject(v)) continue;
    own(dropped, k, clone(v));
    keepOriginal(book, pointer("entries", k), clone(v));
  }
  if (Object.keys(dropped).length) {
    rec.add({ step: "world-info", kind: "loss", path: "/data/entries", before: dropped, after: undefined, specRef: "§8.2",
      message: `${Object.keys(dropped).length} World Info entries weren't objects and were left out; they are kept in extensions.ccedit.original.` });
  }
  const rows = keys.flatMap((k) => (isObject(source[k]) ? [{ k, e: source[k] as JsonObject }] : []));
  rows.sort((a, b) => {
    const da = displayIndex(a.e);
    const db = displayIndex(b.e);
    if (da !== undefined && db !== undefined && da !== db) return da - db;
    if ((da === undefined) !== (db === undefined)) return da === undefined ? 1 : -1;
    return keyOrder(a.k, b.k);
  });
  book.entries = rows.map(({ k, e }, i) => asV2Entry(k, e, `/data/entries/${i}`, rec));
  return book;
}
```

Apply to `packages/core/src/model.ts`, `packages/core/src/detect.ts` and `packages/core/src/lift/lift.ts` (`git apply`):

```diff
diff --git a/packages/core/src/detect.ts b/packages/core/src/detect.ts
index de1838d..68c85a4 100644
--- a/packages/core/src/detect.ts
+++ b/packages/core/src/detect.ts
@@ -40,6 +40,12 @@ export function detect(json: unknown): Detected {
       if (isObject(json.data)) return { kind: "card", form: "v2", specVersion: null };
       // A bare lorebook may have a name; a V1 card never has an entries list.
       if (Array.isArray(json.entries)) return { kind: "lorebook", form: "lorebook-v2", specVersion: null };
+      // SillyTavern's World Info: entries keyed by uid (§5). One object among them is enough; the others are kept
+      // as losses by the lift.
+      if (isObject(json.entries)) {
+        const values = Object.values(json.entries);
+        if (!values.length || values.some(isObject)) return { kind: "lorebook", form: "st-world-info", specVersion: null };
+      }
       if (typeof json.name === "string") return { kind: "card", form: "v1", specVersion: null };
       throw notCard();
     default:
diff --git a/packages/core/src/lift/lift.ts b/packages/core/src/lift/lift.ts
index c6e550c..ae76c93 100644
--- a/packages/core/src/lift/lift.ts
+++ b/packages/core/src/lift/lift.ts
@@ -8,6 +8,7 @@ import { applyAppendixFCard } from "./appendix-f-card.ts";
 import { keepTopLevel, readV4, v1AsV3, v3AsV4 } from "./card.ts";
 import { tidyOwnNamespaces } from "./namespace.ts";
 import { restoreKeptV4 } from "./kept-v4.ts";
+import { worldInfoAsV2 } from "./world-info.ts";
 
 export interface LiftOptions {
   /** Apply the Appendix F readings (SillyTavern and RisuAI settings) as judgements. Default true. */
@@ -36,9 +37,13 @@ function liftLorebook(src: JsonObject, form: SourceForm, rec: Recorder): JsonObj
 export function liftJson(json: unknown, options: LiftOptions = {}): LiftResult {
   const detected = detect(json);
   const rec = new Recorder();
-  const src = tidyOwnNamespaces(json as JsonObject, detected.kind, detected.form, rec);
+  // World Info is first read as the V2 lorebook SillyTavern would make of it; the steps below take it from there.
+  const worldInfo = detected.form === "st-world-info";
+  const form: SourceForm = worldInfo ? "lorebook-v2" : detected.form;
+  const read = worldInfo ? worldInfoAsV2(json as JsonObject, rec) : (json as JsonObject);
+  const src = tidyOwnNamespaces(read, detected.kind, form, rec);
   let doc: JsonObject;
-  if (detected.kind === "lorebook") doc = liftLorebook(src, detected.form, rec);
+  if (detected.kind === "lorebook") doc = liftLorebook(src, form, rec);
   else if (detected.form === "v4") doc = readV4(src, detected.specVersion, rec);
   else {
     if (detected.form === "v2") {
@@ -49,7 +54,7 @@ export function liftJson(json: unknown, options: LiftOptions = {}): LiftResult {
   }
   if (options.appendixF !== false && detected.form !== "v4" && detected.form !== "lorebook-v4") {
     const sourceBook = detected.kind === "lorebook"
-      ? (detected.form === "lorebook-v2" ? src : dictOf(src.data))
+      ? (form === "lorebook-v2" ? src : dictOf(src.data))
       : dictOf(dictOf(src.data).character_book);
     const rows = listed(sourceBook.entries).filter(isObject);
     const book = detected.kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
diff --git a/packages/core/src/model.ts b/packages/core/src/model.ts
index a172b70..17d2b86 100644
--- a/packages/core/src/model.ts
+++ b/packages/core/src/model.ts
@@ -1,7 +1,7 @@
 import type { Json } from "./json.ts";
 import type { PatchOp } from "./patch.ts";
 
-export type SourceForm = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4";
+export type SourceForm = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4" | "st-world-info";
 export type ChangeKind = "mechanical" | "judgement" | "loss" | "info";
 
 /** Another value a judgement can take. `alternatives[0]` is what "reject" applies. */
```

- [ ] **Step 5: green.** `npx vitest run packages/core/test/world-info.test.ts packages/cli/test/world-info.test.ts packages/workspace/test/workspace.test.ts` → 3 files, 43 tests passed. `pnpm typecheck` → exit 0 (this is the check that `packages/workspace/src/types.ts`, `packages/cli/src/report.ts`, `apps/web/src/list/filter.ts` (`formLabel`) and `apps/web/src/list/CardList.tsx` take the new `SourceForm` member unchanged). `pnpm test` → 117 files, 1617 passed, 8 skipped.

- [ ] **Step 6: the CLI by hand.** `pnpm build && node packages/cli/dist/main.js inspect fixtures/world-info/saltmarsh.json` → exit 0 and:

```
fixtures/world-info/saltmarsh.json
  container  json; payloads: json-file (chosen)
  form       st-world-info
  name       
  upgrade    14 mechanicals, 5 judgements, 0 losss, 3 infos
```

`node packages/cli/dist/main.js upgrade fixtures/world-info/saltmarsh.json -o "$(mktemp -d)"` → exit 2, "skipped, 5 judgements need review", one line per entry (`/data/entries/0` … `/data/entries/4`); with `--guesses accept` → exit 0, `saltmarsh.v4.json` written, and `validate` on it prints `ok`.

- [ ] **Step 7: commit.**

```bash
git add fixtures/world-info/saltmarsh.json packages/core/src/lift/world-info.ts packages/core/src/model.ts packages/core/src/detect.ts packages/core/src/lift/lift.ts packages/core/test/world-info.test.ts packages/cli/test/world-info.test.ts packages/workspace/test/workspace.test.ts
git commit -m "Core: read SillyTavern World Info (st-world-info form, world-info lift step)"
```

### Task 1: Core: lint rules `repeated-text` and `remote-image-link`

**Goal:** Two warning rules in the one-file-per-rule registry: `repeated-text` (the same sentence of 8+ words in two of a card's fields, or in a field and a lorebook entry) and `remote-image-link` (Markdown/HTML/CSS that makes a frontend fetch a picture over http(s)), neither with a quick fix, shown by CLI `validate` and the web Problems panel alike.

**Files:**
- Create: `packages/core/src/validate/rules/repeated-text.ts`, `packages/core/src/validate/rules/remote-image-link.ts`
- Modify: `packages/core/src/validate/lint.ts` (register both, before `unresolvedJudgement`)
- Test: `packages/core/test/lint-text.test.ts` (new), `packages/cli/test/inspect-validate.test.ts` (one test added); `packages/core/test/lint-rules.test.ts` and `packages/core/test/validate.test.ts` unchanged (they must still pass)

**Acceptance Criteria:**
- [ ] `repeated-text`: places in this order — `description`, `personality`, `scenario`, `system_prompt`, `post_history_instructions`, `first_mes`, each `alternate_greetings[i]`, each `group_only_greetings[i]`, `mes_example`, `appearance`, then each lorebook entry's `content` (its leading decorator run left aside). Sentences split after `.`/`!`/`?`/`…` + whitespace and at line breaks; normalised to lower case, punctuation removed (`{{char}}`/`{{user}}` kept whole), whitespace runs as one space; only sentences of ≥ 8 words count (7 never).
- [ ] One `warning` per (earlier, later) place pair with a shared sentence, on the later place's pointer: `This sentence also appears in <earlier>: “<first shared sentence, as written in the later place, cut to 60 characters + …>”`, plus ` (and N more repeated sentence[s])` when there are more; `<earlier>` is the field name or `alternate_greetings[1]`-style. Entry–entry pairs, a sentence repeated inside one field, `creator_notes`, translations, non-string values, a standalone lorebook, and any text over 200,000 characters are not checked. No `fix`.
- [ ] `remote-image-link`: a `warning` per text holding `![…](http(s)://…)`, `<img … src=…>` with an http(s) URL in double, single or no quotes in any case, or CSS `url(http(s)://…)` (any quotes); in `description`, `personality`, `scenario`, `system_prompt`, `post_history_instructions`, `first_mes`, `mes_example`, `appearance`, `creator_notes`, every greeting, the same in each `data.localizations.<tag>`, each entry's `content` and each entry translation's `content`. `data:`, `embeded://`, `ccdefault:`, relative paths, plain links and bare URLs are not reported.
- [ ] Message for one host: `Shows a picture from <host> — the frontend fetches it when this is displayed, so <host> sees who reads the card`; for several (each once, in order): `Shows pictures from a, b — the frontend fetches them when this is displayed, so those sites see who reads the card`. Hosts only: no user, password, port, path or query. No `fix`.
- [ ] `lint-rules.test.ts` (one file per rule, each module exporting only its rule) passes; the golden corpus's warnings in `validate.test.ts` are unchanged (neither rule fires on any golden input).
- [ ] `ccedit validate` on a V4 card with both problems exits 0 and prints `warning /data/scenario This sentence also appears in description: … [repeated-text]` and `warning /data/scenario Shows a picture from maps.example.net … [remote-image-link]`, never the URL's query.

**Verify:** `npx vitest run packages/core/test/lint-text.test.ts packages/core/test/lint-rules.test.ts packages/core/test/validate.test.ts packages/cli/test/inspect-validate.test.ts` → 4 files, 61 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → 118 files, 1640 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: failing tests.** Create `packages/core/test/lint-text.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { quickFix, RULES } from "../src/validate/index.ts";
import { book, card, entry, found, withEntries } from "./helpers/lint.ts";

const rule = (id: string) => RULES.find((r) => r.id === id)!;
/** Eight words, a sentence of its own. */
const S8 = "The old lighthouse keeper counts every passing ship.";
const S8b = "Salt wind carries the smell of tar across town.";

describe("repeated-text (warning)", () => {
  const ID = "repeated-text";
  test("a sentence of 8 words in two fields: one warning on the later field, naming the earlier", () => {
    const doc = card({ description: `Intro here. ${S8}`, scenario: `${S8} Something else entirely.` });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/scenario",
      message: "This sentence also appears in description: “The old lighthouse keeper counts every passing ship.”" }]);
  });
  test("7 words is not reported; 8 is", () => {
    expect(found(card({ description: "One two three four five six seven.", personality: "One two three four five six seven." }), ID)).toEqual([]);
    expect(found(card({ description: "One two three four five six seven eight.", personality: "One two three four five six seven eight." }), ID)).toHaveLength(1);
  });
  test("normalised: case, punctuation and runs of whitespace; {{char}} and {{user}} kept", () => {
    const a = "{{char}} smiles at {{user}}, then pours the tea slowly.";
    const b = "{{CHAR}}   SMILES at {{user}} -- then pours the tea, slowly!";
    expect(found(card({ description: a, first_mes: b }), ID).map((d) => d.path)).toEqual(["/data/first_mes"]);
    // {{char}} and {{user}} are not the same word, nor are they the bare words.
    expect(found(card({ description: a, first_mes: a.replace("{{user}}", "{{char}}") }), ID)).toEqual([]);
    expect(found(card({ description: a, first_mes: a.replace("{{char}}", "char") }), ID)).toEqual([]);
  });
  test("sentences split at . ! ? and line breaks", () => {
    const doc = card({ description: `Short one!\n${S8}\nAnother short?`, mes_example: `<START>\n${S8}` });
    expect(found(doc, ID).map((d) => d.path)).toEqual(["/data/mes_example"]);
  });
  test("greetings: each one a place, named by its index", () => {
    const doc = card({ first_mes: "Hello.", alternate_greetings: ["Hi.", S8], group_only_greetings: [S8] });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/group_only_greetings/0",
      message: `This sentence also appears in alternate_greetings[1]: “${S8}”` }]);
  });
  test("a field and a lorebook entry's content (its decorators left aside); entries are not compared with each other", () => {
    const doc = withEntries(entry({ id: "a", content: `@@depth 2\n\n${S8}` }), entry({ id: "b", content: S8 }));
    expect(found(doc, ID)).toEqual([]);
    (doc.data as Record<string, unknown>).description = S8;
    expect(found(doc, ID).map((d) => d.path)).toEqual(["/data/character_book/entries/0/content", "/data/character_book/entries/1/content"]);
  });
  test("one diagnostic per place pair, citing the first repeat and counting the others", () => {
    const third = "Every evening the fishermen mend their nets on the quay.";
    const doc = card({ description: `${S8} ${S8b} ${third}`, personality: `${third} ${S8b} ${S8}` , scenario: S8 });
    const d = found(doc, ID);
    expect(d.map((x) => [x.path, x.message])).toEqual([
      ["/data/personality", `This sentence also appears in description: “Every evening the fishermen mend their nets on the quay.” (and 2 more repeated sentences)`],
      ["/data/scenario", `This sentence also appears in description: “${S8}”`],
      ["/data/scenario", `This sentence also appears in personality: “${S8}”`],
    ]);
  });
  test("a long sentence is cut at 60 characters in the message", () => {
    const long = "This particular sentence is clearly much longer than sixty characters in total length.";
    const [d] = found(card({ description: long, scenario: long }), ID);
    expect(d!.message).toBe(`This sentence also appears in description: “${long.slice(0, 60)}…”`);
  });
  test("the same sentence twice in one field, creator_notes, translations and non-text values are not checked", () => {
    expect(found(card({ description: `${S8} ${S8}` }), ID)).toEqual([]);
    expect(found(card({ description: S8, creator_notes: S8 }), ID)).toEqual([]);
    expect(found(card({ description: S8, localizations: { fr: { description: S8, scenario: S8 } } }), ID)).toEqual([]);
    expect(found(card({ description: S8, alternate_greetings: [5, null] as never }), ID)).toEqual([]);
  });
  test("a field over 200,000 characters is not checked", () => {
    const filler = "word ".repeat(40_000); // 200,000 characters
    expect(found(card({ description: S8, scenario: `${S8}\n${filler}` }), ID)).toEqual([]);
    expect(found(card({ description: S8, scenario: `${S8}\n${filler.slice(0, 199_000)}` }), ID)).toHaveLength(1);
  });
  test("a standalone lorebook has no fields to compare", () => {
    expect(found(book(entry({ id: "a", content: S8 }), entry({ id: "b", content: S8 })), ID, "lorebook")).toEqual([]);
  });
  test("no quick fix", () => {
    const doc = card({ description: S8, scenario: S8 });
    expect(rule(ID).fix).toBeUndefined();
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toBeUndefined();
  });
});

describe("remote-image-link (warning)", () => {
  const ID = "remote-image-link";
  const message = (host: string) => `Shows a picture from ${host} — the frontend fetches it when this is displayed, so ${host} sees who reads the card`;
  test("a Markdown image", () => {
    expect(found(card({ description: "Look: ![a cat](https://img.example.com/cat.png?user=42&t=9)" }), ID)).toEqual([
      { rule: ID, severity: "warning", path: "/data/description", message: message("img.example.com") },
    ]);
    expect(found(card({ description: "![x]( http://plain.example.org/a.gif )" }), ID).map((d) => d.message)).toEqual([message("plain.example.org")]);
  });
  test("an HTML <img>: any quoting, any case", () => {
    for (const html of [
      `<img src="https://a.example/x.png">`,
      `<img alt='x' src='https://a.example/x.png'/>`,
      `<IMG SRC=https://a.example/x.png>`,
      `<img\n  class="big"\n  src = "HTTPS://A.EXAMPLE/x.png" >`,
    ]) expect(found(card({ first_mes: html }), ID).map((d) => d.message), html).toEqual([message("a.example")]);
  });
  test("a CSS url()", () => {
    for (const css of [`<div style="background: url(https://bg.example/b.jpg)">`, `<style>.x{background-image:url('http://bg.example/b.jpg')}</style>`, `url( "https://bg.example/b.jpg" )`]) {
      expect(found(card({ scenario: css }), ID).map((d) => d.message), css).toEqual([message("bg.example")]);
    }
  });
  test("data:, embeded://, ccdefault: and relative paths are not reported; nor are plain links", () => {
    const text = [
      "![a](data:image/png;base64,AAAA)", `<img src="embeded://assets/icon/images/a.png">`, "![b](ccdefault:)",
      "![c](images/c.png)", `<img src="/local/d.png">`, "url(./e.png)", "[a link](https://example.com/page)", "https://example.com/f.png",
    ].join("\n");
    expect(found(card({ description: text }), ID)).toEqual([]);
  });
  test("each host once per field, in order; the message names hosts only, never the path or query", () => {
    const [d] = found(card({ description: "![a](https://one.example/a.png?secret=1) ![b](https://two.example/b.png) <img src=\"https://user:pw@one.example:8080/c.png\">" }), ID);
    expect(d!.message).toBe("Shows pictures from one.example, two.example — the frontend fetches them when this is displayed, so those sites see who reads the card");
    expect(d!.message).not.toMatch(/secret|a\.png|user|pw|8080/);
  });
  test("every place: fields, creator_notes, greetings, entries, and translations of each", () => {
    const img = "![x](https://h.example/x.png)";
    const doc = withEntries(entry({ id: "a", content: `@@depth 1\n\n${img}`, localizations: { fr: { content: img } } }));
    Object.assign(doc.data as object, {
      description: img, personality: img, scenario: img, system_prompt: img, post_history_instructions: img, first_mes: img,
      mes_example: img, appearance: img, creator_notes: img, alternate_greetings: ["hi", img], group_only_greetings: [img],
      localizations: { de: { description: img, creator_notes: img, alternate_greetings: [img] } },
    });
    expect(found(doc, ID).map((d) => d.path)).toEqual([
      "/data/description", "/data/personality", "/data/scenario", "/data/system_prompt", "/data/post_history_instructions",
      "/data/first_mes", "/data/mes_example", "/data/appearance", "/data/creator_notes",
      "/data/alternate_greetings/1", "/data/group_only_greetings/0",
      "/data/localizations/de/description", "/data/localizations/de/creator_notes", "/data/localizations/de/alternate_greetings/0",
      "/data/character_book/entries/0/content", "/data/character_book/entries/0/localizations/fr/content",
    ]);
  });
  test("a standalone lorebook's entries", () => {
    expect(found(book(entry({ content: `<img src="https://h.example/x.png">` })), ID, "lorebook").map((d) => d.path)).toEqual(["/data/entries/0/content"]);
  });
  test("no quick fix", () => {
    const doc = card({ description: "![x](https://h.example/x.png)" });
    expect(rule(ID).fix).toBeUndefined();
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toBeUndefined();
  });
});
```

Apply to `packages/cli/test/inspect-validate.test.ts` (`git apply`):

```diff
diff --git a/packages/cli/test/inspect-validate.test.ts b/packages/cli/test/inspect-validate.test.ts
index e8e4eb2..6e3a117 100644
--- a/packages/cli/test/inspect-validate.test.ts
+++ b/packages/cli/test/inspect-validate.test.ts
@@ -56,6 +56,19 @@ describe("validate", () => {
     expect(r.code).toBe(1);
     expect(r.out).toMatch(/\/data\/rating .*\[schema\]/);
   });
+  test("repeated-text and remote-image-link are reported, as warnings (exit 0)", async () => {
+    const w = await workspace();
+    const four = join(w.inDir, "four.json");
+    const sentence = "The old lighthouse keeper counts every passing ship.";
+    await v4File(four, (d) => Object.assign(d, { description: sentence, scenario: `${sentence} ![map](https://maps.example.net/m.png?id=7)` }));
+    const r = await cliKeeping([four], "validate", four);
+    expect(r.code).toBe(0);
+    expect(r.out).toMatch(/\/data\/scenario .*This sentence also appears in description.*\[repeated-text\]/);
+    expect(r.out).toMatch(/\/data\/scenario .*Shows a picture from maps\.example\.net .*\[remote-image-link\]/);
+    expect(r.out).not.toContain("id=7");
+    const json = JSON.parse((await cliKeeping([four], "validate", "--json", four)).out) as { diagnostics: { rule: string; severity: string }[] }[];
+    expect(json[0]!.diagnostics.map((d) => [d.rule, d.severity])).toEqual([["repeated-text", "warning"], ["remote-image-link", "warning"]]);
+  });
   test("non-V4 and unreadable", async () => {
     const w = await workspace();
     const bad = join(w.inDir, "bad.json");
```

- [ ] **Step 2: run them; they fail.** `npx vitest run packages/core/test/lint-text.test.ts packages/cli/test/inspect-validate.test.ts` → 18 failed, 16 passed: 17 of the 20 `lint-text` tests fail (the three that expect no diagnostics pass; in the two "no quick fix" tests `rule(ID)` is undefined, so `.fix` throws a `TypeError`), and the new CLI test fails (no `[repeated-text]` line).

- [ ] **Step 3: implement.** Create `packages/core/src/validate/rules/repeated-text.ts` with exactly:

```ts
import { splitV4 } from "../../decorators.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "repeated-text";
/** The card's own text, in the order places are compared (spec §6); greetings slot in after first_mes. */
const BEFORE_GREETINGS = ["description", "personality", "scenario", "system_prompt", "post_history_instructions", "first_mes"];
const GREETINGS = ["alternate_greetings", "group_only_greetings"];
const AFTER_GREETINGS = ["mes_example", "appearance"];
/** Shorter sentences are not reported. */
const MIN_WORDS = 8;
/** A text longer than this is not scanned. */
const MAX_CHARS = 200_000;
const QUOTE_CHARS = 60;

interface Place {
  /** Diagnostic pointer. */
  path: string;
  /** How a message names it. */
  label: string;
  entry: boolean;
  /** Normalised sentence → its first original text, in the order they appear. */
  sentences: Map<string, string>;
}

/** Lower case, punctuation removed ({{char}} and {{user}} kept whole), runs of whitespace as one space. */
function normalise(sentence: string): string {
  return sentence
    .toLowerCase()
    .replace(/\{\{(char|user)\}\}|[^\p{L}\p{N}\s]/gu, (m, macro: string | undefined) => (macro ? m : ""))
    .replace(/\s+/g, " ")
    .trim();
}

/** The text's sentences of MIN_WORDS words or more, keyed by their normal form. */
function sentencesOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.split(/(?<=[.!?…])\s+|\n+/)) {
    const sentence = raw.trim();
    const key = normalise(sentence);
    if (key.split(" ").length >= MIN_WORDS && !out.has(key)) out.set(key, sentence);
  }
  return out;
}

function places(doc: Parameters<LintRule["check"]>[0], kind: "card" | "lorebook"): Place[] {
  const out: Place[] = [];
  const add = (path: string, label: string, text: unknown, entry = false) => {
    if (typeof text === "string" && text.length <= MAX_CHARS) out.push({ path, label, entry, sentences: sentencesOf(text) });
  };
  const data = cardData(doc, kind);
  if (!data) return [];
  for (const key of BEFORE_GREETINGS) add(pointer("data", key), key, data[key]);
  for (const key of GREETINGS) {
    const list = data[key];
    if (Array.isArray(list)) list.forEach((g, i) => add(pointer("data", key, i), `${key}[${i}]`, g));
  }
  for (const key of AFTER_GREETINGS) add(pointer("data", key), key, data[key]);
  for (const { entry, path } of entriesOf(doc, kind)) {
    if (typeof entry.content === "string") add(`${path}/content`, path, splitV4(entry.content).body, true);
  }
  return out;
}

const quote = (s: string): string => {
  const chars = Array.from(s);
  return chars.length > QUOTE_CHARS ? `${chars.slice(0, QUOTE_CHARS).join("")}…` : s;
};

/** The same sentence of 8 or more words in two of the card's fields, or in a field and a lorebook entry (spec §6).
 * Which copy should go is the author's call, so there is no quick fix. */
export const repeatedText: LintRule = {
  id: ID,
  check(doc, kind) {
    const all = places(doc, kind);
    const out: Diagnostic[] = [];
    all.forEach((later, j) => {
      for (const earlier of all.slice(0, j)) {
        if (earlier.entry && later.entry) continue;
        const shared = [...later.sentences].filter(([key]) => earlier.sentences.has(key));
        if (!shared.length) continue;
        const more = shared.length - 1;
        out.push({ rule: ID, severity: "warning", path: later.path,
          message: `This sentence also appears in ${earlier.label}: “${quote(shared[0]![1])}”${more ? ` (and ${more} more repeated sentence${more === 1 ? "" : "s"})` : ""}` });
      }
    });
    return out;
  },
};
```

Create `packages/core/src/validate/rules/remote-image-link.ts` with exactly:

```ts
import { dictOf, isObject, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "remote-image-link";
const TEXTS = [
  "description", "personality", "scenario", "system_prompt", "post_history_instructions", "first_mes", "mes_example", "appearance", "creator_notes",
];
const GREETINGS = ["alternate_greetings", "group_only_greetings"];

/** Where text makes a frontend load a picture: a Markdown image, an HTML <img src>, a CSS url(). Group 1, 2 or 3
 * is the http(s) URL. */
const PATTERNS = [
  /!\[[^\]]*\]\(\s*<?(https?:\/\/[^\s)>]+)/gi,
  /<img\b[^>]*?\bsrc\s*=\s*(?:"(https?:\/\/[^"]*)"|'(https?:\/\/[^']*)'|(https?:\/\/[^\s>]+))/gi,
  /\burl\(\s*(?:"(https?:\/\/[^"]*)"|'(https?:\/\/[^']*)'|(https?:\/\/[^\s)]+))/gi,
];
/** The host of an http(s) URL: no user, password, port, path or query. */
const HOST = /^https?:\/\/(?:[^@/?#\s]*@)?(\[[^\]]*\]|[^:/?#\s]+)/i;

/** The hosts the text loads pictures from, each once, in order of first appearance. */
function pictureHosts(text: string): string[] {
  const found: { at: number; host: string }[] = [];
  for (const pattern of PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      const url = m[1] ?? m[2] ?? m[3] ?? "";
      const host = HOST.exec(url)?.[1]?.toLowerCase();
      if (host) found.push({ at: m.index, host });
    }
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.host))];
}

function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, unknown][] {
  const out: [string, unknown][] = [];
  const holder = (at: string[], h: JsonObject) => {
    for (const key of TEXTS) out.push([pointer(...at, key), h[key]]);
    for (const key of GREETINGS) {
      const list = h[key];
      if (Array.isArray(list)) list.forEach((g, i) => out.push([pointer(...at, key, i), g]));
    }
  };
  const data = cardData(doc, kind);
  if (data) {
    holder(["data"], data);
    for (const [tag, loc] of Object.entries(dictOf(data.localizations))) if (isObject(loc)) holder(["data", "localizations", tag], loc);
  }
  for (const { entry, path } of entriesOf(doc, kind)) {
    out.push([`${path}/content`, entry.content]);
    for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
      if (isObject(loc)) out.push([`${path}${pointer("localizations", tag, "content")}`, loc.content]);
    }
  }
  return out;
}

/** Text that makes a frontend fetch a picture from the web when it is shown (spec §7): that host learns who reads
 * the card. The editor never downloads it, so there is no quick fix. */
export const remoteImageLink: LintRule = {
  id: ID,
  check(doc, kind) {
    return texts(doc, kind).flatMap(([path, text]): Diagnostic[] => {
      if (typeof text !== "string") return [];
      const hosts = pictureHosts(text);
      if (!hosts.length) return [];
      const message = hosts.length === 1
        ? `Shows a picture from ${hosts[0]} — the frontend fetches it when this is displayed, so ${hosts[0]} sees who reads the card`
        : `Shows pictures from ${hosts.join(", ")} — the frontend fetches them when this is displayed, so those sites see who reads the card`;
      return [{ rule: ID, severity: "warning", path, message }];
    });
  },
};
```

Apply to `packages/core/src/validate/lint.ts` (`git apply`):

```diff
diff --git a/packages/core/src/validate/lint.ts b/packages/core/src/validate/lint.ts
index 3220dd6..a5d7d98 100644
--- a/packages/core/src/validate/lint.ts
+++ b/packages/core/src/validate/lint.ts
@@ -14,6 +14,8 @@ import { inlineMissingAlt } from "./rules/inline-missing-alt.ts";
 import { legacyPlaceholder } from "./rules/legacy-placeholder.ts";
 import { mainIconCount } from "./rules/main-icon-count.ts";
 import { regexKeyInvalid } from "./rules/regex-key-invalid.ts";
+import { remoteImageLink } from "./rules/remote-image-link.ts";
+import { repeatedText } from "./rules/repeated-text.ts";
 import { scriptPatternInvalid } from "./rules/script-pattern-invalid.ts";
 import { staleTranslation } from "./rules/stale-translation.ts";
 import { unresolvedJudgement } from "./rules/unresolved-judgement.ts";
@@ -36,6 +38,8 @@ export const RULES: readonly LintRule[] = [
   inlineMissingAlt,
   scriptPatternInvalid,
   regexKeyInvalid,
+  repeatedText,
+  remoteImageLink,
   unresolvedJudgement,
 ];
 
```

Keep `normalise` and `pictureHosts` unexported: `lint-rules.test.ts` requires each rule module to export only its rule.

- [ ] **Step 4: green.** `npx vitest run packages/core/test/lint-text.test.ts packages/cli/test/inspect-validate.test.ts` → 34 passed. `npx vitest run packages/core/test/lint-rules.test.ts packages/core/test/validate.test.ts packages/core/test/purity.test.ts` → 3 files, 89 tests passed (the corpus warnings list in `validate.test.ts` is unchanged: neither rule fires on a golden input).

- [ ] **Step 5: whole suite.** `pnpm typecheck` → exit 0. `pnpm test` → 118 files, 1640 passed, 8 skipped. (Under heavy machine load a jsdom test in `apps/web/test/` can time out or race — `locales.test.tsx` "add a locale" was seen once; rerun it alone: it passes. The two rules don't touch web code.)

- [ ] **Step 6: the CLI by hand.** Build a V4 card with both problems and validate it:

```bash
pnpm build
d=$(mktemp -d)
node --input-type=module -e '
import { liftJson, writeV4 } from "./packages/core/dist/index.js";
import { writeFileSync } from "node:fs";
const s = "The old lighthouse keeper counts every passing ship.";
const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "C", description: s, scenario: s + " ![m](https://maps.example.net/m.png?id=7)" } });
writeFileSync(process.argv[1], writeV4(doc, { assets: {} }, "json").bytes);' "$d/c.json"
node packages/cli/dist/main.js validate "$d/c.json"; echo "exit $?"
```

→

```
…/c.json: warning /data/scenario This sentence also appears in description: “The old lighthouse keeper counts every passing ship.” [repeated-text]
…/c.json: warning /data/scenario Shows a picture from maps.example.net — the frontend fetches it when this is displayed, so maps.example.net sees who reads the card [remote-image-link]
exit 0
```

- [ ] **Step 7: commit.**

```bash
git add packages/core/src/validate/rules/repeated-text.ts packages/core/src/validate/rules/remote-image-link.ts packages/core/src/validate/lint.ts packages/core/test/lint-text.test.ts packages/cli/test/inspect-validate.test.ts
git commit -m "Core: lint rules repeated-text and remote-image-link"
```

### Task 2: Web: sort the card list

**Goal:** A **Sort** select beside the search box orders the card list by Name (the default: today's order, `Workspace.summaries()` sorts by name, then id), Last edited, Creator, Problems or Source form, through a pure `sortSummaries` over `CardSummary` values, remembered in `localStorage` (`ccedit.sort`) with every access in try/catch.

**Files:**
- Modify: `apps/web/src/list/filter.ts` (`SortKey`, `DEFAULT_SORT`, `SORT_OPTIONS`, `isSortKey`, `sortSummaries`, `loadSort`, `saveSort`), `apps/web/src/list/CardList.tsx` (Sort select; list = `sortSummaries(filterSummaries(…))`)
- Create / Test: `apps/web/test/sort.test.tsx`

**Acceptance Criteria:**
- [ ] `sortSummaries(list, key)` returns a new array and leaves `list` unchanged: `edited` newest `updatedAt` first; `name` A–Z with `localeCompare(…, undefined, { sensitivity: "base", numeric: true })` ("Card 9" before "card 10", "Élan" = "elan"); `creator` A–Z with blank creators last; `problems` most errors, then most pending; `form` by source form; ties by name, then id; an unknown key sorts as `DEFAULT_SORT` (`"name"`, controller ruling: today's order).
- [ ] `sortSummaries(filterSummaries(list, f), key)` filters, then sorts.
- [ ] The list's filter group shows a select labelled **Sort** with options "Last edited", "Name", "Creator", "Problems", "Source form" (values `edited`, `name`, `creator`, `problems`, `form`), initially `name`.
- [ ] Choosing an option reorders the rows and writes `localStorage["ccedit.sort"]`; a fresh `CardList` starts with the saved choice. Missing, unknown or throwing storage reads as `name`; a throwing `setItem` is swallowed (no alert) and the choice still applies for the page.
- [ ] In a read-only tab the Sort select is enabled and sorts.

**Verify:** `npx vitest run apps/web/test/sort.test.tsx` → 1 file, 13 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → all passed (119 files, 1661 tests with the web builds present; without them 8 of those are skipped).

**Steps:**

- [ ] **Step 1: failing tests.** `apps/web/test/sort.test.tsx` — Create with exactly:

```tsx
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryStore, Workspace, type CardSummary } from "@ccedit/workspace";
import { CardList } from "../src/list/CardList.tsx";
import { DEFAULT_SORT, NO_FILTER, filterSummaries, loadSort, saveSort, sortSummaries, type SortKey } from "../src/list/filter.ts";
import { importCard, renderReadOnly, renderWithWorkspace, v1Card, v2Card } from "./helpers.tsx";

const s = (id: string, over: Partial<CardSummary> = {}): CardSummary => ({
  id, kind: "card", name: id, creator: "", form: "v2", pending: 0, errors: 0, updatedAt: "2026-11-01T00:00:00.000Z", hasImage: false, ...over,
});
const ids = (list: readonly CardSummary[]) => list.map((x) => x.id);

describe("sortSummaries", () => {
  test("edited: newest first, ties by name then id", () => {
    const list = [
      s("a", { name: "Bea", updatedAt: "2026-11-01T00:00:00.000Z" }),
      s("b", { name: "Ann", updatedAt: "2026-11-03T00:00:00.000Z" }),
      s("d", { name: "Cid", updatedAt: "2026-11-02T00:00:00.000Z" }),
      s("c", { name: "Cid", updatedAt: "2026-11-02T00:00:00.000Z" }),
    ];
    expect(ids(sortSummaries(list, "edited"))).toEqual(["b", "c", "d", "a"]);
  });

  test("name (the default, today's order): A–Z ignoring case and accents, numbers in number order, ties by id", () => {
    expect(DEFAULT_SORT).toBe("name");
    const list = [s("1", { name: "card 10" }), s("2", { name: "Card 9" }), s("3", { name: "Élan" }), s("4", { name: "elan" }), s("0", { name: "zed" })];
    expect(ids(sortSummaries(list, "name"))).toEqual(["2", "1", "3", "4", "0"]);
  });

  test("creator: A–Z, cards with no creator last, ties by name", () => {
    const list = [s("a", { name: "A", creator: "" }), s("b", { name: "B", creator: "zoe" }), s("c", { name: "C", creator: "Amy" }),
      s("d", { name: "D", creator: "  " }), s("e", { name: "E", creator: "amy" })];
    expect(ids(sortSummaries(list, "creator"))).toEqual(["c", "e", "b", "a", "d"]);
  });

  test("problems: most errors first, then most pending judgements, then name", () => {
    const list = [s("a", { name: "A" }), s("b", { name: "B", pending: 3 }), s("c", { name: "C", errors: 1 }),
      s("d", { name: "D", errors: 1, pending: 2 }), s("e", { name: "E", errors: 4 })];
    expect(ids(sortSummaries(list, "problems"))).toEqual(["e", "d", "c", "b", "a"]);
  });

  test("form: by source form, then name", () => {
    const list = [s("a", { name: "Z", form: "v3" }), s("b", { name: "Y", form: "v1" }), s("c", { name: "X", form: "v3" }), s("d", { name: "W", form: "lorebook-v2" })];
    expect(ids(sortSummaries(list, "form"))).toEqual(["d", "b", "c", "a"]);
  });

  test("does not change its input, and composes with filterSummaries (filter, then sort)", () => {
    const list = [s("a", { name: "Bea", creator: "x" }), s("b", { name: "Ann", creator: "y" }), s("c", { name: "Al", creator: "x" })];
    const before = ids(list);
    const shown = sortSummaries(filterSummaries(list, { ...NO_FILTER, search: "x" }), "name");
    expect(ids(shown)).toEqual(["c", "a"]);
    expect(ids(list)).toEqual(before);
    expect(sortSummaries([], "name")).toEqual([]);
  });

  test("an unknown key sorts as the default", () => {
    const list = [s("b", { name: "Bo", updatedAt: "2026-11-01T00:00:00.000Z" }), s("a", { name: "Al", updatedAt: "2026-11-02T00:00:00.000Z" })];
    expect(ids(sortSummaries(list, "nonsense" as SortKey))).toEqual(["a", "b"]);
  });
});

describe("the sort choice in localStorage", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  test("missing or unknown reads as the default; a saved key reads back", () => {
    expect(loadSort()).toBe("name");
    localStorage.setItem("ccedit.sort", "sideways");
    expect(loadSort()).toBe("name");
    saveSort("creator");
    expect(localStorage.getItem("ccedit.sort")).toBe("creator");
    expect(loadSort()).toBe("creator");
  });

  test("storage that throws means the default, and saving does not throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(loadSort()).toBe("name");
    expect(() => saveSort("name")).not.toThrow();
  });
});

describe("the Sort select", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  /** Three cards imported in the order Zed, Amy, Bob: last edited first is Bob, Amy, Zed. */
  async function three() {
    let t = 0;
    const workspace = await Workspace.open({ store: new MemoryStore(), now: () => `2026-11-0${++t}T00:00:00.000Z` });
    await importCard(workspace, v2Card({ name: "Zed", creator: "Kim" }), "zed.json");
    await importCard(workspace, v1Card("Amy", ""), "amy.json");
    await importCard(workspace, v2Card({ name: "Bob", creator: "Al" }), "bob.json");
    return workspace;
  }
  const names = () => within(screen.getByRole("list", { name: "Cards" })).getAllByText(/^(Zed|Amy|Bob)$/).map((e) => e.textContent);

  test("defaults to Name (today's order); choosing Last edited reorders and is remembered", async () => {
    const workspace = await three();
    const { unmount } = await renderWithWorkspace(workspace, <CardList />);
    const select = await screen.findByRole("combobox", { name: "Sort" });
    expect((select as HTMLSelectElement).value).toBe("name");
    expect([...(select as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["Last edited", "Name", "Creator", "Problems", "Source form"]);
    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
    await userEvent.setup().selectOptions(select, "edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
    expect(localStorage.getItem("ccedit.sort")).toBe("edited");
    unmount();
    await renderWithWorkspace(workspace, <CardList />);
    expect((await screen.findByRole("combobox", { name: "Sort" }) as HTMLSelectElement).value).toBe("edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
  });

  test("creator order puts the card with no creator last; sorting composes with search", async () => {
    const workspace = await three();
    await renderWithWorkspace(workspace, <CardList />);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByRole("combobox", { name: "Sort" }), "creator");
    await waitFor(() => expect(names()).toEqual(["Bob", "Zed", "Amy"]));
    await user.type(screen.getByRole("searchbox", { name: "Search name or creator" }), "b");
    await waitFor(() => expect(names()).toEqual(["Bob"]));
  });

  test("throwing storage: the default order, and choosing still works for the page", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const workspace = await three();
    await renderWithWorkspace(workspace, <CardList />);
    const select = await screen.findByRole("combobox", { name: "Sort" });
    expect((select as HTMLSelectElement).value).toBe("name");
    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
    await userEvent.setup().selectOptions(select, "edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("read-only: the Sort select stays enabled and sorts", async () => {
    const workspace = await three();
    await renderReadOnly(workspace, <CardList />);
    await waitFor(() => expect(screen.getByRole("button", { name: "New" })).toHaveProperty("disabled", true));
    const select = screen.getByRole("combobox", { name: "Sort" });
    expect(select).toHaveProperty("disabled", false);
    await userEvent.setup().selectOptions(select, "edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
  });
});
```

- [ ] **Step 2: run them red.** `npx vitest run apps/web/test/sort.test.tsx` → 13 failed (`loadSort` / `sortSummaries` are not functions; no combobox named "Sort").

- [ ] **Step 3: `sortSummaries` and the stored choice.** `apps/web/src/list/filter.ts` — apply (`git apply`):

```diff
diff --git a/apps/web/src/list/filter.ts b/apps/web/src/list/filter.ts
index 0a975e1..378f170 100644
--- a/apps/web/src/list/filter.ts
+++ b/apps/web/src/list/filter.ts
@@ -15,3 +15,56 @@ export function filterSummaries(list: readonly CardSummary[], f: ListFilter): Ca
 }
 
 export const formLabel = (form: SourceForm): string => `${form} → V4`;
+
+/** §2: the card list's sort orders. "edited" is newest first. The default is "name", the order the list had before
+ * sorting existed (Workspace.summaries(): name, then id). */
+export type SortKey = "edited" | "name" | "creator" | "problems" | "form";
+export const DEFAULT_SORT: SortKey = "name";
+export const SORT_OPTIONS: readonly { key: SortKey; label: string }[] = [
+  { key: "edited", label: "Last edited" },
+  { key: "name", label: "Name" },
+  { key: "creator", label: "Creator" },
+  { key: "problems", label: "Problems" },
+  { key: "form", label: "Source form" },
+];
+
+const byText = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
+const byId = (a: CardSummary, b: CardSummary): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
+const noCreator = (s: CardSummary): number => (s.creator.trim() === "" ? 1 : 0);
+
+const ORDERS: Record<SortKey, (a: CardSummary, b: CardSummary) => number> = {
+  edited: (a, b) => (a.updatedAt > b.updatedAt ? -1 : a.updatedAt < b.updatedAt ? 1 : 0),
+  name: () => 0,
+  creator: (a, b) => noCreator(a) - noCreator(b) || byText(a.creator.trim(), b.creator.trim()),
+  problems: (a, b) => b.errors - a.errors || b.pending - a.pending,
+  form: (a, b) => byText(a.form, b.form),
+};
+
+export const isSortKey = (v: unknown): v is SortKey => typeof v === "string" && Object.hasOwn(ORDERS, v);
+
+/** A sorted copy of `list` (no card is loaded); ties go by name, then id, so the order is stable. Compose as
+ * sortSummaries(filterSummaries(list, f), key). An unknown key sorts as DEFAULT_SORT. */
+export function sortSummaries(list: readonly CardSummary[], key: SortKey): CardSummary[] {
+  const order = ORDERS[isSortKey(key) ? key : DEFAULT_SORT];
+  return [...list].sort((a, b) => order(a, b) || byText(a.name, b.name) || byId(a, b));
+}
+
+const SORT_STORAGE_KEY = "ccedit.sort";
+
+/** The remembered sort; missing, unknown or unreadable storage (private window, blocked) is the default. */
+export function loadSort(): SortKey {
+  try {
+    const v = localStorage.getItem(SORT_STORAGE_KEY);
+    return isSortKey(v) ? v : DEFAULT_SORT;
+  } catch {
+    return DEFAULT_SORT;
+  }
+}
+
+export function saveSort(key: SortKey): void {
+  try {
+    localStorage.setItem(SORT_STORAGE_KEY, key);
+  } catch {
+    // Storage may be blocked; the choice then lasts for this page only.
+  }
+}
```

- [ ] **Step 4: the Sort select.** `apps/web/src/list/CardList.tsx` — apply (`git apply`):

```diff
diff --git a/apps/web/src/list/CardList.tsx b/apps/web/src/list/CardList.tsx
index 678959a..f1056e3 100644
--- a/apps/web/src/list/CardList.tsx
+++ b/apps/web/src/list/CardList.tsx
@@ -6,7 +6,7 @@ import { useRun } from "../panels/useRun.ts";
 import { useLock, useSelection, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
 import { VirtualList } from "../layout/VirtualList.tsx";
 import { Thumbnail } from "./Thumbnail.tsx";
-import { NO_FILTER, filterSummaries, formLabel, type ListFilter } from "./filter.ts";
+import { NO_FILTER, SORT_OPTIONS, filterSummaries, formLabel, isSortKey, loadSort, saveSort, sortSummaries, type ListFilter, type SortKey } from "./filter.ts";
 
 const ROW_HEIGHT = 56;
 
@@ -33,6 +33,7 @@ export function CardList() {
   const { readOnly } = useLock();
   const selection = useSelection();
   const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
+  const [sort, setSort] = useState<SortKey>(loadSort);
   const [confirming, setConfirming] = useState(false);
   const [removeError, setRemoveError] = useState<string | undefined>();
   const { error: newError, run, clear: clearNewError } = useRun();
@@ -41,7 +42,7 @@ export function CardList() {
   useEffect(() => { if (readOnly) setConfirming(false); }, [readOnly]);
 
   const all = summaries ?? [];
-  const shown = useMemo(() => filterSummaries(all, filter), [all, filter]);
+  const shown = useMemo(() => sortSummaries(filterSummaries(all, filter), sort), [all, filter, sort]);
   const forms = useMemo(() => [...new Set(all.map((s) => s.form))].sort() as SourceForm[], [all]);
   const checked = new Set(selection.selected);
   const checkedCards = all.filter((s) => checked.has(s.id));
@@ -75,6 +76,12 @@ export function CardList() {
       <div className="list-filters" role="group" aria-label="Filter cards">
         <input type="search" aria-label="Search name or creator" placeholder="Search name or creator"
           value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
+        <label>
+          Sort{" "}
+          <select value={sort} onChange={(e) => { const key = e.target.value; if (isSortKey(key)) { setSort(key); saveSort(key); } }}>
+            {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
+          </select>
+        </label>
         <label><input type="checkbox" checked={filter.needsReview} onChange={(e) => setFilter({ ...filter, needsReview: e.target.checked })} /> Needs review</label>
         <label><input type="checkbox" checked={filter.hasErrors} onChange={(e) => setFilter({ ...filter, hasErrors: e.target.checked })} /> Has errors</label>
         <label>
```

- [ ] **Step 5: green.** `npx vitest run apps/web/test/sort.test.tsx` → 13 passed. `pnpm typecheck` → exit 0. `pnpm test` → all passed. `pnpm build:web && pnpm build:offline` → exit 0; `CI=1 npx playwright test` → all passed, 4 skipped.

- [ ] **Commit.** `git add -A && git commit -m "Web: sort the card list (Name by default; Last edited, Creator, Problems, Source form)"`

### Task 3: Web: import a folder

**Goal:** **Import folder…** (an `<input type="file" webkitdirectory multiple>`) and dropping a folder anywhere read a folder's card files read-only, skip and count everything else (dot paths, other extensions, phase 5 card folders, listed once), import in batches of 20 through `workspace.importFiles` with a progress line and Cancel, check storage first, and end with the §3 summary sentence (pluralised: "1 card", "1 other file"; after Cancel prefixed "Cancelled after N of M files. "). The drop walk lives in its own module, `drop-entries.ts`, so `folder.ts` stays pure (accepted additions).

**Files:**
- Create: `apps/web/src/list/folder.ts` (pure: `FOLDER_BATCH`, `FolderPick`, `pickFolderFiles`, `folderSummary`), `apps/web/src/list/drop-entries.ts` (the drop entries API walk: `dropEntries`, `readDropped`, `FolderFile`, `FolderFailure`)
- Modify: `apps/web/src/list/ImportZone.tsx` (whole file given), `apps/web/src/styles/app.css` (`.notice-card-folder`)
- Test: `apps/web/test/folder.test.ts`, `apps/web/test/folder-import.test.tsx`

**Acceptance Criteria:**
- [ ] `pickFolderFiles` takes `.json`/`.png`/`.apng`/`.charx` (any case, any depth) in path order; skips every path with a segment starting with "." and every other file; skips every file under a folder holding `ccedit-folder.json` and lists that folder once (outermost only) in `cardFolders`; a file named `ccedit-folder.json` is never a card; `cards.length + skipped` = files given.
- [ ] `folderSummary` gives "Imported 271 cards; 30 already in the workspace; 11 failed; 41 other files skipped" (singular "1 card", "1 other file").
- [ ] **Import folder…** sits beside Import; its input has the `webkitdirectory` attribute and `multiple`; it is disabled (button and input) in a read-only tab, as Import is, and while an import runs.
- [ ] Cards are read and passed to `workspace.importFiles` 20 at a time in path order (45 cards → calls of 20, 20, 5); a `role="status"` line reads "Importing 20 of 45…" with **Cancel**, which stops before the next batch; the summary then starts "Cancelled after 20 of 45 files. ".
- [ ] Duplicates and failures are listed per file as today; a file that can't be read fails with "it couldn't be read: <reason>" and the rest go on; each card folder is listed as "‹path›: a card folder — pack it with `ccedit pack`".
- [ ] Before starting, `workspace.usage()` is compared with the cards' total size; when it may not fit a dialog "These cards may not fit" offers **Stop** (nothing imported; "Nothing was imported.") or **Import anyway**; no usage figure (memory mode) means no dialog.
- [ ] Dropping a folder walks it with `webkitGetAsEntry()` and directory readers (read until an empty batch) and imports as Import folder… does; an item with no entry is "not a file or folder this browser can read"; a directory reader error fails that folder with "the folder couldn't be read: <reason>"; a drop of files only goes the old way (one `importFiles` call, no summary).
- [ ] No write-back API anywhere (the existing `no-write-back` test stays green).

**Verify:** `npx vitest run apps/web/test/folder.test.ts apps/web/test/folder-import.test.tsx` → 2 files, 19 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → all passed.

**Steps:**

- [ ] **Step 1: failing tests.** `apps/web/test/folder.test.ts` — Create with exactly:

```ts
import { describe, expect, test } from "vitest";
import { FOLDER_BATCH, folderSummary, pickFolderFiles } from "../src/list/folder.ts";

const f = (path: string) => ({ path, file: new File(["x"], path.slice(path.lastIndexOf("/") + 1)) });
const pick = (...paths: string[]) => {
  const files = paths.map(f);
  const r = pickFolderFiles(files);
  return { ...r, cards: r.cards.map((c) => paths[files.findIndex((x) => x.file === c)]) };
};

describe("pickFolderFiles", () => {
  test("takes .json, .png, .apng and .charx at any depth, any case, in path order", () => {
    const r = pick("top/b.PNG", "top/sub/deep/c.charx", "top/a.json", "top/sub/d.APng", "top/z.Json");
    expect(r.cards).toEqual(["top/a.json", "top/b.PNG", "top/sub/d.APng", "top/sub/deep/c.charx", "top/z.Json"]);
    expect(r.skipped).toBe(0);
    expect(r.cardFolders).toEqual([]);
  });

  test("other files and every path with a dot segment are skipped and counted", () => {
    const r = pick("top/a.json", "top/notes.txt", "top/.DS_Store", "top/.git/config.json", "top/sub/.hidden.png", "top/png", "top/x.json.bak");
    expect(r.cards).toEqual(["top/a.json"]);
    expect(r.skipped).toBe(6);
  });

  test("a folder holding ccedit-folder.json is skipped whole and listed once, outermost only", () => {
    const r = pick(
      "top/a.json",
      "top/chars/Aria.v4/ccedit-folder.json", "top/chars/Aria.v4/card.json", "top/chars/Aria.v4/picture.png",
      "top/chars/Aria.v4/lorebook/inner/ccedit-folder.json", "top/chars/Aria.v4/lorebook/inner/book.json",
      "top/Book.v4/ccedit-folder.json", "top/Book.v4/book.json",
      "top/chars/Aria.v4-not/card.json",
    );
    expect(r.cards).toEqual(["top/a.json", "top/chars/Aria.v4-not/card.json"]);
    expect(r.cardFolders).toEqual(["top/Book.v4", "top/chars/Aria.v4"]);
    expect(r.skipped).toBe(7);
  });

  test("a ccedit-folder.json under a dot folder or with no folder is only a skipped file", () => {
    const r = pick(".trash/x/ccedit-folder.json", ".trash/x/card.json", "ccedit-folder.json", "a.json");
    expect(r.cards).toEqual(["a.json"]);
    expect(r.cardFolders).toEqual([]);
    expect(r.skipped).toBe(3);
  });

  test("nothing given, nothing picked", () => {
    expect(pickFolderFiles([])).toEqual({ cards: [], skipped: 0, cardFolders: [] });
  });
});

describe("folderSummary", () => {
  test("the §3 sentence, with singular forms", () => {
    expect(folderSummary({ imported: 271, duplicates: 30, failed: 11, skipped: 41 }))
      .toBe("Imported 271 cards; 30 already in the workspace; 11 failed; 41 other files skipped");
    expect(folderSummary({ imported: 1, duplicates: 0, failed: 0, skipped: 1 }))
      .toBe("Imported 1 card; 0 already in the workspace; 0 failed; 1 other file skipped");
    expect(FOLDER_BATCH).toBe(20);
  });
});
```

`apps/web/test/folder-import.test.tsx` — Create with exactly:

```tsx
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ImportZone } from "../src/list/ImportZone.tsx";
import { encode, openWorkspace, renderReadOnly, renderWithWorkspace, v1Card, v2Card } from "./helpers.tsx";

afterEach(() => vi.restoreAllMocks());

/** A File as a webkitdirectory input gives it: webkitRelativePath is the path under (and including) the picked folder. */
function picked(path: string, content: Uint8Array | string = "x"): File {
  const file = new File([content as BlobPart], path.slice(path.lastIndexOf("/") + 1));
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}
const card = (path: string, name: string) => picked(path, encode(v1Card(name)));
const folderInput = () => screen.getByTestId("import-folder-input") as HTMLInputElement;
const summary = () => screen.findByText(/^(Cancelled after \d+ of \d+ files\. )?Imported \d+ cards?;/);

async function setup() {
  const workspace = await openWorkspace();
  await renderWithWorkspace(workspace, <ImportZone />);
  return { workspace, user: userEvent.setup() };
}

describe("Import folder…", () => {
  test("is a read-only directory input beside Import", async () => {
    await setup();
    const input = folderInput();
    expect(input.type).toBe("file");
    expect(input.hasAttribute("webkitdirectory")).toBe(true);
    expect(input.multiple).toBe(true);
    expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", false);
  });

  test("imports the cards, skips and lists the rest, and sums it up", async () => {
    const { workspace, user } = await setup();
    await workspace.importFiles([{ name: "old.json", bytes: encode(v1Card("Dup")) }]);
    await user.upload(folderInput(), [
      card("lib/b.json", "Bee"),
      card("lib/sub/a.json", "Ay"),
      picked("lib/dup.json", encode(v1Card("Dup"))),
      picked("lib/broken.json", "{ not json"),
      picked("lib/.DS_Store"),
      picked("lib/readme.txt"),
      picked("lib/Aria.v4/ccedit-folder.json", "{}"),
      picked("lib/Aria.v4/card.json", "{}"),
    ]);
    expect((await summary()).textContent).toBe("Imported 2 cards; 1 already in the workspace; 1 failed; 4 other files skipped");
    const names = (await workspace.summaries()).map((s) => s.name).sort();
    expect(names).toEqual(["Ay", "Bee", "Dup"]);
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(within(problems).getByText(/a card folder — pack it with/).closest("li")!.textContent).toMatch(/lib\/Aria\.v4: a card folder — pack it with ccedit pack/);
    expect(within(problems).getByText("broken.json").closest("li")!.textContent).toMatch(/couldn't be imported/);
    expect(within(problems).getByText("dup.json").closest("li")!.textContent).toMatch(/is already in the workspace/);
    expect(folderInput().value).toBe("");
  });

  test("reads and imports in batches of 20, in path order, with a progress line; Cancel stops before the next batch", async () => {
    const { workspace, user } = await setup();
    const files = Array.from({ length: 45 }, (_, i) => card(`many/c${String(i).padStart(2, "0")}.json`, `Card ${i}`));
    const real = workspace.importFiles.bind(workspace);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const spy = vi.spyOn(workspace, "importFiles").mockImplementation(async (batch) => {
      await gate;
      return real(batch);
    });
    await user.upload(folderInput(), [...files].reverse());
    expect((await screen.findByText("Importing 20 of 45…")).getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => release());
    expect((await summary()).textContent).toBe("Cancelled after 20 of 45 files. Imported 20 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0].map((f) => f.name)).toEqual(files.slice(0, 20).map((f) => f.name));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  test("without Cancel every batch runs: 20, 20 and 5", async () => {
    const { workspace, user } = await setup();
    const spy = vi.spyOn(workspace, "importFiles");
    await user.upload(folderInput(), Array.from({ length: 45 }, (_, i) => card(`many/c${String(i).padStart(2, "0")}.json`, `Card ${i}`)));
    expect((await summary()).textContent).toBe("Imported 45 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(spy.mock.calls.map((c) => c[0].length)).toEqual([20, 20, 5]);
  });

  test("a file that can't be read fails with its reason and the import goes on", async () => {
    const { user } = await setup();
    const bad = card("lib/bad.json", "Bad");
    Object.defineProperty(bad, "arrayBuffer", { value: () => Promise.reject(new Error("the disk went away")) });
    await user.upload(folderInput(), [bad, card("lib/good.json", "Good")]);
    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 1 failed; 0 other files skipped");
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(within(problems).getByText("bad.json").closest("li")!.textContent).toMatch(/couldn't be imported: it couldn't be read: the disk went away/);
  });

  test("when the cards may not fit in storage, a dialog asks first: Stop imports nothing", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    const spy = vi.spyOn(workspace, "importFiles");
    await user.upload(folderInput(), [card("lib/a.json", "Ay"), card("lib/b.json", "Bee")]);
    const dialog = await screen.findByRole("dialog", { name: "These cards may not fit" });
    expect(dialog.textContent).toMatch(/this browser's storage has about 10 B free/);
    await user.click(within(dialog).getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Nothing was imported.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });

  test("…and Import anyway goes on", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    await user.upload(folderInput(), [card("lib/a.json", "Ay"), card("lib/b.json", "Bee")]);
    await user.click(within(await screen.findByRole("dialog", { name: "These cards may not fit" })).getByRole("button", { name: "Import anyway" }));
    expect((await summary()).textContent).toBe("Imported 2 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
  });

  test("enough room, or no figure (memory mode): no dialog", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 0, quota: 10_000_000 });
    await user.upload(folderInput(), [card("lib/a.json", "Ay")]);
    expect((await summary()).textContent).toMatch(/^Imported 1 card;/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("read-only: Import folder… is disabled", async () => {
    const workspace = await openWorkspace();
    await renderReadOnly(workspace, <ImportZone />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", true));
    expect(folderInput().disabled).toBe(true);
  });
});

// The drop entries API (FileSystemEntry), faked: jsdom has none.
type Fake = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string; file?: unknown; createReader?: unknown };
const fileEntry = (path: string, file: File): Fake => ({
  isFile: true, isDirectory: false, name: file.name, fullPath: `/${path}`, file: (ok: (f: File) => void) => ok(file),
});
const dirEntry = (path: string, children: Fake[]): Fake => ({
  isFile: false, isDirectory: true, name: path.slice(path.lastIndexOf("/") + 1), fullPath: `/${path}`,
  // readEntries hands out a few entries per call, then [] (as browsers do).
  createReader: () => {
    let at = 0;
    return { readEntries: (ok: (e: Fake[]) => void) => { const part = children.slice(at, at + 2); at += 2; ok(part); } };
  },
});
const plain = (name: string, value: unknown) => new File([encode(value) as BlobPart], name);

function drop(items: { entry: Fake | null; file: File | null }[]) {
  const dataTransfer = {
    types: ["Files"],
    files: items.map((i) => i.file).filter((f): f is File => f !== null),
    items: items.map((i) => ({ kind: "file", webkitGetAsEntry: () => i.entry, getAsFile: () => i.file })),
  };
  const e = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "dataTransfer", { value: dataTransfer });
  act(() => void window.dispatchEvent(e));
  return e;
}

describe("dropping a folder", () => {
  test("walks the folder through directory readers and imports as Import folder… does", async () => {
    const { workspace } = await setup();
    const folder = dirEntry("lib", [
      fileEntry("lib/a.json", plain("a.json", v1Card("Ay"))),
      fileEntry("lib/.DS_Store", plain(".DS_Store", "")),
      dirEntry("lib/sub", [fileEntry("lib/sub/b.json", plain("b.json", v1Card("Bee"))), fileEntry("lib/sub/c.txt", plain("c.txt", ""))]),
      dirEntry("lib/Aria.v4", [fileEntry("lib/Aria.v4/ccedit-folder.json", plain("ccedit-folder.json", {})), fileEntry("lib/Aria.v4/card.json", plain("card.json", {}))]),
      fileEntry("lib/d.json", plain("d.json", v1Card("Dee"))),
    ]);
    const e = drop([{ entry: folder, file: new File([], "lib") }]);
    expect(e.defaultPrevented).toBe(true);
    expect((await summary()).textContent).toBe("Imported 3 cards; 0 already in the workspace; 0 failed; 4 other files skipped");
    expect((await workspace.summaries()).map((s) => s.name).sort()).toEqual(["Ay", "Bee", "Dee"]);
    expect(screen.getByText(/a card folder — pack it with/).closest("li")!.textContent).toMatch(/lib\/Aria\.v4: a card folder/);
  });

  test("an item the browser gives no entry for is reported; the rest of the drop goes on", async () => {
    const { workspace } = await setup();
    drop([
      { entry: null, file: new File([], "Mystery") },
      { entry: dirEntry("lib", [fileEntry("lib/a.json", plain("a.json", v1Card("Ay")))]), file: new File([], "lib") },
    ]);
    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 1 failed; 0 other files skipped");
    expect(screen.getByText("Mystery").closest("li")!.textContent).toMatch(/couldn't be imported: not a file or folder this browser can read/);
    expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Ay"]);
  });

  test("dropped files (no folder) still import as before, with no summary line", async () => {
    const { workspace } = await setup();
    const spy = vi.spyOn(workspace, "importFiles");
    const a = plain("aria.json", v2Card());
    drop([{ entry: fileEntry("aria.json", a), file: a }]);
    await waitFor(async () => expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Aria"]));
    expect(spy.mock.calls.map((c) => c[0].map((f) => f.name))).toEqual([["aria.json"]]);
    expect(screen.queryByText(/^Imported/)).toBeNull();
  });

  test("a failing directory reader fails that folder with its reason", async () => {
    await setup();
    const broken: Fake = { ...dirEntry("lib/locked", []), createReader: () => ({ readEntries: (_ok: unknown, fail: (e: Error) => void) => fail(new Error("permission denied")) }) };
    drop([{ entry: dirEntry("lib", [broken, fileEntry("lib/a.json", plain("a.json", v1Card("Ay")))]), file: new File([], "lib") }]);
    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 1 failed; 0 other files skipped");
    expect(screen.getByText("lib/locked").closest("li")!.textContent).toMatch(/couldn't be imported: the folder couldn't be read: permission denied/);
  });
});
```

- [ ] **Step 2: run them red.** `npx vitest run apps/web/test/folder.test.ts apps/web/test/folder-import.test.tsx` → folder.test.ts: `Failed to resolve import "../src/list/folder.ts"`; folder-import: 12 failed (`Unable to find an element by: [data-testid="import-folder-input"]`), 1 passed (the plain-files drop, today's behaviour).

- [ ] **Step 3: the pure selector.** `apps/web/src/list/folder.ts` — Create with exactly:

```ts
/** §3 folder import: which files of a picked or dropped folder are read as cards. Pure: paths in, choice out. */

/** Files are read and imported this many at a time, so memory stays bounded. */
export const FOLDER_BATCH = 20;

/** A phase 5 card folder holds this file; its whole subtree is skipped (pack it with `ccedit pack`). */
const CARD_FOLDER_META = "ccedit-folder.json";
const CARD_FILE = /\.(json|png|apng|charx)$/i;

export interface FolderPick { cards: File[]; skipped: number; cardFolders: string[] }

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The card files among `files` (paths relative to the picked folder, "/"-separated), in path order. Skipped and
 * counted in `skipped`: every other file (ccedit-folder.json included), every path with a segment starting with "." and every file under a card
 * folder (a folder holding ccedit-folder.json), each such folder listed once in `cardFolders` (outermost only).
 */
export function pickFolderFiles(files: readonly { path: string; file: File }[]): FolderPick {
  const segmentsOf = (path: string) => path.split("/").filter((s) => s !== "");
  const visible = files.filter((f) => !segmentsOf(f.path).some((s) => s.startsWith(".")));
  const metaFolders = visible
    .map((f) => segmentsOf(f.path))
    .filter((s) => s.length > 1 && s[s.length - 1] === CARD_FOLDER_META)
    .map((s) => s.slice(0, -1).join("/"))
    .sort(byPath);
  const inside = (path: string, folder: string) => path.startsWith(`${folder}/`);
  const cardFolders = metaFolders.filter((folder, i) => !metaFolders.slice(0, i).some((outer) => inside(folder, outer)));
  const isCard = (path: string) => {
    const s = segmentsOf(path);
    return CARD_FILE.test(path) && s[s.length - 1] !== CARD_FOLDER_META && !cardFolders.some((folder) => inside(s.join("/"), folder));
  };
  const cards = visible
    .filter((f) => isCard(f.path))
    .sort((a, b) => byPath(a.path, b.path));
  return { cards: cards.map((f) => f.file), skipped: files.length - cards.length, cardFolders };
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Imported 271 cards; 30 already in the workspace; 11 failed; 41 other files skipped" (§3). */
export function folderSummary(t: { imported: number; duplicates: number; failed: number; skipped: number }): string {
  return `Imported ${count(t.imported, "card", "cards")}; ${t.duplicates} already in the workspace; ${t.failed} failed; ${count(t.skipped, "other file", "other files")} skipped`;
}
```

- [ ] **Step 4: the drop entries walk.** `apps/web/src/list/drop-entries.ts` — Create with exactly:

```ts
/** §3: the files of a drop that holds folders, through the read-only drop entries API (webkitGetAsEntry and directory
 * readers). Nothing here can write: entries are only read. */

export interface FolderFile { path: string; file: File }
export interface FolderFailure { fileName: string; reason: string }

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Every entry of a directory: readEntries hands them out a few at a time until it gives an empty list. */
function readAll(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const reader = dir.createReader();
    const all: FileSystemEntry[] = [];
    const next = () => reader.readEntries((part) => {
      if (part.length === 0) resolve(all);
      else { all.push(...part); next(); }
    }, reject);
    next();
  });
}

const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject));

async function walk(entry: FileSystemEntry, out: { files: FolderFile[]; failed: FolderFailure[] }): Promise<void> {
  const path = entry.fullPath.replace(/^\/+/, "") || entry.name;
  if (entry.isDirectory) {
    let children: FileSystemEntry[];
    try {
      children = await readAll(entry as FileSystemDirectoryEntry);
    } catch (e) {
      out.failed.push({ fileName: path, reason: `the folder couldn't be read: ${message(e)}` });
      return;
    }
    for (const child of children) await walk(child, out);
  } else if (entry.isFile) {
    try {
      out.files.push({ path, file: await fileOf(entry as FileSystemFileEntry) });
    } catch (e) {
      out.failed.push({ fileName: path, reason: `it couldn't be read: ${message(e)}` });
    }
  }
}

/** The dropped items as entries, taken while the drop event lasts (the list is emptied after it). */
export function dropEntries(items: DataTransferItemList | undefined): { entry: FileSystemEntry | null; name: string }[] | undefined {
  const list = [...(items ?? [])].filter((i) => i.kind === "file");
  if (list.length === 0 || list.some((i) => typeof i.webkitGetAsEntry !== "function")) return undefined;
  return list.map((i) => ({ entry: i.webkitGetAsEntry(), name: i.getAsFile()?.name ?? "A dropped item" }));
}

/** Walk the dropped entries (folders at any depth); an item with no entry is "not a file or folder this browser can read". */
export async function readDropped(entries: readonly { entry: FileSystemEntry | null; name: string }[]): Promise<{ files: FolderFile[]; failed: FolderFailure[] }> {
  const out = { files: [] as FolderFile[], failed: [] as FolderFailure[] };
  for (const { entry, name } of entries) {
    if (entry === null) out.failed.push({ fileName: name, reason: "not a file or folder this browser can read" });
    else await walk(entry, out);
  }
  return out;
}
```

- [ ] **Step 5: ImportZone.** `apps/web/src/list/ImportZone.tsx` — replace the whole file with exactly:

```tsx
import { useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import type { CardId, ImportResult } from "@ccedit/workspace";
import { formatBytes } from "../layout/StatusBar.tsx";
import { useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
import { dropEntries, readDropped, type FolderFailure, type FolderFile } from "./drop-entries.ts";
import { FOLDER_BATCH, folderSummary, pickFolderFiles } from "./folder.ts";

interface Notice { key: string; kind: "failed" | "duplicate" | "card-folder"; fileName: string; text: string; existing?: CardId }
interface Ask { need: number; free: number; answer: (go: boolean) => void }

const isEditable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select, [contenteditable='true']") !== null);

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Read `files` into memory; one that can't be read fails with its reason and the rest go on. */
async function readFiles(files: readonly File[]): Promise<{ read: { name: string; bytes: Uint8Array }[]; failed: FolderFailure[] }> {
  const read: { name: string; bytes: Uint8Array }[] = [];
  const failed: FolderFailure[] = [];
  for (const f of files) {
    try {
      read.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    } catch (e) {
      failed.push({ fileName: f.name, reason: `it couldn't be read: ${message(e)}` });
    }
  }
  return { read, failed };
}

/** Import by drop anywhere (files or folders), the Import button (many files), Import folder… or pasted JSON (§5.1,
 * phase 6 §3). Never asks for write access: folders come only from a webkitdirectory input or the drop entries API. */
export function ImportZone() {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const selection = useSelection();
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | undefined>();
  const [summary, setSummary] = useState<string | undefined>();
  const [asking, setAsking] = useState<Ask | undefined>();
  const cancelled = useRef(false);
  const seq = useRef(0);

  const failedNotices = (failed: readonly FolderFailure[]): Notice[] =>
    failed.map((f) => ({ key: `n${++seq.current}`, kind: "failed", fileName: f.fileName, text: f.reason }));

  /** One importFiles call; its failures and duplicates become notices. */
  const importBatch = async (files: { name: string; bytes: Uint8Array }[]): Promise<ImportResult> => {
    let result: ImportResult;
    try {
      result = await workspace.importFiles(files);
    } catch (e) {
      result = { imported: [], duplicates: [], failed: files.map((f) => ({ fileName: f.name, reason: message(e) })) };
    }
    const next: Notice[] = [
      ...failedNotices(result.failed),
      ...result.duplicates.map((d): Notice => ({ key: `n${++seq.current}`, kind: "duplicate", fileName: d.fileName, text: "is already in the workspace", existing: d.existing })),
    ];
    if (next.length) setNotices((n) => [...n, ...next]);
    return result;
  };

  const readOnlyNotices = (names: readonly string[]) =>
    setNotices((n) => [...n, ...failedNotices(names.map((fileName) => ({ fileName, reason: "this tab is read-only" })))]);

  const run = async (files: { name: string; bytes: Uint8Array }[]) => {
    if (files.length === 0) return;
    if (readOnly) {
      readOnlyNotices(files.map((f) => f.name));
      return;
    }
    setBusy(true);
    let result: ImportResult;
    try {
      result = await importBatch(files);
    } finally {
      setBusy(false);
    }
    const first = result.imported[0];
    if (first !== undefined) selection.selectCard(first);
  };

  const fromFiles = async (list: FileList | readonly File[] | null) => {
    const files = [...(list ?? [])];
    await run(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  };

  /** Resolves true when the cards fit in storage, or the person chose to go on anyway. No figure (memory mode): true. */
  const fitsOrAsk = async (need: number): Promise<boolean> => {
    let usage: { used: number; quota: number } | undefined;
    try {
      usage = await workspace.usage();
    } catch {
      usage = undefined;
    }
    if (usage === undefined || need <= usage.quota - usage.used) return true;
    const free = Math.max(0, usage.quota - usage.used);
    return new Promise((answer) => setAsking({ need, free, answer }));
  };

  /** §3: the folder's card files in batches of FOLDER_BATCH, with progress, Cancel (before the next batch) and a summary. */
  const fromFolder = async (found: readonly FolderFile[], unreadable: readonly FolderFailure[] = []) => {
    const pick = pickFolderFiles(found);
    if (readOnly) {
      readOnlyNotices([...unreadable.map((f) => f.fileName), ...pick.cards.map((f) => f.name)]);
      return;
    }
    setSummary(undefined);
    const folderNotices = pick.cardFolders.map((folder): Notice => ({ key: `n${++seq.current}`, kind: "card-folder", fileName: folder, text: "" }));
    const start = [...failedNotices(unreadable), ...folderNotices];
    if (start.length) setNotices((n) => [...n, ...start]);
    if (!(await fitsOrAsk(pick.cards.reduce((n, f) => n + f.size, 0)))) {
      setSummary("Nothing was imported.");
      return;
    }
    const tally = { imported: 0, duplicates: 0, failed: unreadable.length, skipped: pick.skipped };
    const total = pick.cards.length;
    let done = 0;
    let first: CardId | undefined;
    cancelled.current = false;
    setBusy(true);
    try {
      while (done < total && !cancelled.current) {
        const batch = pick.cards.slice(done, done + FOLDER_BATCH);
        setProgress({ done: done + batch.length, total });
        const { read, failed } = await readFiles(batch);
        if (failed.length) setNotices((n) => [...n, ...failedNotices(failed)]);
        const result = read.length ? await importBatch(read) : { imported: [], duplicates: [], failed: [] };
        tally.imported += result.imported.length;
        tally.duplicates += result.duplicates.length;
        tally.failed += failed.length + result.failed.length;
        first ??= result.imported[0];
        done += batch.length;
      }
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
    setSummary(`${done < total ? `Cancelled after ${done} of ${total} files. ` : ""}${folderSummary(tally)}`);
    if (first !== undefined) selection.selectCard(first);
  };

  const fromDrop = async (entries: { entry: FileSystemEntry | null; name: string }[]) => {
    const { files, failed } = await readDropped(entries);
    await fromFolder(files, failed);
  };

  // Stable listeners that always see the latest handlers.
  const latest = useRef({ fromFiles, fromDrop, run });
  latest.current = { fromFiles, fromDrop, run };

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const onEnter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const onLeave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const onOver = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length && !e.dataTransfer?.items?.length) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      // Entries must be taken during the event. A folder, or an item with no entry, goes the folder way.
      const entries = dropEntries(e.dataTransfer.items);
      if (entries?.some(({ entry }) => entry === null || entry.isDirectory)) void latest.current.fromDrop(entries);
      else void latest.current.fromFiles(e.dataTransfer.files);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim().startsWith("{")) return;
      e.preventDefault();
      void latest.current.run([{ name: "pasted.json", bytes: new TextEncoder().encode(text) }]);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  const dismiss = (key: string) => setNotices((n) => n.filter((x) => x.key !== key));
  const answer = (go: boolean) => {
    asking?.answer(go);
    setAsking(undefined);
  };

  return (
    <div className="import-zone">
      <button type="button" onClick={() => input.current?.click()} disabled={readOnly || busy}>
        {busy ? "Importing…" : "Import"}
      </button>
      <input ref={input} type="file" multiple hidden data-testid="import-input" aria-label="Import card files"
        accept=".json,.png,.apng,.charx,application/json,image/png"
        onChange={(e) => { const files = e.target.files; void fromFiles(files).then(() => { e.target.value = ""; }); }} />
      <button type="button" onClick={() => folderInput.current?.click()} disabled={readOnly || busy}>Import folder…</button>
      {/* webkitdirectory picks a folder read-only; React has no prop for it, so it is set as an attribute. */}
      <input ref={(el) => { folderInput.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden
        data-testid="import-folder-input" aria-label="Import a folder of cards" disabled={readOnly}
        onChange={(e) => {
          const target = e.target;
          const found = [...(target.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
          target.value = "";
          void fromFolder(found);
        }} />
      <span className="hint">or drop files or folders anywhere, or paste card JSON</span>
      {progress !== undefined && (
        <p role="status" className="import-progress">
          Importing {progress.done} of {progress.total}…{" "}
          <button type="button" onClick={() => { cancelled.current = true; }}>Cancel</button>
        </p>
      )}
      {summary !== undefined && progress === undefined && (
        <p role="status" className="import-summary">
          <span>{summary}</span>{" "}
          <button type="button" className="link" onClick={() => setSummary(undefined)}>Dismiss</button>
        </p>
      )}
      {notices.length > 0 && (
        <ul className="import-notices" aria-label="Import problems">
          {notices.map((n) => (
            <li key={n.key} className={`notice notice-${n.kind}`}>
              <span aria-hidden="true">{n.kind === "failed" ? "✖" : "ℹ"}</span>{" "}
              {n.kind === "card-folder" ? (
                <span><strong>{n.fileName}</strong>: a card folder — pack it with <code>ccedit pack</code></span>
              ) : (
                <span>
                  <strong>{n.fileName}</strong> {n.kind === "failed" ? `couldn't be imported: ${n.text}` : n.text}
                </span>
              )}
              {n.existing !== undefined && (
                <button type="button" className="link" onClick={() => selection.selectCard(n.existing)}>Show</button>
              )}
              <button type="button" className="link" aria-label={`Dismiss ${n.fileName}`} onClick={() => dismiss(n.key)}>Dismiss</button>
            </li>
          ))}
        </ul>
      )}
      {dragging && <div className="drop-overlay" aria-hidden="true">Drop files or folders to import</div>}
      <Dialog.Root open={asking !== undefined} onOpenChange={(open) => { if (!open) answer(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>These cards may not fit</Dialog.Title>
            <Dialog.Description>
              The folder's cards come to {formatBytes(asking?.need ?? 0)}, and this browser's storage has about{" "}
              {formatBytes(asking?.free ?? 0)} free. Cards that don't fit fail and are listed; the rest are imported.
            </Dialog.Description>
            <div className="dialog-buttons">
              <button type="button" onClick={() => answer(false)}>Stop</button>
              <button type="button" onClick={() => answer(true)}>Import anyway</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
```

`apps/web/src/styles/app.css` — apply (`git apply`):

```diff
diff --git a/apps/web/src/styles/app.css b/apps/web/src/styles/app.css
index 2a7c25b..6ced320 100644
--- a/apps/web/src/styles/app.css
+++ b/apps/web/src/styles/app.css
@@ -37,7 +37,7 @@ label { display: inline-flex; gap: 4px; align-items: center; }
 .import-notices { list-style: none; padding: 0; margin: 0; width: 100%; }
 .notice { display: flex; gap: 6px; align-items: baseline; padding: 4px 6px; border-radius: var(--radius); margin-bottom: 4px; }
 .notice-failed { background: var(--error-bg); color: var(--error-text); }
-.notice-duplicate { background: var(--info-bg); color: var(--info-text); }
+.notice-duplicate, .notice-card-folder { background: var(--info-bg); color: var(--info-text); }
 .drop-overlay { position: fixed; inset: 0; display: grid; place-items: center; background: color-mix(in srgb, var(--accent) 20%, transparent); font-size: 20px; pointer-events: none; z-index: 10; }
 
 .list-filters, .list-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
```

- [ ] **Step 6: green.** `npx vitest run apps/web/test/folder.test.ts apps/web/test/folder-import.test.tsx` → 19 passed. `pnpm typecheck` → exit 0. `pnpm test` → all passed (121 files, 1680 tests with the web builds present). `pnpm build:web && pnpm build:offline` → exit 0; `CI=1 npx playwright test` → all passed, 4 skipped.

- [ ] **Commit.** `git add -A && git commit -m "Web: import a folder (webkitdirectory input and folder drop, batches of 20, progress and Cancel, storage check)"`

### Task 4: Web: full-size picture dialog

**Goal:** Clicking a card's thumbnail in the list, or a picture in the Assets tab, opens `PictureDialog` (the app's Radix dialog) with Fit / 100%, pixel and file size, "This picture can't be shown" for a picture that won't decode, Escape to close and focus returned; it works read-only and revokes only its own blob URL. A list thumbnail with a picture becomes its own button, so clicking it opens the picture instead of selecting the card (accepted).

**Files:**
- Create: `apps/web/src/picture/PictureDialog.tsx` (`PictureDialog`, `pictureType`)
- Modify: `apps/web/src/list/CardList.tsx` (thumbnail button, dialog), `apps/web/src/editor/AssetsTab.tsx` (`usePreviews` returns `{ url, bytes }`, preview button, dialog), `apps/web/src/styles/app.css`
- Test: `apps/web/test/picture.test.tsx`; `apps/web/test/assets-tab.test.tsx` (its read-only test exempts the view buttons)

**Acceptance Criteria:**
- [ ] `PictureDialog({ open, onOpenChange, bytes, label })` is a dialog named `label` with an `<img alt={label}>` from its own blob URL (type from `pictureType`), buttons **Fit** (pressed by default; class `picture fit`) and **100%** (class `picture natural`), the file size and, once loaded, "W × H pixels · size"; with `bytes` undefined it says "Loading the picture…".
- [ ] A decode error shows "This picture can't be shown (size)." and no image.
- [ ] Its blob URL is revoked when it closes or unmounts; the list's and the tab's own URLs are never revoked by it.
- [ ] In the list, a card with a picture has a button "View the picture of ‹name› full size" (the thumbnail) outside the row's open button; it opens "Picture of ‹name›" without selecting the card; Escape closes it and focus returns to that button. Cards without a picture keep the letter inside the open button.
- [ ] In the Assets tab, every previewed picture (the main picture, embedded image assets, `data:` images) is a button "View ‹name› full size" opening "‹name› (‹type›)"; a web picture has none.
- [ ] Both work in a read-only tab (the view buttons stay enabled; every other Assets button stays disabled).

**Verify:** `npx vitest run apps/web/test/picture.test.tsx apps/web/test/assets-tab.test.tsx` → 2 files, 16 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → all passed.

**Steps:**

- [ ] **Step 1: failing tests.** `apps/web/test/picture.test.tsx` — Create with exactly:

```tsx
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { textChunk, writeChunks } from "@ccedit/core";
import { CardList } from "../src/list/CardList.tsx";
import { AssetsTab } from "../src/editor/AssetsTab.tsx";
import { PictureDialog, pictureType } from "../src/picture/PictureDialog.tsx";
import { encode, importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

/** A 1×1 PNG (IDAT as a stored zlib block); `card` goes in a ccv3 chunk. */
function png(card?: unknown): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const raw = [0, 255, 0, 0, 255];
  let s1 = 1;
  let s2 = 0;
  for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
  return writeChunks([
    { type: "IHDR", data: new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]) },
    { type: "IDAT", data: idat },
    ...(card === undefined ? [] : [textChunk("ccv3", encode(card).toBase64())]),
    { type: "IEND", data: new Uint8Array() },
  ]);
}

let n = 0;
let made: Blob[] = [];
beforeEach(() => {
  made = [];
  vi.stubGlobal("URL", Object.assign(globalThis.URL, {
    createObjectURL: vi.fn((b: Blob) => { made.push(b); return `blob:pic-${++n}`; }),
    revokeObjectURL: vi.fn(),
  }));
});
afterEach(() => vi.unstubAllGlobals());

const revoked = () => (URL.revokeObjectURL as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
const loaded = (img: HTMLElement, width: number, height: number) => {
  Object.defineProperty(img, "naturalWidth", { value: width });
  Object.defineProperty(img, "naturalHeight", { value: height });
  fireEvent.load(img);
};

describe("PictureDialog", () => {
  test("Fit by default, 100% on request; pixel and file size; its own blob URL revoked when it closes", async () => {
    const bytes = png();
    const onOpenChange = vi.fn();
    const { rerender } = render(<PictureDialog open bytes={bytes} label="Picture of Aria" onOpenChange={onOpenChange} />);
    const dialog = screen.getByRole("dialog", { name: "Picture of Aria" });
    const img = within(dialog).getByRole("img", { name: "Picture of Aria" });
    const url = img.getAttribute("src")!;
    expect(url).toMatch(/^blob:pic-/);
    expect(made.at(-1)!.type).toBe("image/png");
    expect(within(dialog).getByText(`${bytes.length} B`)).toBeTruthy();
    loaded(img, 640, 480);
    expect(within(dialog).getByText(`640 × 480 pixels · ${bytes.length} B`)).toBeTruthy();
    const fit = within(dialog).getByRole("button", { name: "Fit" });
    const full = within(dialog).getByRole("button", { name: "100%" });
    expect(fit.getAttribute("aria-pressed")).toBe("true");
    expect(img.className).toBe("picture fit");
    fireEvent.click(full);
    expect(full.getAttribute("aria-pressed")).toBe("true");
    expect(fit.getAttribute("aria-pressed")).toBe("false");
    expect(img.className).toBe("picture natural");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(revoked()).not.toContain(url);
    rerender(<PictureDialog open={false} bytes={bytes} label="Picture of Aria" onOpenChange={onOpenChange} />);
    expect(revoked()).toContain(url);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a picture that won't decode: \"This picture can't be shown\" with its file size", () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    render(<PictureDialog open bytes={bytes} label="Broken" onOpenChange={() => undefined} />);
    fireEvent.error(screen.getByRole("img", { name: "Broken" }));
    const dialog = screen.getByRole("dialog", { name: "Broken" });
    expect(within(dialog).getByText("This picture can't be shown (5 B).")).toBeTruthy();
    expect(within(dialog).queryByRole("img")).toBeNull();
  });

  test("while the bytes load it says so", () => {
    render(<PictureDialog open bytes={undefined} label="Later" onOpenChange={() => undefined} />);
    expect(within(screen.getByRole("dialog", { name: "Later" })).getByText("Loading the picture…")).toBeTruthy();
    expect(made).toEqual([]);
  });

  test("pictureType reads the file's signature", () => {
    const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
    expect(pictureType(png())).toBe("image/png");
    expect(pictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(pictureType(new Uint8Array(ascii("GIF89a")))).toBe("image/gif");
    expect(pictureType(new Uint8Array(ascii("RIFF\0\0\0\0WEBPVP8 ")))).toBe("image/webp");
    expect(pictureType(new Uint8Array(ascii("\0\0\0\x1cftypavif")))).toBe("image/avif");
    expect(pictureType(new TextEncoder().encode(" <?xml version=\"1.0\"?><svg xmlns=\"http://www.w3.org/2000/svg\"/>"))).toBe("image/svg+xml");
    expect(pictureType(new Uint8Array([1, 2, 3]))).toBe("");
  });
});

describe("from the card list", () => {
  async function listWithPicture(readOnly = false) {
    const workspace = await openWorkspace();
    await workspace.importFiles([{ name: "pic.png", bytes: png({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic" } }) }]);
    await importCard(workspace, v4Card({ name: "Plain" }), "plain.json");
    await (readOnly ? renderReadOnly : renderWithWorkspace)(workspace, <CardList />);
    return workspace;
  }

  test("the thumbnail opens the picture full size; Escape closes it and focus returns to the thumbnail", async () => {
    await listWithPicture();
    const user = userEvent.setup();
    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
    // The thumbnail is decorative (alt=""), so it is found by tag, not by role.
    await waitFor(() => expect(thumb.querySelector("img")?.getAttribute("src")).toMatch(/^blob:pic-/));
    const thumbUrl = thumb.querySelector("img")!.getAttribute("src")!;
    expect(screen.queryByRole("button", { name: "View the picture of Plain full size" })).toBeNull();
    await user.click(thumb);
    const dialog = await screen.findByRole("dialog", { name: "Picture of Pic" });
    const img = await within(dialog).findByRole("img", { name: "Picture of Pic" });
    const url = img.getAttribute("src")!;
    expect(url).not.toBe(thumbUrl);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "View the picture of Pic full size" }));
    expect(revoked()).toContain(url);
    expect(revoked()).not.toContain(thumbUrl);
    // Opening the picture didn't open the card.
    expect(screen.getByRole("button", { name: /^Pic/ }).getAttribute("aria-current")).toBeNull();
  });

  test("works in a read-only tab", async () => {
    await listWithPicture(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "New" })).toHaveProperty("disabled", true));
    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
    expect(thumb).toHaveProperty("disabled", false);
    await userEvent.setup().click(thumb);
    expect(await within(await screen.findByRole("dialog", { name: "Picture of Pic" })).findByRole("img", { name: "Picture of Pic" })).toBeTruthy();
  });
});

describe("from the Assets tab", () => {
  const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  async function assets(readOnly = false) {
    const workspace = await openWorkspace();
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic", assets: [
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "emotion", uri: `data:image/png;base64,${DOT}`, name: "dot", ext: "png" },
      { type: "background", uri: "https://x.test/bg.png", name: "bg", ext: "png" },
    ] } };
    const id = (await workspace.importFiles([{ name: "pic.png", bytes: png(card) }])).imported[0]!;
    await (readOnly ? renderReadOnly : renderWithWorkspace)(workspace, <AssetsTab id={id} />);
    return { workspace, id };
  }

  test("the main picture and an inline picture open full size; a web picture has nothing to open", async () => {
    const { workspace, id } = await assets();
    const user = userEvent.setup();
    const main = await screen.findByRole("group", { name: "main (icon)" });
    await user.click(await within(main).findByRole("button", { name: "View main full size" }));
    let dialog = await screen.findByRole("dialog", { name: "main (icon)" });
    expect(made.at(-1)!.size).toBe((await workspace.image(id))!.length);
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(within(main).getByRole("button", { name: "View main full size" }));

    const dot = screen.getByRole("group", { name: "dot (emotion)" });
    await user.click(within(dot).getByRole("button", { name: "View dot full size" }));
    dialog = await screen.findByRole("dialog", { name: "dot (emotion)" });
    expect(made.at(-1)!.size).toBe(Uint8Array.fromBase64(DOT).length);
    expect(within(dialog).getByText(`${Uint8Array.fromBase64(DOT).length} B`)).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(within(screen.getByRole("group", { name: "bg (background)" })).queryByRole("button", { name: /full size/ })).toBeNull();
  });

  test("works in a read-only tab", async () => {
    await assets(true);
    const main = await screen.findByRole("group", { name: "main (icon)" });
    const open = await within(main).findByRole("button", { name: "View main full size" });
    await waitFor(() => expect(within(main).getByRole("button", { name: "Remove" })).toHaveProperty("disabled", true));
    expect(open).toHaveProperty("disabled", false);
    await userEvent.setup().click(open);
    expect(await screen.findByRole("dialog", { name: "main (icon)" })).toBeTruthy();
  });
});
```

and amend the existing read-only test: `apps/web/test/assets-tab.test.tsx` — apply (`git apply`):

```diff
diff --git a/apps/web/test/assets-tab.test.tsx b/apps/web/test/assets-tab.test.tsx
index e4d9325..1d23585 100644
--- a/apps/web/test/assets-tab.test.tsx
+++ b/apps/web/test/assets-tab.test.tsx
@@ -152,7 +152,11 @@ describe("Assets tab", () => {
     const r = await workspace.importFiles([{ name: "pic.png", bytes: png({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic", assets: [ICON, { ...ICON, name: "two" }] } }) }]);
     await renderReadOnly(workspace, <AssetsTab id={r.imported[0]!} />);
     await screen.findByRole("group", { name: "main (icon)" });
-    for (const b of screen.getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true);
+    // Viewing a picture full size changes nothing, so it stays enabled (phase 6 §4); every other button is disabled.
+    const [edits, views] = [screen.getAllByRole("button").filter((b) => !/full size$/.test(b.getAttribute("aria-label") ?? "")),
+      screen.getAllByRole("button", { name: /full size$/ })];
+    for (const b of edits) expect((b as HTMLButtonElement).disabled).toBe(true);
+    expect(views.map((b) => (b as HTMLButtonElement).disabled)).toEqual([false, false]);
     for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
     for (const t of screen.getAllByRole("textbox")) expect((t as HTMLInputElement).readOnly).toBe(true);
     for (const f of document.querySelectorAll<HTMLInputElement>('input[type="file"]')) expect(f.disabled).toBe(true);
```

- [ ] **Step 2: run them red.** `npx vitest run apps/web/test/picture.test.tsx` → `Failed to resolve import "../src/picture/PictureDialog.tsx"`.

- [ ] **Step 3: the dialog.** `apps/web/src/picture/PictureDialog.tsx` — Create with exactly:

```tsx
import { useEffect, useRef, useState, type JSX } from "react";
import { Dialog } from "radix-ui";
import { formatBytes } from "../layout/StatusBar.tsx";

const startsWith = (bytes: Uint8Array, at: number, sig: readonly number[]): boolean => sig.every((b, i) => bytes[at + i] === b);
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** The picture's media type from its first bytes ("" when unknown: the browser then decides). */
export function pictureType(bytes: Uint8Array): string {
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, 0, ascii("GIF8"))) return "image/gif";
  if (startsWith(bytes, 0, ascii("RIFF")) && startsWith(bytes, 8, ascii("WEBP"))) return "image/webp";
  if (startsWith(bytes, 4, ascii("ftypavi"))) return "image/avif";
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
  if (head.startsWith("<") && /<svg[\s>]/i.test(head)) return "image/svg+xml";
  return "";
}

type Shown = { state: "loading" } | { state: "shown"; width: number; height: number } | { state: "broken" };

/**
 * Phase 6 §4: one picture at full size, in the app's Radix dialog. Fit (the whole picture in the window) or 100%
 * (natural size, scrolling); pixel and file size below. Read-only: it changes nothing. It makes its own blob URL from
 * `bytes` and revokes it when it closes, so the list's or tab's URLs are never touched. Focus returns to the element
 * that had it when the dialog opened.
 */
export function PictureDialog({ open, onOpenChange, bytes, label }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  bytes: Uint8Array | undefined;
  label: string;
}): JSX.Element {
  const [url, setUrl] = useState<string | undefined>();
  const [fit, setFit] = useState(true);
  const [shown, setShown] = useState<Shown>({ state: "loading" });
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setShown({ state: "loading" });
    setFit(true);
    if (!open || bytes === undefined || typeof URL.createObjectURL !== "function") {
      setUrl(undefined);
      return;
    }
    const made = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: pictureType(bytes) }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [open, bytes]);

  const size = bytes === undefined ? "" : formatBytes(bytes.length);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog picture-dialog"
          onOpenAutoFocus={() => { returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (returnTo.current?.isConnected) returnTo.current.focus();
          }}>
          <Dialog.Title>{label}</Dialog.Title>
          <Dialog.Description className="visually-hidden">The picture at full size.</Dialog.Description>
          <div className="picture-modes" role="group" aria-label="Size">
            <button type="button" aria-pressed={fit} onClick={() => setFit(true)}>Fit</button>
            <button type="button" aria-pressed={!fit} onClick={() => setFit(false)}>100%</button>
          </div>
          <div className="picture-frame">
            {bytes === undefined ? <p role="status">Loading the picture…</p>
              : shown.state === "broken" ? <p role="alert">This picture can't be shown ({size}).</p>
              : url !== undefined && (
                <img className={`picture ${fit ? "fit" : "natural"}`} src={url} alt={label}
                  onLoad={(e) => setShown({ state: "shown", width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
                  onError={() => setShown({ state: "broken" })} />
              )}
          </div>
          {bytes !== undefined && shown.state !== "broken" && (
            <p className="hint">{shown.state === "shown" ? `${shown.width} × ${shown.height} pixels · ${size}` : size}</p>
          )}
          <div className="dialog-buttons">
            <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
```

- [ ] **Step 4: open it from the list and the Assets tab.** `apps/web/src/list/CardList.tsx` — apply (`git apply`):

```diff
diff --git a/apps/web/src/list/CardList.tsx b/apps/web/src/list/CardList.tsx
index f1056e3..927c453 100644
--- a/apps/web/src/list/CardList.tsx
+++ b/apps/web/src/list/CardList.tsx
@@ -1,10 +1,11 @@
 import { useEffect, useMemo, useState } from "react";
 import { Dialog, DropdownMenu } from "radix-ui";
 import type { SourceForm } from "@ccedit/core";
-import { originOf, type CardSummary } from "@ccedit/workspace";
+import { originOf, type CardId, type CardSummary } from "@ccedit/workspace";
 import { useRun } from "../panels/useRun.ts";
 import { useLock, useSelection, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
 import { VirtualList } from "../layout/VirtualList.tsx";
+import { PictureDialog } from "../picture/PictureDialog.tsx";
 import { Thumbnail } from "./Thumbnail.tsx";
 import { NO_FILTER, SORT_OPTIONS, filterSummaries, formLabel, isSortKey, loadSort, saveSort, sortSummaries, type ListFilter, type SortKey } from "./filter.ts";
 
@@ -37,10 +38,21 @@ export function CardList() {
   const [confirming, setConfirming] = useState(false);
   const [removeError, setRemoveError] = useState<string | undefined>();
   const { error: newError, run, clear: clearNewError } = useRun();
+  const [picture, setPicture] = useState<{ id: CardId; label: string } | undefined>();
+  const [pictureBytes, setPictureBytes] = useState<Uint8Array | undefined>();
 
   // The remove dialog must not reopen by itself when this tab regains the lock.
   useEffect(() => { if (readOnly) setConfirming(false); }, [readOnly]);
 
+  // The picture shown full size (§4): read when the dialog opens; a missing one shows as a picture that can't be shown.
+  useEffect(() => {
+    setPictureBytes(undefined);
+    if (picture === undefined) return;
+    let live = true;
+    void workspace.image(picture.id).then((b) => { if (live) setPictureBytes(b ?? new Uint8Array()); }, () => { if (live) setPictureBytes(new Uint8Array()); });
+    return () => { live = false; };
+  }, [workspace, picture]);
+
   const all = summaries ?? [];
   const shown = useMemo(() => sortSummaries(filterSummaries(all, filter), sort), [all, filter, sort]);
   const forms = useMemo(() => [...new Set(all.map((s) => s.form))].sort() as SourceForm[], [all]);
@@ -129,9 +141,15 @@ export function CardList() {
               <div className={`card-row${current ? " current" : ""}`}>
                 <input type="checkbox" aria-label={`Select ${s.name || "(no name)"}`} checked={checked.has(s.id)}
                   onChange={(e) => toggle(s.id, e.target.checked)} />
+                {s.hasImage && (
+                  <button type="button" className="thumb-open" aria-label={`View the picture of ${s.name || "(no name)"} full size`}
+                    onClick={() => setPicture({ id: s.id, label: `Picture of ${s.name || "(no name)"}` })}>
+                    <Thumbnail summary={s} />
+                  </button>
+                )}
                 <button type="button" className="card-open" aria-current={current ? "true" : undefined}
                   onClick={() => selection.selectCard(s.id)}>
-                  <Thumbnail summary={s} />
+                  {!s.hasImage && <Thumbnail summary={s} />}
                   <span className="card-text">
                     <span className="card-name">{s.name || "(no name)"}</span>
                     <span className="card-form">
@@ -160,6 +178,9 @@ export function CardList() {
         </p>
       )}
 
+      <PictureDialog open={picture !== undefined} onOpenChange={(open) => { if (!open) setPicture(undefined); }}
+        bytes={pictureBytes} label={picture?.label ?? ""} />
+
       <Dialog.Root open={confirming && !readOnly} onOpenChange={setConfirming}>
         <Dialog.Portal>
           <Dialog.Overlay className="dialog-overlay" />
```

`apps/web/src/editor/AssetsTab.tsx` — apply (`git apply`):

```diff
diff --git a/apps/web/src/editor/AssetsTab.tsx b/apps/web/src/editor/AssetsTab.tsx
index 3bd4401..8fbe094 100644
--- a/apps/web/src/editor/AssetsTab.tsx
+++ b/apps/web/src/editor/AssetsTab.tsx
@@ -3,6 +3,7 @@ import { clone, deepEqual, dictOf, isObject, languageTag, mediaType, pointer, ty
 import { ASSET_FILE_LIMIT, assetsOf, type CardId } from "@ccedit/workspace";
 import { useRun } from "../panels/useRun.ts";
 import { useCard, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
+import { PictureDialog } from "../picture/PictureDialog.tsx";
 import { SelectInput, TextInput } from "./fields.tsx";
 import { useFreshEdit } from "./useFreshEdit.ts";
 
@@ -86,11 +87,26 @@ function mainIndex(assets: readonly JsonObject[]): number {
   return icons.find(({ a }) => a.name === "main")?.i ?? -1;
 }
 
+/** A data: URI's bytes (base64 or percent-encoded); undefined when it can't be read. */
+function dataBytes(uri: string): Uint8Array | undefined {
+  const comma = uri.indexOf(",");
+  if (comma < 0) return undefined;
+  try {
+    const body = decodeURIComponent(uri.slice(comma + 1));
+    return /;base64$/i.test(uri.slice(0, comma)) ? Uint8Array.fromBase64(body.replace(/\s+/g, "")) : new TextEncoder().encode(body);
+  } catch {
+    return undefined;
+  }
+}
+
+interface Preview { url: string; bytes: Uint8Array | undefined }
+
 /** Previews: a blob URL per asset that is a picture whose file the workspace has (data: pictures as they are; web
- * URLs are never loaded). Read again when the assets' files or the picture change, not on every edit. */
-function usePreviews(id: CardId, assets: readonly JsonObject[], imageRev: number): (string | undefined)[] {
+ * URLs are never loaded), with its bytes for the full-size view. Read again when the assets' files or the picture
+ * change, not on every edit. */
+function usePreviews(id: CardId, assets: readonly JsonObject[], imageRev: number): (Preview | undefined)[] {
   const workspace = useWorkspace();
-  const [urls, setUrls] = useState<(string | undefined)[]>([]);
+  const [urls, setUrls] = useState<(Preview | undefined)[]>([]);
   const key = assets.map((a) => `${text(a.type)}|${text(a.uri)}|${text(a.ext)}`).join("\n");
   const current = useRef(assets);
   current.current = assets;
@@ -102,7 +118,7 @@ function usePreviews(id: CardId, assets: readonly JsonObject[], imageRev: number
       if (!live) return;
       setUrls(current.current.map((a) => {
         const uri = text(a.uri);
-        if (uri.startsWith("data:image/")) return uri;
+        if (uri.startsWith("data:image/")) return { url: uri, bytes: dataBytes(uri) };
         const picture = uri === "ccdefault:" && a.type === "icon";
         const type = picture ? "image/png" : mediaType(a.ext);
         if (!type.startsWith("image/")) return undefined;
@@ -110,7 +126,7 @@ function usePreviews(id: CardId, assets: readonly JsonObject[], imageRev: number
         if (!file) return undefined;
         const url = URL.createObjectURL(new Blob([file as Uint8Array<ArrayBuffer>], { type }));
         made.push(url);
-        return url;
+        return { url, bytes: file };
       }));
     }, () => undefined);
     return () => {
@@ -132,9 +148,10 @@ async function readPicked(file: File): Promise<Uint8Array> {
 }
 
 function AssetRow({ id, index, count, asset, preview, main, readOnly, onNote }: {
-  onNote: (note: string) => void; id: CardId; index: number; count: number; asset: JsonObject; preview: string | undefined; main: boolean; readOnly: boolean;
+  onNote: (note: string) => void; id: CardId; index: number; count: number; asset: JsonObject; preview: Preview | undefined; main: boolean; readOnly: boolean;
 }) {
   const workspace = useWorkspace();
+  const [viewing, setViewing] = useState(false);
   const commitPlain = useFreshEdit(id);
   const commit: typeof commitPlain = (build, label) => { onNote(""); return commitPlain(build, label); };
   const { error, run: runPlain } = useRun();
@@ -165,8 +182,16 @@ function AssetRow({ id, index, count, asset, preview, main, readOnly, onNote }:
   return (
     <li className="asset-row" role="group" aria-label={`${name} (${type || "asset"})`} data-path={p()}>
       <div className="asset-preview">
-        {preview ? <img src={preview} alt={text(asset.alt) || name} width={96} height={96} />
-          : <span className="hint">{uri.startsWith("https://") || uri.startsWith("http://") ? "A file on the web (not loaded)" : "No preview"}</span>}
+        {preview === undefined ? <span className="hint">{uri.startsWith("https://") || uri.startsWith("http://") ? "A file on the web (not loaded)" : "No preview"}</span>
+          : preview.bytes === undefined ? <img src={preview.url} alt={text(asset.alt) || name} width={96} height={96} />
+          : (
+            <button type="button" className="picture-open" aria-label={`View ${name} full size`} onClick={() => setViewing(true)}>
+              <img src={preview.url} alt={text(asset.alt) || name} width={96} height={96} />
+            </button>
+          )}
+        {preview?.bytes !== undefined && (
+          <PictureDialog open={viewing} onOpenChange={setViewing} bytes={preview.bytes} label={`${name} (${type || "asset"})`} />
+        )}
       </div>
       <div className="asset-fields">
         {main && <p className="badge">Main icon</p>}
```

`apps/web/src/styles/app.css` — apply (`git apply`):

```diff
diff --git a/apps/web/src/styles/app.css b/apps/web/src/styles/app.css
index 6ced320..5f0642a 100644
--- a/apps/web/src/styles/app.css
+++ b/apps/web/src/styles/app.css
@@ -126,3 +126,12 @@ label.button.disabled { opacity: 0.5; cursor: default; }
 .locale-pane, .entry-locale { border-top: 1px solid var(--border); padding-top: 8px; margin-top: 8px; }
 .stale-marker { display: inline-flex; gap: 6px; align-items: center; }
 .base-text pre { white-space: pre-wrap; background: var(--surface-2); padding: 4px 6px; border-radius: var(--radius); }
+
+/* Full-size picture (phase 6 §4) */
+.thumb-open, .picture-open { padding: 0; border: none; background: none; line-height: 0; flex: none; cursor: zoom-in; }
+.picture-dialog { width: auto; min-width: min(320px, 92vw); max-width: 96vw; max-height: 94vh; display: flex; flex-direction: column; gap: 8px; }
+.picture-modes { display: flex; gap: 4px; }
+.picture-modes button[aria-pressed="true"] { background: var(--surface-2); border-color: var(--focus); }
+.picture-frame { overflow: auto; min-height: 0; flex: 1; }
+.picture.fit { display: block; max-width: 100%; max-height: calc(94vh - 160px); object-fit: contain; }
+.picture.natural { display: block; max-width: none; max-height: none; }
```

- [ ] **Step 5: green.** `npx vitest run apps/web/test/picture.test.tsx apps/web/test/assets-tab.test.tsx` → 16 passed. `pnpm typecheck` → exit 0. `pnpm test` → all passed (122 files, 1688 tests with the web builds present). `pnpm build:web && pnpm build:offline` → exit 0; `CI=1 npx playwright test` → all passed, 4 skipped.

- [ ] **Commit.** `git add -A && git commit -m "Web: view a picture full size from the list thumbnail and the Assets tab"`

### Task 5: Playwright, README, main §8/§13, final verification

**Goal:** End-to-end tests for World Info import, sort, folder import and the picture view in all four Playwright projects under the network guard, the README and main spec updated (World Info, the two lint rules, sort, folder import, picture view; §8 rows; §13 item 6), and `CI=1 pnpm release-check` green.

**Files:**
- Create: `apps/web/e2e/phase6.spec.ts`
- Modify: `README.md` (web editor bullets, Specs list), `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§8 lint table rows, §13 item 6)

**Acceptance Criteria:**
- [ ] `phase6.spec.ts` runs in chromium-static, chromium-offline, firefox-static and firefox-offline with the `netViolations` fixture (no request beyond the app's files) and no page error or CSP violation.
- [ ] World Info: importing `fixtures/world-info/saltmarsh.json` lists one row reading "st-world-info → V4 · lorebook" with "5 to review" and no error badge, and the Source form filter offers `st-world-info`.
- [ ] Sort: the select starts at `name` with rows "E2E Sort Al", "E2E Sort Bo", "E2E Sort Cy"; **Creator** gives Bo, Cy, Al (no creator last) and survives a reload; **Name** restores the first order.
- [ ] Folder: `setInputFiles(<dir>)` on `import-folder-input` with 3 cards (one PNG, one `.JSON` two levels down), a `.DS_Store`, a `notes.txt` and a 3-file card folder `Aria.v4/` → "Imported 3 cards; 0 already in the workspace; 0 failed; 5 other files skipped", the three cards listed, the card folder's card not imported, one notice "lib/Aria.v4: a card folder — pack it with ccedit pack".
- [ ] Picture: the thumbnail opens "Picture of E2E Picture" showing "1 × 1 pixels · N B" (`naturalWidth` 1); **100%** becomes pressed; Escape closes it and the thumbnail has focus.
- [ ] README describes Sort, Import folder… (and folder drop) and the full-size picture view, SillyTavern World Info import and the two rules in the **Problems** list, and lists the phase 6 spec; main §8's table has rows for `repeated-text` and `remote-image-link` quoting the rules' messages; main §13 has item 6.
- [ ] `CI=1 pnpm release-check` exits 0.

**Verify:** `CI=1 npx playwright test apps/web/e2e/phase6.spec.ts` → 16 passed; `CI=1 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1: the end-to-end tests.** `apps/web/e2e/phase6.spec.ts` — Create with exactly:

```ts
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readChunks, textChunk, writeChunks } from "../../../packages/core/src/index.ts";
import { expect, test } from "./fixtures.ts";
import { cardList, importFiles, json, watchErrors } from "./helpers.ts";

// Phase 6 end to end (spec §10), in both browsers and both builds; the `netViolations` fixture guards each context.

/** A V1 card (no data wrapper). */
const v1 = (name: string, creator = "e2e") => ({ name, description: "", personality: "", scenario: "", first_mes: "Hi.", mes_example: "", creator });
/** A V2 card (V1 has no creator field, so sorting by creator needs V2). */
const v2 = (name: string, creator: string) => ({ spec: "chara_card_v2", spec_version: "2.0", data: { ...v1(name, creator), creator_notes: "", system_prompt: "",
  post_history_instructions: "", alternate_greetings: [], tags: [], character_version: "1", extensions: {} } });
const file = (name: string, value: unknown) => ({ name, mimeType: "application/json", buffer: json(value) });

/** A valid 1×1 PNG with a V1 card named `name` in its `chara` chunk, written with the core's PNG chunk writer. */
function pngCard(name: string): Buffer {
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const chunks = readChunks(new Uint8Array(Buffer.from(pixel, "base64")));
  chunks.splice(chunks.findIndex((c) => c.type === "IEND"), 0, textChunk("chara", Buffer.from(JSON.stringify(v1(name))).toString("base64")));
  return Buffer.from(writeChunks(chunks));
}

test("a SillyTavern World Info file is listed as a lorebook read from st-world-info", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  const buffer = readFileSync(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url));
  await importFiles(page, [{ name: "saltmarsh.json", mimeType: "application/json", buffer }], []);
  const row = cardList(page).getByRole("button").filter({ hasText: "st-world-info → V4 · lorebook" });
  await expect(row).toHaveCount(1);
  await expect(row.getByText("5 to review")).toBeVisible();
  await expect(row.getByText(/error/)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Source form" }).locator("option", { hasText: "st-world-info" })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("the card list sorts by name by default; another order is remembered", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("c.json", v2("E2E Sort Cy", "zed")), file("a.json", v2("E2E Sort Al", "")), file("b.json", v2("E2E Sort Bo", "amy"))],
    ["E2E Sort Cy", "E2E Sort Al", "E2E Sort Bo"]);
  const sort = page.getByRole("combobox", { name: "Sort" });
  const names = cardList(page).locator(".card-name");
  await expect(sort).toHaveValue("name");
  await expect(names).toHaveText(["E2E Sort Al", "E2E Sort Bo", "E2E Sort Cy"]);
  // Creator: A–Z, the card with no creator last.
  await sort.selectOption("creator");
  await expect(names).toHaveText(["E2E Sort Bo", "E2E Sort Cy", "E2E Sort Al"]);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Sort" })).toHaveValue("creator");
  await expect(names).toHaveText(["E2E Sort Bo", "E2E Sort Cy", "E2E Sort Al"]);
  await page.getByRole("combobox", { name: "Sort" }).selectOption("name");
  await expect(names).toHaveText(["E2E Sort Al", "E2E Sort Bo", "E2E Sort Cy"]);
  expect(errors).toEqual([]);
});

test("import a folder: cards at any depth; a .DS_Store and a card folder skipped and counted", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  const root = mkdtempSync(join(tmpdir(), "ccedit-e2e-folder-"));
  try {
    const lib = join(root, "lib");
    mkdirSync(join(lib, "sub", "deeper"), { recursive: true });
    mkdirSync(join(lib, "Aria.v4", "text"), { recursive: true });
    writeFileSync(join(lib, "one.json"), json(v1("E2E Folder One")));
    writeFileSync(join(lib, "sub", "two.png"), pngCard("E2E Folder Two"));
    writeFileSync(join(lib, "sub", "deeper", "three.JSON"), json(v1("E2E Folder Three")));
    writeFileSync(join(lib, ".DS_Store"), Buffer.from([0, 0, 0, 1, 66, 117, 100, 49]));
    writeFileSync(join(lib, "notes.txt"), "not a card");
    writeFileSync(join(lib, "Aria.v4", "ccedit-folder.json"), json({ format: 1, kind: "card", container: "json" }));
    writeFileSync(join(lib, "Aria.v4", "card.json"), json(v1("E2E Never Imported")));
    writeFileSync(join(lib, "Aria.v4", "text", "description.md"), "\n");

    await page.goto(appUrl);
    await expect(page.getByRole("button", { name: "Import folder…" })).toBeEnabled();
    await page.getByTestId("import-folder-input").setInputFiles(lib);
    await expect(page.getByText("Imported 3 cards; 0 already in the workspace; 0 failed; 5 other files skipped", { exact: true })).toBeVisible();
    for (const name of ["E2E Folder One", "E2E Folder Two", "E2E Folder Three"]) await expect(cardList(page).getByText(name, { exact: true })).toBeVisible();
    await expect(cardList(page).getByText("E2E Never Imported", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Import problems" }).getByRole("listitem")).toHaveText([/lib\/Aria\.v4: a card folder — pack it with ccedit pack/]);
    expect(errors).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("open a card's picture full size and close it", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "pic.png", mimeType: "image/png", buffer: pngCard("E2E Picture") }], ["E2E Picture"]);
  const thumb = page.getByRole("button", { name: "View the picture of E2E Picture full size" });
  await thumb.click();
  const dialog = page.getByRole("dialog", { name: "Picture of E2E Picture" });
  await expect(dialog.getByText(/^1 × 1 pixels · \d+ B$/)).toBeVisible();
  const img = dialog.getByRole("img", { name: "Picture of E2E Picture" });
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  await dialog.getByRole("button", { name: "100%" }).click();
  await expect(dialog.getByRole("button", { name: "100%" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(thumb).toBeFocused();
  expect(errors).toEqual([]);
});
```

- [ ] **Step 2: run them.** `pnpm build:web && pnpm build:offline && CI=1 npx playwright test apps/web/e2e/phase6.spec.ts` → 16 passed (without Tasks 2–4 the last three fail: no combobox "Sort", no `import-folder-input`, no "View the picture of … full size" button).

- [ ] **Step 3: README.** `README.md` — apply (`git apply`):

```diff
diff --git a/README.md b/README.md
index c0db4ab..ce02dbb 100644
--- a/README.md
+++ b/README.md
@@ -251,8 +251,8 @@ ccedit pack kaylee.v4 -o ../out                 # ../out/kaylee.v4+v31.png
 
 ## Web editor
 
-`apps/web` is a browser editor over the same core. Import cards (drop them anywhere, use **Import**, or paste
-JSON) or start one with **New**, review each upgrade's judgements and losses, edit the card as V4, see validation
+`apps/web` is a browser editor over the same core. Import cards (drop files or folders anywhere, use **Import** or
+**Import folder…**, or paste JSON) or start one with **New**, review each upgrade's judgements and losses, edit the card as V4, see validation
 problems as you type, and export it as V4, V4 + V3.1 or V3.1, in JSON, PNG or CHARX.
 
 The editor's tabs: **Character**, **Greetings**, **Lorebook** (decorator controls, per-entry translations),
@@ -261,6 +261,23 @@ The editor's tabs: **Character**, **Greetings**, **Lorebook** (decorator control
 **Mark as up to date**), **Meta & rating** (rating, content warnings, license, point of view, voice, appearance,
 and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**.
 
+- **Sort** (beside the search box) orders the card list by **Name** (the default), **Last edited** (newest first),
+  **Creator** (cards with no creator last), **Problems** (most errors first, then most judgements to review) or
+  **Source form**. Ties go by name. The choice is remembered in this browser; where storage is blocked (a private
+  window) the list falls back to Name.
+- **Import folder…** reads a whole folder, read-only: every `.json`, `.png`, `.apng` and `.charx` file at any depth.
+  Dropping a folder anywhere does the same. Other files, hidden ones (any name starting with ".", such as `.git/` or
+  `.DS_Store`) and card folders (a folder holding `ccedit-folder.json`, listed as "a card folder — pack it with
+  `ccedit pack`") are skipped and counted. Cards are imported 20 at a time with a progress line and **Cancel**
+  (cards already imported stay), and it ends with a summary such as "Imported 271 cards; 30 already in the
+  workspace; 11 failed; 41 other files skipped". When the cards may not fit in the browser's storage it asks first.
+- **View a picture full size:** click a card's thumbnail in the list, or a picture in the Assets tab. **Fit** shows
+  the whole picture, **100%** its natural size; the pixel and file size are shown below, and animated PNGs play.
+  Escape closes it. It changes nothing, so it works in a read-only tab, as Sort does.
+- **SillyTavern World Info** exports (a lorebook whose `entries` is an object keyed by uid) are read as lorebooks,
+  here and in the CLI (`inspect`, `validate`, `upgrade`): entries in SillyTavern's display order, each field under its
+  V2 name or kept in the entry's `extensions` under SillyTavern's own name, so its settings become decorators as for
+  a SillyTavern character book. The list shows them as "st-world-info → V4 · lorebook".
 - A newly typed licence URL must be `https` and needs an id. Variables whose value is not text are shown read-only
   in the Variables tab (edit them in Raw JSON).
 - A translation is **stale** whenever a fingerprint that differs from its base text exists (V4 §6.5), even when the
@@ -289,7 +306,8 @@ and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**
   isn't a decisions file, or has another version, is refused with the reason and nothing changes. The summary also
   names any card that couldn't be changed.
 - **Problems** runs the full lint set (decorators, stale translations, legacy placeholders, duplicate extensions,
-  icon count, asset ratings, missing alt text, invalid script patterns and regex keys, unresolved judgements) in a
+  icon count, asset ratings, missing alt text, invalid script patterns and regex keys, unresolved judgements, the same
+  sentence in two places (`repeated-text`), pictures loaded from the web (`remote-image-link`)) in a
   background Worker, a moment after you stop typing. Many problems offer a quick fix. The Worker lives for the page.
 - **Pattern tester:** a script's Test panel runs its pattern on sample text in a separate Worker with a 250 ms limit;
   a pattern that takes longer is stopped and reported as "pattern too slow". The sample is capped at 100,000
@@ -466,4 +484,5 @@ README in `packages/cli/README.md`. Neither exists yet, because the repository h
 - V3.1 output and editor completeness (phase 3): `docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md`
 - Authoring, hardening and distribution (phase 4): `docs/superpowers/specs/2026-11-23-ccedit-phase4-design.md`
 - Card folders, diff and `--image` (phase 5): `docs/superpowers/specs/2026-11-23-ccedit-phase5-design.md`
+- Library comforts, World Info and two lint rules (phase 6): `docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md`
 - Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
```

- [ ] **Step 4: main spec §8 and §13.** `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` — apply (`git apply`):

```diff
diff --git a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
index 6d45a5d..780eb26 100644
--- a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
+++ b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
@@ -358,6 +358,8 @@ Validation runs on the V4 card after every change (debounced 300 ms in the web a
 | `script-pattern-invalid`: not a valid ECMAScript `/pattern/flags` | error | 11 | none |
 | `regex-key-invalid`: lorebook key with `use_regex` that doesn't compile | error | 8.3 | none |
 | `unresolved-judgement`: an upgrade change still awaiting a decision | warning | 2.6 | none |
+| `repeated-text`: "This sentence also appears in ‹earlier place›: “‹first 60 characters›…”" — a sentence of 8 or more words in two fields, or in a field and a lorebook entry's content | warning | phase 6 §6 | none |
+| `remote-image-link`: "Shows a picture from ‹host› — the frontend fetches it when this is displayed, so ‹host› sees who reads the card" — a Markdown image, `<img src>` or CSS `url()` with an http(s) URL | warning | phase 6 §7 | none |
 
 The rule set is open. Adding a rule means adding one file and registering it.
 
@@ -527,6 +529,14 @@ one, and `--decisions` replays it, before `--guesses` handles whatever is left.
    links); `ccedit diff` (read-only, exit 0 / 1 / 2); `--image` on `upgrade`, `export`, `unpack` and `pack`. Translations,
    scripts and variables as separate files, a web "download as folder", configurable layouts and YAML were left out.
    Detailed in `2026-11-23-ccedit-phase5-design.md`.
+6. **Library comforts, World Info and two lint rules.** The web card list sorts (last edited, name, creator,
+   problems, source form; name by default, as before; remembered per browser); **Import folder…** and folder drop read a folder of cards
+   read-only (webkitdirectory and the drop entries API; hidden files and phase 5 card folders skipped and counted;
+   batches of 20 with progress and Cancel; a storage check first); a picture opens full size from the list and the
+   Assets tab. The core reads SillyTavern World Info exports (`st-world-info`, mapped to the V2 book the existing
+   steps read), and the lint registry gains `repeated-text` and `remote-image-link`. AI generation, prompt
+   simulation, network integrations, a library that moves or deletes files and V2-only output were left out.
+   Detailed in `2026-11-23-ccedit-phase6-design.md`.
 
 Each phase gets its own implementation plan.
 
```

- [ ] **Step 5: final verification.** `CI=1 pnpm release-check` → exit 0 (build, typecheck, both web builds, `pnpm test` 122 files / 1688 tests passed, pack-smoke OK, Playwright 72 passed, 4 skipped).

- [ ] **Commit.** `git add -A && git commit -m "Phase 6 web: end-to-end tests, README and main spec"`

## Appendix: what the plan writers ran

**Full stack.** S/plan6/try-web branch p6: c2dcb3d → Tasks 0-1 (a22c9c6, 4e3cc80) → Tasks 2-5 (2f886e9..00cfb33). `CI=1 pnpm release-check` exit 0 on the first run: 122 files, 1688 tests, pack-smoke OK, Playwright 72 passed, 4 skipped.

### Writer: core

## core6 notes (Tasks 0–1)

**What ran** (clone `S/try-core`, branch `work` on master `c2dcb3d`; commits `2056634` Task 0, `33c6689` Task 1).
Baseline `pnpm test`: 115 files, 1593 passed, 8 skipped.
- Task 0: tests first. `world-info.test.ts` failed to load (no module); the CLI and workspace tests failed 3 of 23 (the fixture was "not a character card"). After the change: core 20 + CLI 2 + workspace 21 = 43 passed; `pnpm typecheck` exit 0; `pnpm test` 117 files, 1617 passed, 8 skipped. By hand: `ccedit inspect` gave `form st-world-info`, 5 judgements; `upgrade` exited 2 (skipped), then 0 with `--guesses accept`; `validate` on the output gave `ok`.
- Task 1: tests first, 18 failed and 16 passed. After the change: 34 passed; lint-rules, validate and purity gave 89 passed; `pnpm typecheck` exit 0; `pnpm test` 118 files, 1640 passed, 8 skipped. By hand: `ccedit validate` printed both warnings, exit 0.
- The plan text was checked mechanically: every "Create … with exactly" block and every `git apply` diff, applied to `c2dcb3d` in a fresh worktree, reproduces `33c6689` byte for byte (re-checked after the name ruling).
- No stubs used.

**Decisions (the spec is silent or contradicts itself; the smallest change, used consistently):**
1. **Detect vs §8 (accepted by the controller).** §5 and the plan head say "values are all objects", but §8 wants a non-object entry kept as a loss. Under the literal rule that row could never happen, and a World Info file with one broken entry and a `name` would read as a V1 card. The change: `entries` is a non-array object that is empty or has **at least one** object value. A file whose values are all non-objects is still not World Info. The plan head's Shared-interfaces comment for `detect.ts` should say "…whose values include an object (or none)".
2. **Extension names (accepted).** Fields with no V2 name go to `extensions` under the names SillyTavern's own `convertWorldInfoToCharacterBook` gives them (`excludeRecursion`→`exclude_recursion`, `matchWholeWords`→`match_whole_words`, `displayIndex`→`display_index`, …), exported as `ST_EXTENSION_NAMES`. These are the names `appendix-f-entries.ts` reads; the raw camelCase names would leave every F.1 decorator except probability, position and selectiveLogic unread. A field in no table keeps its own name (`addMemo`). `position` and `caseSensitive` go both to their V2 field and to `extensions`, as SillyTavern does. A null `caseSensitive` goes to `extensions` only, so it doesn't add a "null field read as absent" info to every entry.
3. **Top level (controller ruling; corrects §5).** §5's "a name … kept in the book's `extensions`" is corrected: a top-level string `name` is the book's `name` (V4 `data.name`), as V2 and V4 lorebooks have one. If the export has no name, the field stays absent and the existing untitled/file-name behaviour applies. A non-string `name` is a `world-info` loss, kept under `/name` in the book's `extensions.ccedit.original`. Every other top-level key except `entries` (`originalData`, …) goes to `extensions` under its own name. The step records no other field moves, so the `world-info` change message is unchanged. The fixture has no top-level name.
4. **Order.** Entries are sorted by `displayIndex`, then by key using lorebooks.py's `entry_order` (keys made of digits first, numerically). Entries without a numeric `displayIndex` go last. With no `uid`, the id is the entry's key (a number when the key is digits).
5. **Wrong types** (main §11 via §5). A non-boolean `disable`, or a `position` that is neither a number nor a string, is read as absent: a `world-info` loss, with the value kept in the entry's `extensions.ccedit.original` (`/disable`, `/position`). A non-object entry `extensions` is handled the same way. A null `disable` or `position` is kept in `extensions`. If the entry's own `extensions` held a key that a mapped field overwrites, the old value is kept under `/extensions/<name>`. Losses that later V2 steps record (keys, insertion_order, …) use **V2 pointers** in `original` (`/keys`, not `/key`).
6. **Change record.** The step is `world-info`, the specRef is `App. F.1`, and the message is exactly §5's (no trailing period). It is always the first change.
7. **repeated-text.** Only field–field and field–entry pairs are compared, never entry–entry (§6 wording), so a standalone lorebook is never checked. A sentence repeated inside one field is not reported. The earlier place is named by field name or `alternate_greetings[1]`. The quote is the later place's sentence as written, cut at 60 code points + "…". When there is more than one repeat, the message adds " (and N more repeated sentence[s])". No specRef: these are editor rules, not V4 spec.
8. **remote-image-link.** The text order is the 8 MACRO fields, then `creator_notes`, then the greetings, then the same for each `data.localizations` tag, then each entry's `content` and its translations. Protocol-relative `//host` URLs are not reported (§7 names http/https only). With several hosts the message is plural: "Shows pictures from a, b — … so those sites see who reads the card".
9. **Golden corpus.** Neither rule fires on any `fixtures/golden/inputs` card, so `validate.test.ts` is unchanged.

**Risks / for other writers and the executor**
- `SourceForm` gains `"st-world-info"`. `pnpm typecheck` passes with no web or workspace change. `formLabel` gives "st-world-info → V4", and the CardList form filter lists it automatically.
- Task 5 (Playwright: "import a World Info file") can import `fixtures/world-info/saltmarsh.json`. It lists as a lorebook with 5 pending judgements and 0 errors. It has no top-level name, so it gets the untitled/file-name display (see 3).
- The fixture was built by hand from SillyTavern's entry template. It is not a byte-for-byte export, and it is not in the golden corpus, which only reads `fixtures/golden/`.
- Main §8's lint table and the README are not touched (Task 5 owns them). The two rule ids, both warnings with no fix: `repeated-text`, `remote-image-link`.
- Flakiness: once under load, `pnpm test` failed a jsdom test (`apps/web/test/locales.test.tsx` "add a locale", `clear()` on a disabled input). It passed alone and on 3 full reruns. Nothing in Tasks 0–1 touches web code.
- Playwright was not run (core-only tasks). The existing e2e cards have no 8-word sentences and no remote images, so the "0 errors, 1 warning, 0 notes" assertion in `editor.spec.ts` still holds.
- Files later tasks may touch: `packages/core/src/validate/lint.ts` (RULES order now ends `…regexKeyInvalid, repeatedText, remoteImageLink, unresolvedJudgement`), `packages/core/src/detect.ts`, `packages/core/src/model.ts`.

### Writer: web

### Writer: web6 (Tasks 2–5)

Clone `S/try-web`, branch `p6` (also `work-web`): c2dcb3d → core a22c9c6 (T0), 4e3cc80 (T1) → web 2f886e9 (T2), c4a80aa (T3),
3c55be2 (T4), 00cfb33 (T5). `S/tasks-web.md` is generated from these (`S/gen-web.py`, base 4e3cc80). Its blocks, applied in order on 4e3cc80, give 00cfb33's tree exactly (checked: an empty diff).

## What ran
- After the rebuild on the core tasks: `pnpm test` at T2 119 files / 1661, T3 121 / 1680, T4 122 / 1688 (web builds present).
  Final `CI=1 pnpm release-check` → exit 0 on the **first** run: 122 files, 1688 tests, pack-smoke OK, Playwright 72 passed, 4 skipped.
  No count below or above comes from a re-run, except the pre-rebuild phase3 flake noted further down.
- Pre-rebuild record (base c2dcb3d, before the controller's rulings):
- T2 red: `npx vitest run apps/web/test/sort.test.tsx` → 13 failed. Green → 13 passed; `pnpm test` 116 files, 1606 passed, 8 skipped (no builds yet).
- T3 red: folder.test.ts could not resolve `../src/list/folder.ts`; folder-import 12 failed and 1 passed (the plain-files drop). Green → 19 passed; `pnpm test` 118 files, 1633 passed.
- T4 red: picture.test.tsx could not resolve PictureDialog. Green → 8 passed. The existing assets-tab read-only test then failed
  (every button disabled) and was amended to exempt the view buttons; `pnpm test` 119 files, 1641 passed.
- After each of T2–T4: `pnpm typecheck` exit 0, `pnpm build:web && pnpm build:offline` exit 0, `CI=1 npx playwright test` 56 passed, 4 skipped.
- T5: `CI=1 npx playwright test apps/web/e2e/phase6.spec.ts` → 12 passed in all four projects. First `CI=1 pnpm release-check`:
  1 failure, phase3.spec "Scripts tab Test panel" in firefox-static (pattern Worker timing under load; my changes don't touch it).
  Re-ran it alone with `--repeat-each 3` → 6 passed. Second `CI=1 pnpm release-check` → **exit 0**: 119 files, 1641 tests, pack-smoke OK,
  Playwright 68 passed, 4 skipped.

## Decisions and risks (2, 5, 8 and 11 accepted by the controller)
1. **Default sort = "name" (controller ruling).** Today's order is name, then id (`bySummary`, workspace.ts:133); §2 meant
   "keep today's order". "Last edited" (newest `updatedAt` first) stays an option. Note V1 cards have no creator field, so the
   e2e sort test uses V2 cards.
2. Blank names sort as "" (first under Name). Blank or whitespace-only creators sort last under Creator. Form sorts by the raw `form` string.
3. `loadSort`, `saveSort`, `isSortKey` and `SORT_OPTIONS` are additions in filter.ts (storage follows theme.ts's try/catch pattern).
4. **skipped** counts every picked file that is not taken as a card: other extensions, dot paths, every file inside a card
   folder, and `ccedit-folder.json` anywhere. So cards + skipped = files picked. Each card folder (outermost only) is also listed once.
5. Summary uses singular forms ("1 card", "1 other file"). After Cancel it starts "Cancelled after N of M files. ". Stop in
   the storage dialog shows "Nothing was imported." and Escape counts as Stop. The storage check is the cards' total size
   against quota minus used. No figure (memory mode, or no estimate) means no dialog.
6. Batches pass `file.name`, not the relative path, to `importFiles`, so stored source names and export names stay as today.
   Failure reasons: "it couldn't be read: …", "the folder couldn't be read: …", "not a file or folder this browser can read".
7. Drop routing: a drop goes the folder way when `webkitGetAsEntry` exists and some item is a directory or has no entry.
   Otherwise (plain files, or no entries API) it uses today's code unchanged. A folder dropped on a read-only tab gives one
   "this tab is read-only" notice per card file, as dropped files do today.
8. New module `apps/web/src/list/drop-entries.ts` holds the entries walk (not in the plan head), so `folder.ts` stays pure. The
   `webkitdirectory` attribute is set with `setAttribute` in a callback ref, because React has no prop for it. Comments avoid
   the literal forbidden API names that the no-write-back test scans for. The hint and the drop overlay now mention folders.
9. PictureDialog builds its own blob URL from `bytes` (its type comes from `pictureType`, a signature sniff, because the
   interface carries no type) and revokes only that URL on close or unmount. The list's and the tab's URLs are never touched,
   which meets "unless the list or tab still uses it" without coordination.
10. A Radix dialog with no `Dialog.Trigger` does not restore focus on close. PictureDialog records `document.activeElement` in
    `onOpenAutoFocus` and focuses it again in `onCloseAutoFocus`.
11. In the list, a thumbnail with a picture becomes its own button ("View the picture of ‹name› full size"), outside the row's
    open button, because buttons can't nest. Clicking it opens the picture and no longer selects the card. Cards with no
    picture keep the letter inside the open button. Dialog titles: list "Picture of ‹name›"; Assets "‹name› (‹type›)".
12. In the Assets tab, `usePreviews` now returns `{ url, bytes }`. `data:image/…` URIs are decoded with `Uint8Array.fromBase64`
    (or percent-decoding). Web URLs get no button.
13. Playwright's directory `setInputFiles` includes dotfiles in both browsers, so the e2e expects 5 skipped (.DS_Store,
    notes.txt and the card folder's 3 files).
## Merged core6 text (Task 5)
- e2e: World Info test imports `fixtures/world-info/saltmarsh.json` (no top-level name) and finds its row by
  "st-world-info → V4 · lorebook", with "5 to review", no error badge and the `st-world-info` filter option.
- README: a World Info bullet in the Web editor section, and both rule ids in the Problems bullet. Main §8: rows quote the
  rules' single-host messages. Main §13 item 6 says name is the default sort.

Files: CardList.tsx (T2, T4); ImportZone.tsx (T3 replaces the whole file, so nothing may touch it first); app.css (T3, T4).

