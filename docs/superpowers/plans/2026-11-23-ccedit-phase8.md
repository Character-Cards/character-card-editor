# Character Card Editor — Phase 8 (V3.1 round trip, lint off the autosave path, the backlog) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a V4 field the user deleted stay deleted through V4 → V3.1 → V4, keep warning-only lint rules off the autosave path, and clear the phase 4–7 backlog of deferred minors.

**Architecture:** Lift steps that derive a V4 field from a source extension record it in a `derived` list on the object holding the field (card `data.extensions.ccedit.derived`, entry `extensions.ccedit.derived`); `v4AsV3` reads that list to rewrite or drop the source extension. Each `LintRule` declares `maxSeverity`, and `validate(..., { only: "errors" })` runs only rules that can report an error; the workspace summary uses it. The backlog items are small, local, test-first changes in core, workspace, web and CLI.

**Tech Stack:** unchanged from phase 7 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, React 19.3.1, Vite 8.3.6, fflate, @playwright/test 1.65.0). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase8-design.md` ("§" below), building on the main and phase 2–7 specs.

## Global Constraints

- **Originals are never overwritten.** CLI: the `safety.ts` guard on every written path; `--force` rules unchanged. Web: no write-back API. Every CLI test runs through `cliKeeping`.
- **Nothing lost silently.** A dropped source extension (§2) records an `info` change; every refusal or skipped check (§4) says so in a diagnostic, problem or message.
- **No network.** CSPs unchanged; every Playwright test runs under the network guard.
- **Existing behaviour unchanged except where the spec changes it.** A V4 card with no `derived` record converts exactly as today (golden checks); a plain conversion's V3.1 output is byte-identical to today's; the summary's error count is unchanged on the golden corpus and every lint fixture; CLI `validate` output unchanged.
- **Phase 2 editing rules and one editing tab** unchanged.
- **Purity.** `packages/core/src` has no `node:`, `process`, `Buffer` or DOM. Input-keyed assignments use `own()`.
- **Test-first.** Each behaviour change starts with a failing test (record the red run); test-only items add the missing test.
- **Timing tests** use generous bounds (the spec's 1500 ms for `summarize()` on 20,000 entries is the only new wall-clock assertion).
- **Tooling:** ESM, TypeScript 7.0.2 strict, `.ts`/`.tsx` relative imports, exact pins. Web tasks run both builds and `CI=1` Playwright on all four projects. README lines ≤ 120 characters.
- **Never write into `/home/ramccor/repos/chatbot`.**
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Scope: all ledger minors; the V3.1 round-trip fix; lint off the main thread (realised as off the autosave path, §3).
- The npm repository URL waits until the repository has a remote.
- The phase 7 residual (the 1500 ms timing line in `voxta.test.ts`) joins the core backlog (§4.1 item 8).

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Core: `derived` record and V3.1 down-conversion (§2) | core8 |
| 1 | Core and workspace: `maxSeverity`, `only: "errors"`, summary (§3) | core8 |
| 2 | Core backlog (§4.1) | core8 |
| 3 | Workspace backlog (§4.2) | ws8 |
| 4 | Web backlog (§4.3) | web8 |
| 5 | CLI backlog (§4.4), README (§4.5), main §13 phase 8 entry, final verification | cli8 |

## Shared interfaces (binding)

```ts
// packages/core/src/validate/rule.ts (Task 1)
export interface ValidateOptions {
  pending?: readonly string[];
  /** "errors": the schema plus only the rules whose maxSeverity is "error" (the autosave summary). */
  only?: "errors";
}
export interface LintRule {
  id: string;
  /** The highest severity check() can report; a test checks every rule against its fixtures. */
  maxSeverity: Severity;           // Severity from model.ts: "error" | "warning" | "info"
  check(doc: JsonObject, kind: "card" | "lorebook", options: ValidateOptions): Diagnostic[];
  fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
}
// packages/workspace/src/summary.ts (Task 1): summarize() counts errors from validate(card, kind, { only: "errors" }).

// The derived record (Task 0) — plain JSON in the V4 document, sorted and de-duplicated:
//   card:  data.extensions.ccedit.derived: string[]      // "variables"  (from extensions.risuai.defaultVariables)
//   entry: <entry>.extensions.ccedit.derived: string[]   // "decorators" (from the entry's SillyTavern fields, Appendix F)
// v4AsV3 (down/down.ts, down/appendix-f.ts): for each name, write the source extension from the current V4 value;
// when the V4 value is absent, drop the source extension with an info change (messages verbatim from §2).
// The derived list itself is never written to V3.1 output; the lift re-derives it (see Contract additions, Task 0).
```

## Cross-task agreements (binding)

- All four writers start from master `c8e9371` (plus this plan head). Tasks 0–2 are one writer's stack; Tasks 3, 4 and 5 touch disjoint files from Tasks 0–2 and from each other, except where noted here.
- Task 1 owns `packages/workspace/src/summary.ts`; Task 3 leaves it alone.
- Task 2 owns every lint rule's behaviour change (§4.1 items 2, 5, 6); Task 1 adds only `maxSeverity` to each rule. Task 2's diffs apply on top of Task 1.
- Task 5 owns every README edit and the main §13 phase 8 entry; earlier tasks leave both alone.
- Final verification (Task 5's last step) runs `CI=1 pnpm release-check` on the full stack 0 → 5.

---

## Contract additions from the writers (accepted)

- Task 0: the `derived` record is never written to V3.1 output, not even inside `extensions.ccedit.v4` (kept-V4 refuses
  pointers in its own namespace); the lift re-derives it on re-read, so a plain conversion stays byte-identical (a
  sha256 table over 39 fixture items pins it). "Built from the entry's SillyTavern fields" means any `ST_SETTINGS`
  key that gives a decorator line (`appendix-f-entries.ts`); second keys don't count. Down-conversion touches only the
  settings those lines cover; a changed run writes the keys from it with
  `decorators changed in V4; SillyTavern settings written from them: …; not written: …`. Rejecting an entry's
  judgement also removes its record, so core `decisions.ts` `editPath` ignores ops under `/extensions/ccedit`.
- Task 1: the red test for §3 is a `validate`-call spy (the 1500 ms bound already passes on master). Every lint
  fixture's `found()` call checks `maxSeverity` and the `only: "errors"` count through a `checkedValidate` helper.
- Task 2: §4.1.2 reads a missing `#n` path as a repeat only when pending also holds the same step at the base path;
  otherwise the warning goes on the parent (two lint-content expectations change: `/data/scripts#2` and
  `/data/tags#10` alone point at `/data`). §4.1.4's asset order is a new `"assets"` key in `ccedit-folder.json`,
  written only when the card has assets; older folders pack in path order. §4.1.5's quote-aware scan also stops
  `src=` inside a quoted value being reported. §4.1.7 needed no code (both cases pinned).
- Task 3: §4.2.3's "notice" is a new additive `WorkspaceEvent` `{ type: "notice"; id; message }` ("Undo skipped: the
  newest change is being undone by another undo."). The web editor does not show it yet (left as designed for this
  phase). "Redo counted once" is `History.undoBeneath` counting a picture buffer shared with the previous step once.
  A format-1 backup ignores `origin`, so a card there with `extractedFrom` fails with a reason.
- Task 4: the embedded-icon check is keyed on card id plus `updatedAt`; the picture dialog gains optional `opener`
  and `restoreFocus` props; only a dropped folder (not the `webkitdirectory` picker) shows walk progress and Cancel;
  a failed PWA install deletes the cache only if the install created it. Apply-decisions `busy` and Book-name flush
  already behaved; both are pinned by tests.
- Task 5: `underDir` (a text join in `cli/src/inputs.ts`) keeps `..` in an operand from being collapsed lexically;
  `folderBase` uses `realpathSync.native`. `diff`'s non-`FolderError` case is tested with a mocked `packFolder`.
- Full stack 0 → 5 (S/plan8/try-stack): `CI=1 pnpm release-check` exit 0, 143 files, 2133 tests, pack-smoke OK,
  Playwright 80 passed, 4 skipped.

---

### Task 0: Core: `derived` record and V3.1 down-conversion (§2)

**Goal:** A V4 field the lift built from a source extension is named in a `derived` list on its holder, and `v4AsV3` writes that extension from the current V4 value or drops it (info) when the value is gone, so a deleted `variables` or a removed entry decorator run stays deleted through V4 → V3.1 → V4.

**Files:**
- Modify: `packages/core/src/recorder.ts` (`markDerived`), `packages/core/src/lift/appendix-f-card.ts` (variables step records `"variables"`), `packages/core/src/lift/appendix-f-entries.ts` (`PLACEMENT`/`ROLES` exported, `StSetting`, `ST_SETTINGS`, entries record `"decorators"`, the judgement's reject also restores the entry's `extensions.ccedit`), `packages/core/src/down/appendix-f.ts` (`writeStSettings`), `packages/core/src/down/down.ts` (`takeDerived`, `Down.stSettings`, the variables-removed branch), `packages/core/src/decisions.ts` (`editPath` skips ops on `extensions.ccedit`)
- Create / Test: `packages/core/test/derived.test.ts`
- Test (modify): `packages/core/test/roundtrip-v31.test.ts` (both known-limitation exclusions removed), `packages/core/test/appendix-f-card.test.ts`, `packages/core/test/appendix-f-entries.test.ts`

**Acceptance Criteria:**
- [ ] Lifting a card whose `extensions.risuai.defaultVariables` becomes `data.variables` gives `data.extensions.ccedit.derived` = `["variables"]`. Lifting a SillyTavern entry whose own extension fields (`position` 0/1/4 with `depth`/`role`, `useProbability`+`probability` < 100, `exclude_recursion`, `prevent_recursion`, `match_whole_words`, `delay` > 0) give a decorator gives that entry `extensions.ccedit.derived` = `["decorators"]`, also when the run is already in the content (re-reading a V3.1 export). Lists are sorted and de-duplicated (`markDerived`). Appendix F off: no record.
- [ ] Rejecting an entry's `appendix-f.sillytavern-entry` judgement removes the record with the decorators (`extensions` back to the plain §13 result); editing it still sets `/…/content` (`editPath` ignores the bookkeeping op) and keeps the record.
- [ ] `v4AsV3` never writes `derived` (and drops an `extensions.ccedit` left empty by removing it). With `"variables"` recorded and `data.variables` absent, `risuai.defaultVariables` is dropped with an info change `down.variables` at `/data/variables`, message exactly `variables removed in V4; RisuAI's defaultVariables not written`. With `"decorators"` recorded, each F.1 setting the entry's fields give lines for is kept when the run agrees, written from the run when it differs, and its keys removed when the run lacks it (or SillyTavern can't say it); one info change `down.decorators` at the entry: `decorators removed in V4; SillyTavern settings not written` when the run is empty, else `decorators changed in V4; SillyTavern settings written from them: <keys>` / `…; not written: <keys>`.
- [ ] No record (an older V4 card, Appendix F off, a rejected judgement): output as today. A plain conversion's V3.1 bytes (`writeCard(..., "json", { target: "v31", provenance })`) are identical to master's for all 39 fixture items (sha256 table in `derived.test.ts`).
- [ ] The `roundtrip-v31.test.ts` golden-mutation property drops `variables` (now in `OPTIONAL`) and strips entry runs (`bare`), with no exclusion comments left.

**Verify:** `npx vitest run packages/core/test/derived.test.ts packages/core/test/roundtrip-v31.test.ts packages/core/test/appendix-f-card.test.ts packages/core/test/appendix-f-entries.test.ts` → 4 files, 75 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → 137 files, 2019 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: failing tests.** Create `packages/core/test/derived.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { applyDecisions, decisionKey, editPath, liftFileItems, liftJson, v4AsV3, writeCard, type Json, type JsonObject } from "../src/index.ts";
import { markDerived } from "../src/recorder.ts";

// Phase 8 §2: a V4 field the lift built from a source extension is named in a `derived` list on its holder, and
// v4AsV3 writes that extension from the current V4 value, or drops it (info) when the value is gone.

const v3 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "D", ...data } });
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const extOf = (holder: JsonObject) => (holder.extensions ?? {}) as JsonObject;
const cceditOf = (holder: JsonObject) => extOf(holder).ccedit as JsonObject | undefined;
const entriesOf = (doc: JsonObject) => (dataOf(doc).character_book as JsonObject).entries as JsonObject[];
const down = (doc: JsonObject) => v4AsV3(doc, "card");
const json = (bytes: Uint8Array): JsonObject => JSON.parse(new TextDecoder().decode(bytes)) as JsonObject;
const v31 = (doc: JsonObject) => json(writeCard(doc, { assets: {} }, "json", { target: "v31" }).bytes);

const risuCard = () => v3({ extensions: { risuai: { defaultVariables: "a=1\nb=2", utilityBot: false } } });
/** Two SillyTavern entries: the first placed at depth 2 as a user message, the second with a 40% chance and a delay. */
const stCard = () => v3({
  character_book: {
    entries: [
      { keys: ["x"], content: "deep lore", extensions: { position: 4, depth: 2, role: 1, other: "kept" } },
      { keys: ["y"], content: "rare lore", extensions: { useProbability: true, probability: 40, delay: 3 } },
      { keys: ["z"], content: "plain lore", extensions: { other: "kept" } },
    ],
  },
});

describe("the lift records what it derived", () => {
  test("RisuAI's defaultVariables: the card's derived names variables", () => {
    const { doc } = liftJson(risuCard());
    expect(dataOf(doc).variables).toEqual({ a: "1", b: "2" });
    expect(cceditOf(dataOf(doc))!.derived).toEqual(["variables"]);
  });
  test("SillyTavern's entry settings: each entry whose run they give names decorators", () => {
    const entries = entriesOf(liftJson(stCard()).doc);
    expect(entries.map((e) => e.content)).toEqual(["@@depth 2\n@@role user\n\ndeep lore", "@@probability 40\n@@activate_only_after 3\n\nrare lore", "plain lore"]);
    expect(entries.map((e) => cceditOf(e)?.derived)).toEqual([["decorators"], ["decorators"], undefined]);
  });
  test("with Appendix F off nothing is derived and nothing is recorded", () => {
    expect(cceditOf(dataOf(liftJson(risuCard(), { appendixF: false }).doc))).toBeUndefined();
    for (const e of entriesOf(liftJson(stCard(), { appendixF: false }).doc)) expect(cceditOf(e)).toBeUndefined();
  });
  test("rejecting the SillyTavern judgement takes the record away with the decorators", () => {
    const { doc, report } = liftJson(stCard());
    const judgement = report.changes.find((c) => c.step === "appendix-f.sillytavern-entry" && c.path === "/data/character_book/entries/0")!;
    const rejected = applyDecisions(doc, report, { [decisionKey(judgement)]: { kind: "reject" } }).doc;
    const [first, second] = entriesOf(rejected);
    expect(first!.content).toBe("deep lore");
    expect(first!.extensions).toEqual({ position: 4, depth: 2, role: 1, other: "kept" });
    expect(cceditOf(second!)!.derived).toEqual(["decorators"]);
  });
  test("editing that judgement still sets the entry's content (editPath skips the record's op) and keeps the record", () => {
    const { doc, report } = liftJson(stCard());
    const judgement = report.changes.find((c) => c.step === "appendix-f.sillytavern-entry" && c.path === "/data/character_book/entries/0")!;
    expect(editPath(judgement)).toBe("/data/character_book/entries/0/content");
    const edited = applyDecisions(doc, report, { [decisionKey(judgement)]: { kind: "edit", value: "@@depth 9\n\ndeep lore" } }).doc;
    expect(entriesOf(edited)[0]!.content).toBe("@@depth 9\n\ndeep lore");
    expect(cceditOf(entriesOf(edited)[0]!)!.derived).toEqual(["decorators"]);
  });
  test("re-reading the V3.1 export records the same (its run is already in the content)", () => {
    const first = liftJson(stCard()).doc;
    const again = liftJson(v31(first)).doc;
    expect(entriesOf(again).map((e) => e.content)).toEqual(entriesOf(first).map((e) => e.content));
    expect(entriesOf(again).map((e) => cceditOf(e)?.derived)).toEqual([["decorators"], ["decorators"], undefined]);
    expect(cceditOf(dataOf(liftJson(v31(liftJson(risuCard()).doc)).doc))!.derived).toEqual(["variables"]);
  });
  test("the list is sorted and de-duplicated", () => {
    const holder: JsonObject = {};
    markDerived(holder, "variables");
    markDerived(holder, "decorators");
    markDerived(holder, "variables");
    expect(holder).toEqual({ extensions: { ccedit: { derived: ["decorators", "variables"] } } });
  });
});

describe("v4AsV3 writes a derived extension from the V4 value", () => {
  test("the record itself is never written to V3.1", () => {
    const out = down(liftJson(v3({ ...dataOf(risuCard()), ...dataOf(stCard()) })).doc).doc;
    expect(cceditOf(dataOf(out))).toBeUndefined();
    for (const e of entriesOf(out)) expect(cceditOf(e)).toBeUndefined();
  });
  test("variables deleted in V4: defaultVariables is not written (info)", () => {
    const doc = liftJson(risuCard()).doc;
    delete dataOf(doc).variables;
    const { doc: out, changes } = down(doc);
    expect(extOf(dataOf(out)).risuai).toEqual({ utilityBot: false });
    expect(changes).toContainEqual(expect.objectContaining({
      step: "down.variables", kind: "info", path: "/data/variables", before: "a=1\nb=2", after: undefined,
      message: "variables removed in V4; RisuAI's defaultVariables not written",
    }));
    expect(dataOf(liftJson(v31(doc)).doc).variables).toBeUndefined();
  });
  test("an edited variable is written from the V4 value", () => {
    const doc = liftJson(risuCard()).doc;
    dataOf(doc).variables = { a: "9" };
    expect((extOf(dataOf(down(doc).doc)).risuai as JsonObject).defaultVariables).toBe("a=9");
  });
  test("decorators removed in V4: the entry's SillyTavern settings are not written (info)", () => {
    const doc = liftJson(stCard()).doc;
    entriesOf(doc)[0]!.content = "deep lore";
    const { doc: out, changes } = down(doc);
    expect(extOf(entriesOf(out)[0]!)).toEqual({ other: "kept" });
    expect(changes).toContainEqual(expect.objectContaining({
      step: "down.decorators", kind: "info", path: "/data/character_book/entries/0",
      before: { position: 4, depth: 2, role: 1 }, after: undefined,
      message: "decorators removed in V4; SillyTavern settings not written",
    }));
    const again = entriesOf(liftJson(v31(doc)).doc);
    expect(again[0]!.content).toBe("deep lore");
    expect(cceditOf(again[0]!)).toBeUndefined();
  });
  test("one decorator removed, one edited: those settings follow the run", () => {
    const doc = liftJson(stCard()).doc;
    entriesOf(doc)[0]!.content = "@@depth 6\n@@role assistant\n\ndeep lore";
    entriesOf(doc)[1]!.content = "@@probability 40\n\nrare lore";
    const { doc: out, changes } = down(doc);
    expect(extOf(entriesOf(out)[0]!)).toEqual({ position: 4, depth: 6, role: 2, other: "kept" });
    expect(extOf(entriesOf(out)[1]!)).toEqual({ useProbability: true, probability: 40 });
    expect(changes.filter((c) => c.step === "down.decorators").map((c) => [c.path, c.message])).toEqual([
      ["/data/character_book/entries/0", "decorators changed in V4; SillyTavern settings written from them: depth, role"],
      ["/data/character_book/entries/1", "decorators changed in V4; SillyTavern settings not written: delay"],
    ]);
    const again = entriesOf(liftJson(v31(doc)).doc);
    expect(again.map((e) => e.content)).toEqual(["@@depth 6\n@@role assistant\n\ndeep lore", "@@probability 40\n\nrare lore", "plain lore"]);
  });
  test("an entry's record moves with it when the entries are reordered", () => {
    const doc = liftJson(stCard()).doc;
    const book = dataOf(doc).character_book as JsonObject;
    book.entries = [...entriesOf(doc)].reverse();
    entriesOf(doc)[2]!.content = "deep lore"; // the first entry, now last
    const { doc: out } = down(doc);
    expect(entriesOf(out).map((e) => extOf(e))).toEqual([{ other: "kept" }, { useProbability: true, probability: 40, delay: 3 }, { other: "kept" }]);
  });
  test("no record (an older V4 card, Appendix F off): the extensions are carried as today", () => {
    const strip = (doc: JsonObject) => {
      delete extOf(dataOf(doc)).ccedit;
      for (const e of entriesOf(doc)) delete extOf(e).ccedit;
      return doc;
    };
    const doc = strip(liftJson(v3({ ...dataOf(risuCard()), ...dataOf(stCard()) })).doc);
    delete dataOf(doc).variables;
    entriesOf(doc)[0]!.content = "deep lore";
    const { doc: out, changes } = down(doc);
    expect((extOf(dataOf(out)).risuai as JsonObject).defaultVariables).toBe("a=1\nb=2");
    expect(extOf(entriesOf(out)[0]!)).toEqual({ position: 4, depth: 2, role: 1, other: "kept" });
    expect(changes.filter((c) => c.step === "down.decorators" || c.step === "down.variables")).toEqual([]);
  });
});

describe("a plain conversion's V3.1 output is byte-identical to master 15f4b37's", () => {
  // sha256 (first 16 hex digits) of writeCard(liftFileItems(file)[i].doc, binaries, "json", { target: "v31", provenance })
  // with Appendix F on, recorded on master 15f4b37 before the derived record existed.
  const MASTER: Record<string, string> = {
    "golden/inputs/v2-card.json": "dbf747ebc90e9c0e",
    "golden/inputs/v2-labelled-31.json": "ed352d1de66959ea",
    "golden/inputs/v3-assets.json": "0cc5d98b86e43b70",
    "golden/inputs/v3-book-fields.json": "41b497033067dfa5",
    "golden/inputs/v3-lorebook-decorators.json": "6133a29f2e3a5706",
    "golden/inputs/v3-lorebook-ids.json": "9ba7f5907e4fb82e",
    "golden/inputs/v3-lorebook-locales.json": "c9415af6358749b3",
    "golden/inputs/v3-lorebook-position.json": "0025ac9dbe4e1e87",
    "golden/inputs/v3-lorebook-secondary.json": "dac443f19aa00486",
    "golden/inputs/v3-minimal.json": "25805622b387eed2",
    "golden/inputs/v3-notes-multilingual.json": "457b3bb04d7944bd",
    "golden/inputs/v3-notes-with-locales.json": "89bdaab5ecd238db",
    "golden/inputs/v3-nulls-and-types.json": "ccb0fa9cc874a576",
    "golden/inputs/v3-placeholders.json": "8a82c0794aefd623",
    "golden/inputs/v3-st-risu-extensions.json": "3f659ba332a4a296",
    "golden/inputs/v3-tags-no-key.json": "6680fab01b190ad2",
    "golden/inputs/v3-tags.json": "1802ab738406b5d3",
    "golden/inputs/v3-talkativeness-bad.json": "be6e92e92a7b9e79",
    "golden/inputs/v31-keys.json": "a5f6863c80deb198",
    "world-info/saltmarsh.json": "a6de235381d27088",
    "apps/agnai/character-attributes.json": "7727fd027f719414",
    "apps/agnai/character-boostyle.json": "6116dee994ba3545",
    "apps/agnai/character-sbf.json": "8b42e707cc4ccf03",
    "apps/agnai/character-text.json": "8fd02115aebe8e42",
    "apps/agnai/character-wpp.json": "113053f7e72187cf",
    "apps/agnai/memory-book.json": "43ae5ced0433b04d",
    "apps/agnai/textgen.json": "5c5b1724da6aab69",
    "apps/risu/harbour-rules.json": "7b18b07542da7e75",
    "apps/risu/saltmarsh-lore.json": "e8e267adf26f4869",
    "apps/risu/tidewatch.module.charx": "44e98e60a886f854",
    "apps/risu/tidewatch.risum": "78fd46a09c71ee9d",
    "apps/voxta/harbour-export.zip#7c2e3a4f-0000-4000-8000-000000000003": "83d16f8ae854c9e3",
    "apps/voxta/harbour-export.zip#6b1d2f3e-0000-4000-8000-000000000002": "39620137ea68c962",
    "apps/voxta/harbour-export.zip#8d3f4b5a-0000-4000-8000-000000000004": "ef9b634d8f2fbe30",
    "apps/voxta/harbour-export.zip#9e4a5c6b-0000-4000-8000-000000000005": "776090d167d18b2a",
    "apps/voxta/harbour.voxpkg#6b1d2f3e-0000-4000-8000-000000000002": "f519d999498ae7ce",
    "apps/voxta/harbour.voxpkg#7c2e3a4f-0000-4000-8000-000000000003": "26ca0b5f3c1a4bd0",
    "apps/voxta/harbour.voxpkg#8d3f4b5a-0000-4000-8000-000000000004": "a8aaa95d66034435",
    "apps/voxta/harbour.voxpkg#9e4a5c6b-0000-4000-8000-000000000005": "59cf1f1adfd21e3f",
  };
  const fixtures = new URL("../../../fixtures/", import.meta.url);
  const files = [
    ...readdirSync(new URL("golden/inputs/", fixtures)).sort().map((f) => `golden/inputs/${f}`),
    "world-info/saltmarsh.json",
    ...["agnai", "risu", "voxta"].flatMap((d) => readdirSync(new URL(`apps/${d}/`, fixtures)).sort().map((f) => `apps/${d}/${f}`)),
  ];
  test("every fixture", () => {
    const now: Record<string, string> = {};
    let derived = 0;
    const count = (v: Json): void => {
      if (Array.isArray(v)) v.forEach(count);
      else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) (k === "derived" ? derived++ : count(x));
    };
    for (const rel of files) {
      const name = rel.split("/").at(-1)!;
      for (const lifted of liftFileItems(new Uint8Array(readFileSync(new URL(rel, fixtures))), name)) {
        count(lifted.doc);
        const provenance = { sha256: lifted.source.sha256, fileName: name, form: lifted.report.form, converter: "ccedit test" };
        const written = writeCard(lifted.doc, lifted.binaries, "json", { target: "v31", provenance });
        now[`${rel}${lifted.item ? `#${lifted.item.id}` : ""}`] = createHash("sha256").update(written.bytes).digest("hex").slice(0, 16);
      }
    }
    expect(now).toEqual(MASTER);
    expect(derived).toBeGreaterThan(5); // the corpus does reach the new code
  });
});
```

The hash table was recorded on master `15f4b37` (sha256 of the V3.1 bytes, first 16 hex digits); it must not be regenerated.

Modify `packages/core/test/roundtrip-v31.test.ts`, `packages/core/test/appendix-f-card.test.ts` and `packages/core/test/appendix-f-entries.test.ts` (each diff block applies with `git apply` from the repository root):

```diff
diff --git a/packages/core/test/appendix-f-card.test.ts b/packages/core/test/appendix-f-card.test.ts
index 84ff444..9230912 100644
--- a/packages/core/test/appendix-f-card.test.ts
+++ b/packages/core/test/appendix-f-card.test.ts
@@ -98,11 +98,14 @@ describe("in liftJson", () => {
     liftJson(input);
     expect(input).toEqual(before);
   });
-  test("rejecting restores the §13 result, except mechanical variables", () => {
+  test("rejecting restores the §13 result, except mechanical variables and their derived record", () => {
     const on = liftJson(input);
     const off = liftJson(input, { appendixF: false });
     const rejected = applyGuesses(on.doc, on.report, "reject") as JsonObject;
     delete (rejected.data as JsonObject).variables;
+    const ext = (rejected.data as JsonObject).extensions as JsonObject;
+    expect(ext.ccedit).toEqual({ derived: ["variables"] });
+    delete ext.ccedit;
     expect(rejected).toEqual(off.doc);
   });
   test("a dropped flag command is a loss, kept, and rejecting restores the §13 result", () => {
diff --git a/packages/core/test/appendix-f-entries.test.ts b/packages/core/test/appendix-f-entries.test.ts
index f984342..14f92d5 100644
--- a/packages/core/test/appendix-f-entries.test.ts
+++ b/packages/core/test/appendix-f-entries.test.ts
@@ -98,14 +98,17 @@ test("rejecting every judgement gives the §13 result; judgements are disjoint",
   expect(applyGuesses(on.doc, on.report, "reject")).toEqual(off.doc);
 });
 
-describe("agreeing settings record nothing", () => {
+describe("agreeing settings record nothing but the derived record (phase 8 §2)", () => {
   test.each([
-    ["position before_char with extensions.position 0", { content: "a", position: "before_char", extensions: { position: 0 } }],
-    ["position after_char with extensions.position 1", { content: "a", position: "after_char", extensions: { position: 1 } }],
-    ["selectiveLogic 3 with one second key", { content: "a", secondary_keys: ["k"], selective: true, extensions: { selectiveLogic: 3 } }],
-  ])("%s", (_name, entry) => {
+    ["position before_char with extensions.position 0", { content: "a", position: "before_char", extensions: { position: 0 } }, ["decorators"]],
+    ["position after_char with extensions.position 1", { content: "a", position: "after_char", extensions: { position: 1 } }, ["decorators"]],
+    ["selectiveLogic 3 with one second key", { content: "a", secondary_keys: ["k"], selective: true, extensions: { selectiveLogic: 3 } }, undefined],
+  ])("%s", (_name, entry, derived) => {
     const on = liftJson(card(entry as JsonObject));
     const off = liftJson(card(entry as JsonObject), { appendixF: false });
+    const ext = entriesOf(on.doc)[0]!.extensions as JsonObject;
+    expect((ext.ccedit as JsonObject | undefined)?.derived).toEqual(derived);
+    delete ext.ccedit;
     expect(on.doc).toEqual(off.doc);
     expect(on.report.changes.filter((c) => c.step === "appendix-f.sillytavern-entry")).toEqual([]);
   });
@@ -136,5 +139,6 @@ test("an existing @@role is named in the message and the judgement owns only wha
   const { report } = liftJson(card({ content: "@@role user\nl", extensions: { position: 4 } }));
   const j = report.changes.find((c) => c.step === "appendix-f.sillytavern-entry")!;
   expect(j.message).toMatch(/@@depth 4 \(the entry's own @@role stays\)/);
-  expect(j.alternatives![0]!.apply.map((o) => o.path)).toEqual(["/data/character_book/entries/0/content"]);
+  // and the derived record it made (phase 8 §2), which a reject takes away with the decorators
+  expect(j.alternatives![0]!.apply.map((o) => o.path)).toEqual(["/data/character_book/entries/0/content", "/data/character_book/entries/0/extensions/ccedit"]);
 });
diff --git a/packages/core/test/roundtrip-v31.test.ts b/packages/core/test/roundtrip-v31.test.ts
index d9786a6..1c94e00 100644
--- a/packages/core/test/roundtrip-v31.test.ts
+++ b/packages/core/test/roundtrip-v31.test.ts
@@ -3,9 +3,10 @@ import fc from "fast-check";
 import { unzipSync } from "fflate";
 import { readFileSync, readdirSync } from "node:fs";
 import {
-  liftFile, liftJson, parseRun, readChunks, readText, serializeRun, v4AsV3, validate, withBodyText, writeCard, type Json, type JsonObject,
+  liftFile, liftJson, parseRun, readChunks, readText, serializeRun, v4AsV3, validate, withBodyText, withLines, writeCard, type Json, type JsonObject,
   type OutputFormat,
 } from "../src/index.ts";
+import { ST_SETTINGS } from "../src/lift/appendix-f-entries.ts";
 import { makePng } from "./helpers/png.ts";
 
 // Texts without <BOT>/<CHAR>/<USER> (the lift rewrites those), tags without nsfw and point-of-view tags (a 3.1
@@ -75,13 +76,28 @@ const cardArb = fc.record({
 }).map(({ book, ...data }) => liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: defined({ ...data, character_book: book }) }).doc);
 
 const POV = new Set(["female pov", "male pov", "any pov", "nsfw"]);
-/** The V4 card as the round trip must give it back: what V3 makes of extensions (regex_scripts, risuai) and the
- * tags 3.1 needs (nsfw, point-of-view) aside. */
+/** An entry's SillyTavern settings that Appendix F.1 reads as decorators, and v4AsV3 writes back from them. */
+const ST_KEYS = new Set(ST_SETTINGS.flatMap((s) => s.keys));
+/** The V4 card as the round trip must give it back: what V3 makes of extensions (regex_scripts, risuai, an entry's
+ * SillyTavern settings and its derived record) and the tags 3.1 needs (nsfw, point-of-view) aside. */
 function comparable(doc: JsonObject): JsonObject {
   const data = { ...(doc.data as JsonObject) };
   const { regex_scripts: _r, risuai: _x, ccedit: _c, ...ext } = data.extensions as JsonObject;
   data.extensions = ext;
   data.tags = (data.tags as string[]).filter((t) => !POV.has(t));
+  const book = data.character_book as JsonObject | undefined;
+  if (book && Array.isArray(book.entries)) {
+    data.character_book = { ...book, entries: book.entries.map((e) => {
+      const entry = e as JsonObject;
+      const own = Object.fromEntries(Object.entries((entry.extensions ?? {}) as JsonObject).filter(([k]) => !ST_KEYS.has(k)));
+      if (own.ccedit) {
+        const { derived: _d, ...rest } = own.ccedit as JsonObject;
+        if (Object.keys(rest).length) own.ccedit = rest;
+        else delete own.ccedit;
+      }
+      return { ...entry, extensions: own };
+    }) };
+  }
   return { ...doc, data };
 }
 const json = (bytes: Uint8Array): Json => JSON.parse(new TextDecoder().decode(bytes));
@@ -124,22 +140,21 @@ const goldenRoot = new URL("../../../fixtures/golden/inputs/", import.meta.url);
 const golden: JsonObject[] = readdirSync(goldenRoot).filter((f) => f.endsWith(".json")).sort()
   .map((f) => liftJson(JSON.parse(readFileSync(new URL(f, goldenRoot), "utf8"))).doc);
 /** Optional data fields a mutation may drop from a golden card (required ones stay, so the card stays valid).
- * Known limitation (deferred, needs a lift-side record): `variables` is replaced but never dropped. With the field
- * gone, the V3.1 export carries the card's risuai.defaultVariables unchanged and a re-upgrade brings the variables
- * back. The export can't drop it: the V4 document can't tell "the user deleted the variables" from "they were never
- * lifted" (Appendix F off, or its judgement rejected), where defaultVariables is RisuAI's own data to keep. */
+ * Dropping `variables` the lift built from RisuAI's defaultVariables must not bring them back (phase 8 §2). */
 const OPTIONAL = ["nickname", "source", "creation_date", "modification_date", "depth_prompt", "rating", "license", "content_warnings",
   "characters_adult", "narration", "user_pov", "talkativeness", "appearance", "picture_prompt", "voice", "language",
-  "localizations", "assets", "character_book", "scripts"];
-/** A golden card with some fields replaced by generated ones (cardArb's), some optional fields dropped, and some
- * lorebook entries' text rewritten: realistic shapes the arbitrary cards alone don't reach. */
+  "localizations", "assets", "character_book", "scripts", "variables"];
+/** A golden card with some fields replaced by generated ones (cardArb's), some optional fields dropped, some
+ * lorebook entries' text rewritten and some entries' decorators removed: realistic shapes the arbitrary cards alone
+ * don't reach. */
 const mutatedGolden = fc.record({
   base: fc.constantFrom(...golden),
   donor: cardArb,
-  replace: fc.subarray(["name", "description", "tags", "alternate_greetings", ...OPTIONAL, "variables", "extensions"]),
+  replace: fc.subarray(["name", "description", "tags", "alternate_greetings", ...OPTIONAL, "extensions"]),
   drop: fc.subarray(OPTIONAL),
   contents: fc.array(content, { maxLength: 4 }),
-}).map(({ base, donor, replace, drop, contents }) => {
+  bare: fc.array(fc.boolean(), { maxLength: 4 }),
+}).map(({ base, donor, replace, drop, contents, bare }) => {
   const doc = structuredClone(base);
   const data = doc.data as JsonObject;
   const from = donor.data as JsonObject;
@@ -151,12 +166,12 @@ const mutatedGolden = fc.record({
   // As for cardArb: no nsfw or point-of-view tags (a 3.1 reader reads those as a rating and a user_pov).
   data.tags = (data.tags as string[]).filter((t) => !POV.has(t.trim().toLowerCase()));
   const entries = (data.character_book as JsonObject | undefined)?.entries;
-  // Known limitation (deferred, needs a lift-side record): the entry's text changes but its decorators stay. With a
-  // lifted SillyTavern entry's decorators removed, the V3.1 export still carries its ST settings (position, depth,
-  // probability, …) and a re-upgrade derives the decorators again. The export can't drop them: the V4 document can't
-  // tell "the user removed the decorators" from "they were never lifted" (Appendix F off, or its judgement rejected).
+  // Rewritten text keeps the entry's decorators; a bare entry loses them, and a lifted SillyTavern entry's settings
+  // must then not bring them back (phase 8 §2).
   const rewrite = (e: JsonObject, text: string) => { e.content = serializeRun(withBodyText(parseRun(String(e.content ?? "")), text)); };
+  const strip = (e: JsonObject) => { e.content = serializeRun(withLines(parseRun(String(e.content ?? "")), [])); };
   if (Array.isArray(entries)) contents.forEach((c, i) => { if (i < entries.length) rewrite(entries[i] as JsonObject, c); });
+  if (Array.isArray(entries)) bare.forEach((b, i) => { if (b && i < entries.length) strip(entries[i] as JsonObject); });
   return withoutFingerprints(doc);
 });
 
```

- [ ] **Step 2: run them and see them fail.** `npx vitest run packages/core/test/derived.test.ts packages/core/test/roundtrip-v31.test.ts packages/core/test/appendix-f-card.test.ts packages/core/test/appendix-f-entries.test.ts` → 4 files failed, 15 tests failed, 50 passed: every `derived.test.ts` test (`markDerived is not a function`, `Cannot read properties of undefined (reading 'derived')`, `expected { defaultVariables: 'a=1\nb=2', … } to deeply equal { utilityBot: false }`; "every fixture" fails only on the derived count), the four changed appendix-f tests, and `roundtrip-v31.test.ts` fails to load (`Cannot read properties of undefined (reading 'flatMap')`: no `ST_SETTINGS` yet). With only `ST_SETTINGS` in place, the golden-mutation property fails with a `StRisu` counterexample whose `variables` come back.

- [ ] **Step 3: implement.** Apply:

```diff
diff --git a/packages/core/src/decisions.ts b/packages/core/src/decisions.ts
index 73daad9..d4bcbf5 100644
--- a/packages/core/src/decisions.ts
+++ b/packages/core/src/decisions.ts
@@ -34,13 +34,16 @@ export function decisionKey(change: Pick<Change, "step" | "path" | "before">): s
   return change.step + change.path + bytesToHex(sha256(encoder.encode(text)));
 }
 
+/** An op on a holder's own extensions.ccedit: the lift's bookkeeping (phase 8 §2's derived record), not a value. */
+const BOOKKEEPING = /\/extensions\/ccedit(?:\/|$)/;
+
 /**
- * Where an edited value goes: the path of alternatives[0]'s op when it has exactly one (that is where the judged
- * value lives; for a SillyTavern entry judgement the change's path is the entry but the value is its content),
- * else the change's path.
+ * Where an edited value goes: the path of alternatives[0]'s op when it has exactly one besides bookkeeping in
+ * extensions.ccedit (that is where the judged value lives; for a SillyTavern entry judgement the change's path is
+ * the entry but the value is its content), else the change's path.
  */
 export function editPath(change: Change): string {
-  const ops = change.alternatives?.[0]?.apply ?? [];
+  const ops = (change.alternatives?.[0]?.apply ?? []).filter((o) => !BOOKKEEPING.test(o.path));
   return ops.length === 1 ? ops[0]!.path : change.path;
 }
 
diff --git a/packages/core/src/down/appendix-f.ts b/packages/core/src/down/appendix-f.ts
index 9da63be..c8e5395 100644
--- a/packages/core/src/down/appendix-f.ts
+++ b/packages/core/src/down/appendix-f.ts
@@ -1,5 +1,7 @@
 import { deepEqual, isObject, type Json, type JsonObject } from "../json.ts";
+import { decoratorName, decoratorValue, splitV4 } from "../decorators.ts";
 import { parseDefaultVariables, stScript } from "../lift/appendix-f-card.ts";
+import { PLACEMENT, ROLES, ST_SETTINGS, wholeNumber, type StSetting } from "../lift/appendix-f-entries.ts";
 
 /** App. F.3 read backwards: the SillyTavern placements of V4's targets, and the flags of its modes. */
 const PLACEMENTS: Record<string, number> = { user_input: 1, ai_output: 2, lorebook: 5, reasoning: 6 };
@@ -46,3 +48,78 @@ export function risuVariableFits(name: string, value: Json): value is string {
   if (typeof value !== "string") return false;
   return deepEqual(parseDefaultVariables(`${name}=${value}`), Object.fromEntries([[name, value]]));
 }
+
+const WHOLE = /^\d+$/;
+
+/** The extension values one F.1 setting takes from its lines of a V4 run, or undefined when SillyTavern's fields
+ * can't say what those lines say. */
+function fromRun(setting: StSetting, lines: readonly string[]): JsonObject | undefined {
+  const named = (...names: string[]) => lines.filter((l) => names.includes(decoratorName(l) ?? ""));
+  const value = (line: string) => decoratorValue(line)?.trim() ?? "";
+  if (setting.keys.includes("position")) {
+    const place = lines.filter((l) => PLACEMENT.has(decoratorName(l) ?? ""));
+    const roles = named("role");
+    if (place.length !== 1 || roles.length > 1) return undefined;
+    const [line] = place as [string];
+    if (decoratorName(line) === "position") {
+      const v = value(line);
+      return v === "before_char" ? { position: 0 } : v === "after_char" ? { position: 1 } : undefined;
+    }
+    if (decoratorName(line) !== "depth" || !WHOLE.test(value(line))) return undefined;
+    const out: JsonObject = { position: 4, depth: Number(value(line)) };
+    if (roles.length) {
+      const role = ROLES.indexOf(value(roles[0]!));
+      if (role < 0) return undefined;
+      out.role = role;
+    }
+    return out;
+  }
+  if (lines.length !== 1) return undefined;
+  const line = lines[0]!;
+  switch (decoratorName(line)) {
+    case "probability": return WHOLE.test(value(line)) ? { useProbability: true, probability: Number(value(line)) } : undefined;
+    case "no_recursive_search": return { exclude_recursion: true };
+    case "unrecursive": return { prevent_recursion: true };
+    case "recursive": return { prevent_recursion: false };
+    case "match_full_word": return { match_whole_words: true };
+    case "match_partial_word": return { match_whole_words: false };
+    case "activate_only_after": return WHOLE.test(value(line)) ? { delay: Number(value(line)) } : undefined;
+    default: return undefined;
+  }
+}
+
+/** Whether an extension value already says `want` (SillyTavern writes numbers as numbers or numeric strings). */
+const says = (have: Json | undefined, want: Json): boolean => deepEqual(have, want) || (typeof want === "number" && wholeNumber(have) === want);
+
+/**
+ * Phase 8 §2, an entry the lift recorded `derived: ["decorators"]` on: its SillyTavern settings (App. F.1) written
+ * from its current leading run, changing `ext` in place. Only a setting the fields give lines for is touched: lines
+ * that agree leave it as it is; a setting whose decorators are gone, or that SillyTavern's fields can't say, has its
+ * keys removed; otherwise its keys are written from the run. Returns the keys written and the values removed.
+ */
+export function writeStSettings(ext: JsonObject, content: string): { written: string[]; dropped: JsonObject } {
+  const { run } = splitV4(content);
+  const written: string[] = [];
+  const dropped: JsonObject = {};
+  for (const setting of ST_SETTINGS) {
+    const want = setting.lines(ext);
+    if (!want.length) continue;
+    const have = run.filter((l) => setting.names.includes(decoratorName(l) ?? ""));
+    if (deepEqual([...have].sort(), [...want].sort())) continue;
+    const values = have.length ? fromRun(setting, have) : undefined;
+    if (values) {
+      for (const [k, v] of Object.entries(values)) {
+        if (says(ext[k], v)) continue;
+        ext[k] = v;
+        written.push(k);
+      }
+      continue;
+    }
+    for (const k of setting.keys) {
+      if (!Object.hasOwn(ext, k)) continue;
+      dropped[k] = ext[k]!;
+      delete ext[k];
+    }
+  }
+  return { written, dropped };
+}
diff --git a/packages/core/src/down/down.ts b/packages/core/src/down/down.ts
index bb7e1cd..b614629 100644
--- a/packages/core/src/down/down.ts
+++ b/packages/core/src/down/down.ts
@@ -5,7 +5,8 @@ import { Recorder, ownNamespace } from "../recorder.ts";
 import { V4_STANDARD } from "../lift/card.ts";
 import { parseDefaultVariables } from "../lift/appendix-f-card.ts";
 import { povTags } from "../lift/pov.ts";
-import { risuVariableFits, stForm } from "./appendix-f.ts";
+import { splitV4 } from "../decorators.ts";
+import { risuVariableFits, stForm, writeStSettings } from "./appendix-f.ts";
 
 export interface DownOptions {
   /** What happens to a value V3.1 has no place for: kept under extensions.ccedit.v4 (info), or dropped (loss). */
@@ -35,6 +36,17 @@ function hasLangMacro(value: Json, key = ""): boolean {
   return false;
 }
 
+/** The holder's derived record (phase 8 §2), taken out of its extensions: it is never written to V3.1. A `ccedit`
+ * left empty by that goes too. */
+function takeDerived(ext: JsonObject): string[] {
+  const own = ext.ccedit;
+  if (!isObject(own) || !Object.hasOwn(own, "derived")) return [];
+  const names = listed(own.derived).filter((n): n is string => typeof n === "string");
+  delete own.derived;
+  if (!Object.keys(own).length) delete ext.ccedit;
+  return names;
+}
+
 /** Writes a key as an own property, so a tag like `__proto__` is kept and not taken for the prototype. */
 function put(obj: JsonObject, key: string, value: Json): void {
   Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
@@ -79,6 +91,7 @@ class Down {
         this.noPlace(`${here}/extensions/localizations`, ext.localizations!, "An application's own extensions.localizations on a lorebook entry");
         delete ext.localizations;
       }
+      if (takeDerived(ext).includes("decorators")) this.stSettings(entry, ext, here);
       entry.extensions = ext;
       if (!isObject(entry.localizations)) return;
       const out: JsonObject = {};
@@ -100,6 +113,19 @@ class Down {
     });
   }
 
+  /** An entry whose decorators the lift built from its SillyTavern settings: those settings written from its
+   * current run (down/appendix-f.ts writeStSettings), with one info change when that changes them. */
+  stSettings(entry: JsonObject, ext: JsonObject, at: string): void {
+    const content = typeof entry.content === "string" ? entry.content : "";
+    const { written, dropped } = writeStSettings(ext, content);
+    const gone = Object.keys(dropped);
+    if (!written.length && !gone.length) return;
+    const parts = [...(written.length ? [`written from them: ${written.join(", ")}`] : []), ...(gone.length ? [`not written: ${gone.join(", ")}`] : [])];
+    const removed = !splitV4(content).run.length;
+    this.rec.add({ step: "down.decorators", kind: "info", path: at, before: removed ? dropped : undefined, after: undefined, specRef: "App. F.1",
+      message: removed ? "decorators removed in V4; SillyTavern settings not written" : `decorators changed in V4; SillyTavern settings ${parts.join("; ")}` });
+  }
+
   /** Card locales for extensions.localizations.locales, their fingerprints left out. */
   locales(locales: JsonObject): JsonObject {
     const out: JsonObject = {};
@@ -133,6 +159,7 @@ function card(doc: JsonObject, down: Down): JsonObject {
   const ext: JsonObject = (data.extensions = dictOf(data.extensions));
   const lang = hasLangMacro(data);
   down.priorKept(ext);
+  const derived = takeDerived(ext);
 
   // card_v4.py:366-369: on a V4 card these are an application's own data, not the fields of that name.
   for (const k of STANDARD_EXT) {
@@ -240,6 +267,13 @@ function card(doc: JsonObject, down: Down): JsonObject {
       down.noPlace("/data/variables", vars, `variables (${why})`);
     }
     delete data.variables;
+  } else if (derived.includes("variables") && typeof dictOf(ext.risuai).defaultVariables === "string") {
+    // The lift built the variables from defaultVariables and they were deleted since: it must not bring them back.
+    const { defaultVariables: had, ...rest } = dictOf(ext.risuai);
+    if (Object.keys(rest).length) ext.risuai = rest;
+    else delete ext.risuai;
+    down.rec.add({ step: "down.variables", kind: "info", path: "/data/variables", before: had!, after: undefined, specRef: "App. F.2",
+      message: "variables removed in V4; RisuAI's defaultVariables not written" });
   }
 
   for (const k of CARD_V4_ONLY) {
diff --git a/packages/core/src/lift/appendix-f-card.ts b/packages/core/src/lift/appendix-f-card.ts
index 52de5cc..fb89eb8 100644
--- a/packages/core/src/lift/appendix-f-card.ts
+++ b/packages/core/src/lift/appendix-f-card.ts
@@ -1,6 +1,6 @@
 import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
 import { pointer, setOrRemove, type PatchOp } from "../patch.ts";
-import { keepOriginal, type Recorder } from "../recorder.ts";
+import { keepOriginal, markDerived, type Recorder } from "../recorder.ts";
 
 /** F.2: RisuAI's licence names as V4 licence objects; undefined for an empty value, null for an unknown one. */
 export function risuLicense(value: Json | undefined): JsonObject | null | undefined {
@@ -151,6 +151,7 @@ export function applyAppendixFCard(data: JsonObject, rec: Recorder): void {
     const variables = parseDefaultVariables(risu.defaultVariables);
     if (Object.keys(variables).length) {
       data.variables = variables;
+      markDerived(data, "variables");
       rec.add({ step: "appendix-f.risu-variables", kind: "mechanical", path: "/data/variables", before: undefined, after: variables,
         specRef: "App. F.2, §12", message: "RisuAI's defaultVariables became the card's variables (they also stay in extensions.risuai)." });
     }
diff --git a/packages/core/src/lift/appendix-f-entries.ts b/packages/core/src/lift/appendix-f-entries.ts
index f8c7112..8cbfc87 100644
--- a/packages/core/src/lift/appendix-f-entries.ts
+++ b/packages/core/src/lift/appendix-f-entries.ts
@@ -1,12 +1,12 @@
 import { clone, dictOf, isObject, own, type Json, type JsonObject } from "../json.ts";
 import { pointer, setOrRemove, type PatchOp } from "../patch.ts";
-import { keepOriginal, type Recorder } from "../recorder.ts";
+import { keepOriginal, markDerived, type Recorder } from "../recorder.ts";
 import { decoratorName, escapeItem, gatherV3, joinContent, joinList, splitV4 } from "../decorators.ts";
 import { readSecondary } from "./entry.ts";
 
 /** Decorators that place an entry (`end` is RisuAI's, which §13.4 step 7 turns into `depth`). */
-const PLACEMENT = new Set(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "end"]);
-const ROLES = ["system", "user", "assistant"];
+export const PLACEMENT: ReadonlySet<string> = new Set(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "end"]);
+export const ROLES: readonly string[] = ["system", "user", "assistant"];
 
 /** A whole number from a number or a numeric string (SillyTavern writes both). */
 export function wholeNumber(v: Json | undefined): number | undefined {
@@ -15,6 +15,36 @@ export function wholeNumber(v: Json | undefined): number | undefined {
   return undefined;
 }
 
+/** One F.1 setting an entry's own SillyTavern extension fields give as decorators (second keys aside: they come
+ * from the entry's V3 fields): the decorator names it covers, the extension keys it reads, and the lines those keys
+ * give (none when they give none). Phase 8 §2: the lift records `derived: ["decorators"]` on an entry when any of
+ * them gives a line, and v4AsV3 (down/appendix-f.ts) writes the keys back from the entry's run. */
+export interface StSetting {
+  names: readonly string[];
+  keys: readonly string[];
+  lines(ext: JsonObject): string[];
+}
+export const ST_SETTINGS: readonly StSetting[] = [
+  { names: [...PLACEMENT, "role"], keys: ["position", "depth", "role"], lines: (ext) => {
+    const at = wholeNumber(ext.position);
+    if (at === 0 || at === 1) return [`@@position ${at === 0 ? "before_char" : "after_char"}`];
+    if (at === 4) return [`@@depth ${Math.max(0, wholeNumber(ext.depth) ?? 4)}`, `@@role ${ROLES[wholeNumber(ext.role) ?? 0] ?? "system"}`];
+    return [];
+  } },
+  { names: ["probability"], keys: ["useProbability", "probability"], lines: (ext) => {
+    const p = wholeNumber(ext.probability);
+    return ext.useProbability === true && p !== undefined && p < 100 ? [`@@probability ${Math.max(0, p)}`] : [];
+  } },
+  { names: ["no_recursive_search"], keys: ["exclude_recursion"], lines: (ext) => (ext.exclude_recursion === true ? ["@@no_recursive_search"] : []) },
+  { names: ["unrecursive", "recursive"], keys: ["prevent_recursion"], lines: (ext) => (ext.prevent_recursion === true ? ["@@unrecursive"] : []) },
+  { names: ["match_full_word", "match_partial_word"], keys: ["match_whole_words"], lines: (ext) =>
+    (typeof ext.match_whole_words === "boolean" ? [`@@${ext.match_whole_words ? "match_full_word" : "match_partial_word"}`] : []) },
+  { names: ["activate_only_after"], keys: ["delay"], lines: (ext) => {
+    const d = wholeNumber(ext.delay);
+    return d !== undefined && d > 0 ? [`@@activate_only_after ${d}`] : [];
+  } },
+];
+
 /** Appendix F.1: SillyTavern's own settings of each entry, as decorators. `rows` are the source entries (objects
  * only, in the order convertBook kept them); `entries` the converted ones, changed in place (they are the
  * conversion's own copies). Each changed entry gets one judgement; rejecting it restores the plain §13 entry. */
@@ -126,6 +156,12 @@ export function applySillyTavernEntries(rows: readonly JsonObject[], entries: Js
     if (delay !== undefined && delay > 0) add(`@@activate_only_after ${delay}`, `delay became @@activate_only_after ${delay}`, "activate_only_after");
 
     const content = joinContent(next, body);
+    // §2 (phase 8): the run is built from these settings (now, or already when the content came from a V3.1
+    // export), so v4AsV3 writes them from it. The record is made before any return below; a rejected judgement
+    // takes it away again.
+    const cceditBefore = isObject(entry.extensions) && Object.hasOwn(entry.extensions, "ccedit") ? clone(entry.extensions.ccedit!) : undefined;
+    const derives = ST_SETTINGS.some((s) => s.lines(ext).length > 0);
+    if (derives) markDerived(entry, "decorators");
     if (content === plain && !moved) {
       // Nothing changed (SillyTavern's settings agree with §13): say only what has no V4 place.
       if (info.length) {
@@ -138,6 +174,7 @@ export function applySillyTavernEntries(rows: readonly JsonObject[], entries: Js
     // The judgement owns only the paths it changed.
     const apply: PatchOp[] = [{ op: "add", path: `${path}/content`, value: plain }];
     if (moved) apply.push(setOrRemove(`${path}/localizations`, before.localizations), setOrRemove(`${path}/extensions`, before.extensions));
+    else if (derives) apply.push(setOrRemove(`${path}/extensions/ccedit`, cceditBefore));
     rec.add({
       step: "appendix-f.sillytavern-entry", kind: "judgement", path, before: plain, after: entry.content, specRef: "App. F.1",
       message: `SillyTavern's settings of this entry were read: ${[...notes, ...info].join("; ")}.`,
diff --git a/packages/core/src/recorder.ts b/packages/core/src/recorder.ts
index 0f7a1db..812ab32 100644
--- a/packages/core/src/recorder.ts
+++ b/packages/core/src/recorder.ts
@@ -1,4 +1,4 @@
-import { isObject, type Json, type JsonObject } from "./json.ts";
+import { isObject, listed, type Json, type JsonObject } from "./json.ts";
 import type { Change } from "./model.ts";
 
 /** Collects the changes a lift makes. Ids are stable within a report: `step:path`, then `#2`, `#3`. */
@@ -33,3 +33,11 @@ export function ownNamespace(holder: JsonObject): JsonObject {
   if (!isObject(ext.ccedit)) ext.ccedit = {};
   return ext.ccedit as JsonObject;
 }
+
+/** Name a V4 field the lift built from a source extension in the holder's `extensions.ccedit.derived` (phase 8 §2):
+ * v4AsV3 then writes that extension from the field, or drops it when the field is gone. Sorted, de-duplicated. */
+export function markDerived(holder: JsonObject, name: string): void {
+  const own = ownNamespace(holder);
+  const had = listed(own.derived).filter((n): n is string => typeof n === "string");
+  own.derived = [...new Set([...had, name])].sort();
+}
```

- [ ] **Step 4: green.** The Step 2 command → 4 files, 75 tests passed. Run it 3 times (the properties are random). `pnpm typecheck` → exit 0. `pnpm test` → 137 files, 2019 passed, 8 skipped.

- [ ] **Step 5: commit.**

```bash
git add packages/core/src/recorder.ts packages/core/src/lift/appendix-f-card.ts packages/core/src/lift/appendix-f-entries.ts packages/core/src/down/appendix-f.ts packages/core/src/down/down.ts packages/core/src/decisions.ts packages/core/test/derived.test.ts packages/core/test/roundtrip-v31.test.ts packages/core/test/appendix-f-card.test.ts packages/core/test/appendix-f-entries.test.ts
git commit -m "Core: derived record and V3.1 down-conversion (phase 8 §2)"
```

### Task 1: Core and workspace: `maxSeverity`, `only: "errors"`, summary (§3)

**Goal:** Every lint rule declares the highest severity it reports, `validate(doc, kind, { only: "errors" })` runs the schema and only the rules that can report an error, and the workspace summary (autosave) uses it.

**Files:**
- Modify: `packages/core/src/validate/rule.ts` (`ValidateOptions.only`, `LintRule.maxSeverity`), `packages/core/src/validate/index.ts` (`validate` filters the rules), every file in `packages/core/src/validate/rules/` (one `maxSeverity` line each), `packages/workspace/src/summary.ts`
- Create / Test: `packages/core/test/max-severity.test.ts`
- Test (modify): `packages/core/test/helpers/lint.ts` (`checkedValidate`; `found` goes through it, so every lint fixture is checked), `packages/workspace/test/summary.test.ts`

**Acceptance Criteria:**
- [ ] `LintRule.maxSeverity: Severity` on all 17 rules; exactly `decorator-bad-value`, `entry-id-missing-or-duplicate`, `main-icon-count`, `regex-key-invalid`, `script-pattern-invalid` are `"error"`; `decorator-unknown-no-fallback`, `duplicate-standard-extension`, `inline-missing-alt` are `"info"`; the rest `"warning"`.
- [ ] No rule reports above its `maxSeverity` on any lint fixture (every `found()` call in the lint tests) or on the fixture corpus (golden inputs, World Info, every `fixtures/apps` item).
- [ ] `validate(doc, kind, { only: "errors" })` deep-equals the error diagnostics of a full run on every lint fixture and every corpus item; it returns no warning or info.
- [ ] `summarize()` calls `validate(card, kind, { only: "errors" })` (spy); its error count equals a full run's on the 19 golden cards (each given a duplicate id and a bad decorator value); a card with a 20,000-entry lorebook is summarized in under 1500 ms (about 130 ms in the writer's run; the full validate on that card took about 870 ms on master). The Problems panel's Worker and CLI `validate` are unchanged (they pass no `only`).

**Verify:** `npx vitest run packages/core/test/max-severity.test.ts packages/workspace/test/summary.test.ts packages/core/test/lint-content.test.ts packages/core/test/lint-decorators.test.ts packages/core/test/lint-text.test.ts` → 5 files, 125 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → 138 files, 2057 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: failing tests.** Create `packages/core/test/max-severity.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftFileItems, RULES, validate, type Diagnostic, type Severity } from "../src/index.ts";

// Phase 8 §3: each rule declares the highest severity it reports; validate(..., { only: "errors" }) runs the schema
// and the rules that can report an error, and finds exactly the errors a full run finds.

const RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };
const errorsOf = (ds: Diagnostic[]) => ds.filter((d) => d.severity === "error");

test("every rule declares maxSeverity; these can report an error", () => {
  for (const r of RULES) expect(Object.hasOwn(RANK, r.maxSeverity), r.id).toBe(true);
  expect(RULES.filter((r) => r.maxSeverity === "error").map((r) => r.id).sort()).toEqual([
    "decorator-bad-value", "entry-id-missing-or-duplicate", "main-icon-count", "regex-key-invalid", "script-pattern-invalid",
  ]);
});

test("only: errors gives the schema's and the error rules' diagnostics, no others", () => {
  const doc = { spec: "chara_card_v4", spec_version: "4.0", data: { name: 5, description: "<BOT> waves", character_book: { extensions: {}, entries: [
    { id: "a", keys: [], use_regex: false, enabled: true, content: "@@depth x\n\nhi", insertion_order: 0, extensions: {} },
    { id: "a", keys: [], use_regex: false, enabled: true, content: "x\n@@depth 1", insertion_order: 1, extensions: {} },
  ] } } };
  const all = validate(doc, "card");
  const only = validate(doc, "card", { only: "errors" });
  expect(all.some((d) => d.severity !== "error")).toBe(true);
  expect(only.every((d) => d.severity === "error")).toBe(true);
  expect(only).toEqual(errorsOf(all));
  expect(new Set(only.map((d) => d.rule))).toEqual(new Set(["schema", "decorator-bad-value", "entry-id-missing-or-duplicate"]));
});

describe("the fixture corpus: no rule exceeds its maxSeverity; only: errors finds the same errors", () => {
  const fixtures = new URL("../../../fixtures/", import.meta.url);
  const files = [
    ...readdirSync(new URL("golden/inputs/", fixtures)).sort().map((f) => `golden/inputs/${f}`),
    "world-info/saltmarsh.json",
    ...["agnai", "risu", "voxta"].flatMap((d) => readdirSync(new URL(`apps/${d}/`, fixtures)).sort().map((f) => `apps/${d}/${f}`)),
  ];
  test.each(files)("%s", (rel) => {
    for (const lifted of liftFileItems(new Uint8Array(readFileSync(new URL(rel, fixtures))), rel.split("/").at(-1)!)) {
      const kind = lifted.doc.spec === "lorebook_v4" ? "lorebook" : "card";
      const all = validate(lifted.doc, kind);
      for (const d of all) {
        const rule = RULES.find((r) => r.id === d.rule);
        if (rule) expect(RANK[d.severity], `${d.rule} ${d.path}`).toBeLessThanOrEqual(RANK[rule.maxSeverity]);
      }
      expect(validate(lifted.doc, kind, { only: "errors" })).toEqual(errorsOf(all));
    }
  });
});
```

Modify the lint helper and the summary test:

```diff
diff --git a/packages/core/test/helpers/lint.ts b/packages/core/test/helpers/lint.ts
index 50769e8..5c0de6e 100644
--- a/packages/core/test/helpers/lint.ts
+++ b/packages/core/test/helpers/lint.ts
@@ -1,8 +1,9 @@
 import { liftJson } from "../../src/lift/lift.ts";
 import { applyPatch } from "../../src/patch.ts";
-import { quickFix, validate, type ValidateOptions } from "../../src/validate/index.ts";
+import { expect } from "vitest";
+import { quickFix, RULES, validate, type ValidateOptions } from "../../src/validate/index.ts";
 import type { JsonObject } from "../../src/json.ts";
-import type { Diagnostic } from "../../src/model.ts";
+import type { Diagnostic, Severity } from "../../src/model.ts";
 
 /** A lorebook entry with every required field; `fields` override them. */
 export const entry = (fields: JsonObject = {}): JsonObject => ({
@@ -22,9 +23,23 @@ export const withEntries = (...entries: JsonObject[]): JsonObject => card({ char
 /** A standalone V4 lorebook holding `entries`. */
 export const book = (...entries: JsonObject[]): JsonObject => ({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries } });
 
+const RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };
+
+/** Phase 8 §3, checked on every lint fixture: no rule reports above its maxSeverity, and `only: "errors"` (the
+ * autosave summary's run) finds exactly the errors a full run finds. Returns the full run. */
+export function checkedValidate(doc: JsonObject, kind: "card" | "lorebook", options: ValidateOptions = {}): Diagnostic[] {
+  const all = validate(doc, kind, options);
+  for (const d of all) {
+    const rule = RULES.find((r) => r.id === d.rule);
+    if (rule) expect(RANK[d.severity], `${d.rule} reported ${d.severity} above its maxSeverity`).toBeLessThanOrEqual(RANK[rule.maxSeverity]);
+  }
+  expect(validate(doc, kind, { ...options, only: "errors" })).toEqual(all.filter((d) => d.severity === "error"));
+  return all;
+}
+
 /** The diagnostics of one rule. */
 export const found = (doc: JsonObject, rule: string, kind: "card" | "lorebook" = "card", options: ValidateOptions = {}): Diagnostic[] =>
-  validate(doc, kind, options).filter((d) => d.rule === rule);
+  checkedValidate(doc, kind, options).filter((d) => d.rule === rule);
 
 /** Applies the quick fix of each diagnostic of `rule`, one at a time, until none is left (at most 10 rounds). */
 export function fixAll(doc: JsonObject, rule: string, kind: "card" | "lorebook" = "card"): JsonObject {
diff --git a/packages/workspace/test/summary.test.ts b/packages/workspace/test/summary.test.ts
index c5d4342..b11e1a5 100644
--- a/packages/workspace/test/summary.test.ts
+++ b/packages/workspace/test/summary.test.ts
@@ -1,8 +1,15 @@
-import { expect, test } from "vitest";
-import { liftJson } from "@ccedit/core";
+import { expect, test, vi } from "vitest";
+import { readFileSync, readdirSync } from "node:fs";
+import { liftJson, validate, type JsonObject } from "@ccedit/core";
 import { summarize } from "../src/summary.ts";
 import { v3Card } from "./fixtures.ts";
 
+// The real validate, watched: phase 8 §3 takes the warning-only rules off the autosave path.
+vi.mock("@ccedit/core", async (importOriginal) => {
+  const real = await importOriginal<typeof import("@ccedit/core")>();
+  return { ...real, validate: vi.fn(real.validate) };
+});
+
 const base = { form: "v3" as const, hasImage: true, updatedAt: "2026-11-22T10:00:00.000Z" };
 
 test("a valid card: name, creator, no errors, pending from the sidecar", () => {
@@ -27,3 +34,39 @@ test("a lorebook has its book name and no creator", () => {
   expect(s.creator).toBe("");
   expect(s.kind).toBe("lorebook");
 });
+
+test("the summary runs validate with only: errors (phase 8 §3)", () => {
+  const card = liftJson(v3Card()).doc;
+  vi.mocked(validate).mockClear();
+  summarize({ id: "a", kind: "card", card }, base);
+  expect(vi.mocked(validate).mock.calls).toEqual([[card, "card", { only: "errors" }]]);
+});
+
+test("the error count is unchanged on the golden corpus", () => {
+  const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
+  const files = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
+  expect(files).toHaveLength(19);
+  for (const f of files) {
+    const card = liftJson(JSON.parse(readFileSync(new URL(f, root), "utf8"))).doc;
+    // a few errors too, so the count is not trivially zero: a duplicated first entry id and a bad decorator value
+    const book = (card.data as JsonObject).character_book as JsonObject | undefined;
+    const entries = (book?.entries ?? []) as JsonObject[];
+    if (entries.length >= 2) entries[1]!.id = entries[0]!.id!;
+    if (entries.length) entries[0]!.content = `@@depth x\n\n${String(entries[0]!.content)}`;
+    const full = validate(card, "card").filter((d) => d.severity === "error").length;
+    expect(summarize({ id: f, kind: "card", card }, base).errors, f).toBe(full);
+  }
+});
+
+test("a card with a 20,000-entry lorebook is summarized in under 1500 ms", () => {
+  const card = liftJson(v3Card()).doc;
+  const text = (i: number) => `Entry ${i}: the harbour master keeps a ledger of every ship that docks at Saltmarsh, and {{char}} knows the old routes through the marsh. `.repeat(4);
+  (card.data as JsonObject).character_book = { extensions: {}, entries: Array.from({ length: 20_000 }, (_, i) => ({
+    id: `e${i}`, keys: [`key${i}`, "harbour"], use_regex: false, enabled: true, insertion_order: i, extensions: {},
+    content: `@@depth 4\n@@role system\n\n${text(i)}`,
+  })) };
+  const start = performance.now();
+  const s = summarize({ id: "big", kind: "card", card }, base);
+  expect(performance.now() - start).toBeLessThan(1500);
+  expect(s.errors).toBe(0);
+});
```

- [ ] **Step 2: run them and see them fail.** `npx vitest run packages/core/test/max-severity.test.ts packages/workspace/test/summary.test.ts packages/core/test/lint-content.test.ts packages/core/test/lint-decorators.test.ts packages/core/test/lint-text.test.ts` → 5 files failed, 59 tests failed: every `found()` test (`expected 1 to be less than or equal to NaN`, or the `only: "errors"` run still holding warnings), the corpus tests, and `the summary runs validate with only: errors` (`validate` was called with two arguments). The 1500 ms test already passes on master (about 250–870 ms there); it is a bound, not the red test.

- [ ] **Step 3: implement.** Apply:

```diff
diff --git a/packages/core/src/validate/index.ts b/packages/core/src/validate/index.ts
index dc734b1..eaf0805 100644
--- a/packages/core/src/validate/index.ts
+++ b/packages/core/src/validate/index.ts
@@ -5,9 +5,11 @@ import type { ValidateOptions } from "./rule.ts";
 import { schemaDiagnostics } from "./schema.ts";
 
 /** Schema errors, then lint diagnostics, for a V4 card or lorebook document. `options.pending` lists the upgrade
- * changes still awaiting a decision (for `unresolved-judgement`). */
+ * changes still awaiting a decision (for `unresolved-judgement`); `options.only: "errors"` runs only the rules that
+ * can report an error, so it finds exactly the errors a full run finds (phase 8 §3). */
 export function validate(doc: unknown, kind: "card" | "lorebook", options: ValidateOptions = {}): Diagnostic[] {
-  const lint = isObject(doc) ? RULES.flatMap((r) => r.check(doc, kind, options)) : [];
+  const rules = options.only === "errors" ? RULES.filter((r) => r.maxSeverity === "error") : RULES;
+  const lint = isObject(doc) ? rules.flatMap((r) => r.check(doc, kind, options)) : [];
   return [...schemaDiagnostics(doc, kind), ...lint];
 }
 export { quickFix, RULES, type LintRule, type ValidateOptions } from "./lint.ts";
diff --git a/packages/core/src/validate/rule.ts b/packages/core/src/validate/rule.ts
index 8b55f4a..2ad7ff6 100644
--- a/packages/core/src/validate/rule.ts
+++ b/packages/core/src/validate/rule.ts
@@ -1,11 +1,13 @@
 import type { JsonObject } from "../json.ts";
-import type { Diagnostic } from "../model.ts";
+import type { Diagnostic, Severity } from "../model.ts";
 import type { PatchOp } from "../patch.ts";
 
 /** What validate() knows beyond the document. `pending`: ids of the upgrade changes still awaiting a decision (the
  * sidecar's `pending`), for `unresolved-judgement`. */
 export interface ValidateOptions {
   pending?: readonly string[];
+  /** "errors": the schema plus only the rules whose maxSeverity is "error" (the autosave summary). */
+  only?: "errors";
 }
 
 /** A lint rule: one check over a V4 document, and optionally a quick fix for what it found. Add a rule by adding a
@@ -13,6 +15,8 @@ export interface ValidateOptions {
  * `d` (one this rule reported for `doc`), or undefined when it has none for it. */
 export interface LintRule {
   id: string;
+  /** The highest severity check() can report; a test checks every rule against its fixtures. */
+  maxSeverity: Severity;
   check(doc: JsonObject, kind: "card" | "lorebook", options: ValidateOptions): Diagnostic[];
   fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
 }
diff --git a/packages/workspace/src/summary.ts b/packages/workspace/src/summary.ts
index 6735a5e..9877143 100644
--- a/packages/workspace/src/summary.ts
+++ b/packages/workspace/src/summary.ts
@@ -4,7 +4,9 @@ import type { CardRecord, CardSummary } from "./types.ts";
 const text = (v: unknown): string => (typeof v === "string" ? v : "");
 
 /** The card-list row of a record: name and creator from the card, pending judgements, validate() error count, and
- * the record's origin and (an item of a multi-item file) its item when it has them. */
+ * the record's origin and (an item of a multi-item file) its item when it has them. The count runs only the rules
+ * that can report an error (phase 8 §3): autosave calls this on every write, and the warnings are the Problems
+ * panel's (the validation Worker runs every rule). */
 export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSummary, "form" | "hasImage" | "updatedAt" | "imageRev" | "item">): CardSummary {
   const data: JsonObject = isObject(record.card.data) ? record.card.data : {};
   return {
@@ -15,7 +17,7 @@ export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSu
     creator: record.kind === "card" ? text(data.creator) : "",
     form: base.form,
     pending: record.upgrade?.pending.length ?? 0,
-    errors: validate(record.card, record.kind).filter((d) => d.severity === "error").length,
+    errors: validate(record.card, record.kind, { only: "errors" }).filter((d) => d.severity === "error").length,
     updatedAt: base.updatedAt,
     hasImage: base.hasImage,
     ...(base.imageRev !== undefined ? { imageRev: base.imageRev } : {}),
```

and one line in each rule, right after `id: ID,` in its `LintRule` object:

```diff
diff --git a/packages/core/src/validate/rules/asset-rating-exceeds-card.ts b/packages/core/src/validate/rules/asset-rating-exceeds-card.ts
index a590fde..6e04c12 100644
--- a/packages/core/src/validate/rules/asset-rating-exceeds-card.ts
+++ b/packages/core/src/validate/rules/asset-rating-exceeds-card.ts
@@ -16,6 +16,7 @@ function above(data: JsonObject): [number, string][] {
 /** V4 §7.8: a writer SHOULD rate the card at least as high as each asset; readers read it that high anyway. */
 export const assetRatingExceedsCard: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     const data = cardData(doc, kind);
     if (!data) return [];
diff --git a/packages/core/src/validate/rules/decorator-after-body.ts b/packages/core/src/validate/rules/decorator-after-body.ts
index 08f71c5..9d14918 100644
--- a/packages/core/src/validate/rules/decorator-after-body.ts
+++ b/packages/core/src/validate/rules/decorator-after-body.ts
@@ -30,6 +30,7 @@ function lateLines(content: string): { groups: string[][]; kept: string[] } {
  * the text has begun is text. */
 export const decoratorAfterBody: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     const out: Diagnostic[] = [];
     for (const { entry, path } of entriesOf(doc, kind)) {
diff --git a/packages/core/src/validate/rules/decorator-bad-value.ts b/packages/core/src/validate/rules/decorator-bad-value.ts
index dea9a23..a52e20a 100644
--- a/packages/core/src/validate/rules/decorator-bad-value.ts
+++ b/packages/core/src/validate/rules/decorator-bad-value.ts
@@ -10,6 +10,7 @@ const allLines = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l)
 /** V4 §9.3: a known decorator (or fallback) whose value has the wrong shape can't be applied. */
 export const decoratorBadValue: LintRule = {
   id: ID,
+  maxSeverity: "error",
   check(doc, kind) {
     const out: Diagnostic[] = [];
     for (const { entry, path } of entriesOf(doc, kind)) {
diff --git a/packages/core/src/validate/rules/decorator-in-translation.ts b/packages/core/src/validate/rules/decorator-in-translation.ts
index a87d1a8..00c8a2a 100644
--- a/packages/core/src/validate/rules/decorator-in-translation.ts
+++ b/packages/core/src/validate/rules/decorator-in-translation.ts
@@ -19,6 +19,7 @@ function found(entryPath: string, locales: unknown): [string, string, string][]
 /** V4 §8.6: decorators are written in the entry's own content only; a translated content MUST NOT begin with them. */
 export const decoratorInTranslation: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     const out: Diagnostic[] = [];
     for (const { entry, path } of entriesOf(doc, kind)) {
diff --git a/packages/core/src/validate/rules/decorator-unescaped-comma.ts b/packages/core/src/validate/rules/decorator-unescaped-comma.ts
index b411f5c..017ad99 100644
--- a/packages/core/src/validate/rules/decorator-unescaped-comma.ts
+++ b/packages/core/src/validate/rules/decorator-unescaped-comma.ts
@@ -80,6 +80,7 @@ const context = (entry: JsonObject) => ({
  * plainly meant inside one key. */
 export const decoratorUnescapedComma: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     const out: Diagnostic[] = [];
     for (const { entry, path } of entriesOf(doc, kind)) {
diff --git a/packages/core/src/validate/rules/decorator-unknown-no-fallback.ts b/packages/core/src/validate/rules/decorator-unknown-no-fallback.ts
index 1631f66..8961903 100644
--- a/packages/core/src/validate/rules/decorator-unknown-no-fallback.ts
+++ b/packages/core/src/validate/rules/decorator-unknown-no-fallback.ts
@@ -9,6 +9,7 @@ const ID = "decorator-unknown-no-fallback";
  * fallback after it says what to do instead. */
 export const decoratorUnknownNoFallback: LintRule = {
   id: ID,
+  maxSeverity: "info",
   check(doc, kind) {
     const out: Diagnostic[] = [];
     for (const { entry, path } of entriesOf(doc, kind)) {
diff --git a/packages/core/src/validate/rules/duplicate-standard-extension.ts b/packages/core/src/validate/rules/duplicate-standard-extension.ts
index 22c8083..e84f314 100644
--- a/packages/core/src/validate/rules/duplicate-standard-extension.ts
+++ b/packages/core/src/validate/rules/duplicate-standard-extension.ts
@@ -21,6 +21,7 @@ function repeats(data: { [k: string]: Json }): string[] {
 /** V4 §3.5: a writer SHOULD NOT repeat in `extensions` a value that has a field; only the field counts. */
 export const duplicateStandardExtension: LintRule = {
   id: ID,
+  maxSeverity: "info",
   check(doc, kind) {
     const data = cardData(doc, kind);
     if (!data) return [];
diff --git a/packages/core/src/validate/rules/entry-id-missing-or-duplicate.ts b/packages/core/src/validate/rules/entry-id-missing-or-duplicate.ts
index 642d676..b0e275e 100644
--- a/packages/core/src/validate/rules/entry-id-missing-or-duplicate.ts
+++ b/packages/core/src/validate/rules/entry-id-missing-or-duplicate.ts
@@ -11,6 +11,7 @@ const ID = "entry-id-missing-or-duplicate";
 /** §8.2: every entry has an id, and no two entries of a book share one (compared as text). */
 export const entryIdMissingOrDuplicate: LintRule = {
   id: ID,
+  maxSeverity: "error",
   check(doc, kind) {
     const base = pointer(...entriesAt(kind));
     const entries = listed(bookOf(doc, kind).entries);
diff --git a/packages/core/src/validate/rules/inline-missing-alt.ts b/packages/core/src/validate/rules/inline-missing-alt.ts
index e9d93df..cc6e302 100644
--- a/packages/core/src/validate/rules/inline-missing-alt.ts
+++ b/packages/core/src/validate/rules/inline-missing-alt.ts
@@ -8,6 +8,7 @@ const ID = "inline-missing-alt";
 /** V4 §7.8, §10.3: in the prompt `{{asset::name}}` is the asset's `alt` text, and nothing when it has none. */
 export const inlineMissingAlt: LintRule = {
   id: ID,
+  maxSeverity: "info",
   check(doc, kind) {
     const data = cardData(doc, kind);
     if (!data) return [];
diff --git a/packages/core/src/validate/rules/legacy-placeholder.ts b/packages/core/src/validate/rules/legacy-placeholder.ts
index 82601b9..83e6aeb 100644
--- a/packages/core/src/validate/rules/legacy-placeholder.ts
+++ b/packages/core/src/validate/rules/legacy-placeholder.ts
@@ -40,6 +40,7 @@ function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, string][] {
 /** V4 §13.2 step 7: `<BOT>`, `<CHAR>` and `<USER>` are V1/V3 placeholders; V4 writes `{{char}}` and `{{user}}`. */
 export const legacyPlaceholder: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     return texts(doc, kind).map(([path]): Diagnostic => ({ rule: ID, severity: "warning", path, specRef: "§13.2",
       message: "This text uses <BOT>, <CHAR> or <USER>; V4 writes {{char}} and {{user}}." }));
diff --git a/packages/core/src/validate/rules/main-icon-count.ts b/packages/core/src/validate/rules/main-icon-count.ts
index 0fd023d..fae9b45 100644
--- a/packages/core/src/validate/rules/main-icon-count.ts
+++ b/packages/core/src/validate/rules/main-icon-count.ts
@@ -10,6 +10,7 @@ const isVariant = (a: JsonObject) => a.lang !== undefined && a.variant_of !== un
 /** V4 §7.4: with more than one icon exactly one is named `main`; no more than one background is named `main`. */
 export const mainIconCount: LintRule = {
   id: ID,
+  maxSeverity: "error",
   check(doc, kind) {
     const data = cardData(doc, kind);
     if (!data) return [];
diff --git a/packages/core/src/validate/rules/regex-key-invalid.ts b/packages/core/src/validate/rules/regex-key-invalid.ts
index e0de194..fd5df01 100644
--- a/packages/core/src/validate/rules/regex-key-invalid.ts
+++ b/packages/core/src/validate/rules/regex-key-invalid.ts
@@ -11,6 +11,7 @@ const ID = "regex-key-invalid";
  * never matches. Compiled here, never run. */
 export const regexKeyInvalid: LintRule = {
   id: ID,
+  maxSeverity: "error",
   check(doc, kind) {
     const out: Diagnostic[] = [];
     for (const { entry, path } of entriesOf(doc, kind)) {
diff --git a/packages/core/src/validate/rules/remote-image-link.ts b/packages/core/src/validate/rules/remote-image-link.ts
index df44e38..c5005f0 100644
--- a/packages/core/src/validate/rules/remote-image-link.ts
+++ b/packages/core/src/validate/rules/remote-image-link.ts
@@ -62,6 +62,7 @@ function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, unknown][]
  * the card. The editor never downloads it, so there is no quick fix. */
 export const remoteImageLink: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     return texts(doc, kind).flatMap(([path, text]): Diagnostic[] => {
       if (typeof text !== "string" || text.length > MAX_CHARS) return [];
diff --git a/packages/core/src/validate/rules/repeated-text.ts b/packages/core/src/validate/rules/repeated-text.ts
index 071ebac..9cf641d 100644
--- a/packages/core/src/validate/rules/repeated-text.ts
+++ b/packages/core/src/validate/rules/repeated-text.ts
@@ -73,6 +73,7 @@ const quote = (s: string): string => {
  * Which copy should go is the author's call, so there is no quick fix. */
 export const repeatedText: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     const all = places(doc, kind);
     const out: Diagnostic[] = [];
diff --git a/packages/core/src/validate/rules/script-pattern-invalid.ts b/packages/core/src/validate/rules/script-pattern-invalid.ts
index b6bba8c..a41edef 100644
--- a/packages/core/src/validate/rules/script-pattern-invalid.ts
+++ b/packages/core/src/validate/rules/script-pattern-invalid.ts
@@ -9,6 +9,7 @@ const ID = "script-pattern-invalid";
 /** V4 §11.1, §11.3: a script's `find` is an ECMAScript `/pattern/flags`. Compiled here, never run. */
 export const scriptPatternInvalid: LintRule = {
   id: ID,
+  maxSeverity: "error",
   check(doc, kind) {
     const data = cardData(doc, kind);
     if (!data) return [];
diff --git a/packages/core/src/validate/rules/stale-translation.ts b/packages/core/src/validate/rules/stale-translation.ts
index 16c7a12..4808ab6 100644
--- a/packages/core/src/validate/rules/stale-translation.ts
+++ b/packages/core/src/validate/rules/stale-translation.ts
@@ -35,6 +35,7 @@ function cardLocales(data: JsonObject): Diagnostic[] {
  * "Mark as up to date" (re-hashing) is an editor action, not a quick fix. */
 export const staleTranslation: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, kind) {
     const data = cardData(doc, kind);
     const out = data ? cardLocales(data) : [];
diff --git a/packages/core/src/validate/rules/unresolved-judgement.ts b/packages/core/src/validate/rules/unresolved-judgement.ts
index c80bf3a..a1b6048 100644
--- a/packages/core/src/validate/rules/unresolved-judgement.ts
+++ b/packages/core/src/validate/rules/unresolved-judgement.ts
@@ -24,6 +24,7 @@ function changePath(id: string, doc: JsonObject): string {
  * `validate(doc, kind, { pending })`). */
 export const unresolvedJudgement: LintRule = {
   id: ID,
+  maxSeverity: "warning",
   check(doc, _kind, options) {
     return (options.pending ?? []).map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id, doc), specRef: "§2.6",
       message: `An upgrade judgement still awaits a decision (${id}); accept, reject or edit it in Review.` }));
```

- [ ] **Step 4: green.** The Step 2 command → 5 files, 125 tests passed. `pnpm typecheck` → exit 0 (no other `LintRule` object exists). `pnpm test` → 138 files, 2057 passed, 8 skipped.

- [ ] **Step 5: commit.**

```bash
git add packages/core/src/validate packages/workspace/src/summary.ts packages/core/test/helpers/lint.ts packages/core/test/max-severity.test.ts packages/workspace/test/summary.test.ts
git commit -m "Core and workspace: maxSeverity, only: errors, summary off the warning rules (phase 8 §3)"
```

### Task 2: Core backlog (§4.1)

**Goal:** The eight core backlog items: `baseNameFor` keeps letters and their marks together, `unresolved-judgement` never points at a sibling key, `kept-v4`'s `*` is a list index only, stricter card folders with stable asset order, quote-aware `<img>` scanning, a 2,000,000-character `repeated-text` budget, two World Info pins, and the voxta 1500 ms line gone.

**Files:**
- Modify: `packages/core/src/names.ts`, `packages/core/src/validate/rules/unresolved-judgement.ts`, `packages/core/src/lift/kept-v4.ts`, `packages/core/src/folder/index.ts`, `packages/core/src/validate/rules/remote-image-link.ts`, `packages/core/src/validate/rules/repeated-text.ts`
- Create / Test: `packages/core/test/core-backlog.test.ts`
- Test (modify): `packages/core/test/lint-content.test.ts` (unresolved-judgement expectations), `packages/core/test/lint-text.test.ts` (the 20,000-entry repeated-text test kept under the budget), `packages/core/test/voxta.test.ts` (item 8)

**Acceptance Criteria:**
- [ ] 1: `baseNameFor` keeps a letter or digit with the combining marks after it (`KEPT = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu`), so a mark with nothing before it is dropped (`"\u0301Ash"` → `"Ash"`, `"\u0301"` → `"untitled"`); the 80-code-point cut moves back before a letter whose marks it would split.
- [ ] 2: `REPEAT = /#(?:[2-9]|[1-9]\d+)$/` is the only `#1` rule. A path the document has is the change's own; a missing path ending `#n` is its base path only when another pending id of the same step names that base (`step:base` or `step:base#k`); otherwise the warning goes on the parent object (`v:/data/variables/turn#3` with a key `turn` present → `/data/variables`).
- [ ] 3: `inOwnNamespace` matches `*` only against `/^\d+$/`: a kept value at `/data/entries/foo/extensions/ccedit/x` goes back; `/data/character_book/entries/0/extensions/ccedit/y` is still a loss.
- [ ] 4: `ccedit-folder.json` with a key other than `format`, `kind`, `container`, `source`, `assets`, a `source` key other than `fileName`/`sha256`, or a non-list `assets` is `bad-meta`. A text marker whose target is `picture.png`, `card.json`, `book.json`, `ccedit-folder.json` or under `assets/` is `bad-marker` (message names the target). `unpackCard` writes `"assets": [<folder paths in binaries order>]` when the card has assets (none: the meta file is as before); `packFolder` rebuilds `binaries.assets` in that order (then any unlisted, in path order), so CHARX bytes after unpack → pack equal the original's. A path with a control character is `bad-marker` and is not read.
- [ ] 5: an `<img>` body is quoted values or other characters (`(?:[^>"']|"[^"]{0,1000}"|'[^']{0,1000}'){0,1000}?`): `<img alt="a > b" src="https://h.example/x.png">` is reported; `src=` inside a quoted value is not; the 200 KB adversarial inputs (old and new) each finish in under 1000 ms.
- [ ] 6: `repeated-text` checks places in order while their texts total ≤ 2,000,000 characters; the first place past that and every later one are skipped, with one `info` at the first skipped place: `The card's texts pass 2,000,000 characters in all, so <n> place(s) from <label> on were (was) not checked for repeated sentences.`
- [ ] 7: World Info entries `"7"` and `"007"` without `uid` give ids `[7, "entry-2"]` and one `lorebook.ids` change; `{ name: "Lore", entries: {} }` detects as `st-world-info` and lifts to `{ entries: [], extensions: {}, name: "Lore" }` with no loss.
- [ ] 8: `voxta.test.ts` has no wall-clock assertion for the 10,000-collision work (the count is still asserted; `final-wave.test.ts` keeps its 5000 ms bound).

**Verify:** `npx vitest run packages/core/test/core-backlog.test.ts packages/core/test/lint-content.test.ts packages/core/test/lint-text.test.ts packages/core/test/folder.test.ts packages/core/test/voxta.test.ts` → 5 files, 252 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → 139 files, 2083 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: failing tests.** Create `packages/core/test/core-backlog.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { baseNameFor } from "../src/names.ts";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { restoreKeptV4 } from "../src/lift/kept-v4.ts";
import { Recorder } from "../src/recorder.ts";
import { writeCard } from "../src/write/write.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { FOLDER_META, FolderError, packFolder, unpackCard, type FolderFiles, type FolderProblem } from "../src/folder/index.ts";
import { makePng } from "./helpers/png.ts";
import { card, entry, found, withEntries } from "./helpers/lint.ts";

// Phase 8 §4.1, the core backlog.

describe("1. baseNameFor keeps a letter and its combining marks together", () => {
  test("the 80-code-point cut never separates a base letter from its marks", () => {
    const a79 = "a".repeat(79);
    expect(baseNameFor(`${a79}e\u0301\u0302x`)).toBe(a79); // e + two marks would straddle the cut: the cluster goes
    expect(baseNameFor(`${"a".repeat(78)}e\u0301x`)).toBe(`${"a".repeat(78)}e\u0301`); // fits exactly: kept whole
    expect(baseNameFor("a".repeat(100))).toBe("a".repeat(80)); // unchanged
  });
  test("a standalone combining mark (no letter or digit before it) is dropped", () => {
    expect(baseNameFor("\u0301Ash")).toBe("Ash");
    expect(baseNameFor("\u0301")).toBe("untitled");
    expect(baseNameFor("Zoe\u0308 \u0301 Lin")).toBe("Zoe\u0308-Lin");
    expect(baseNameFor("Zoë")).toBe("Zoë");
  });
});

describe("2. unresolved-judgement: a deleted real key ending #n is not read as a sibling's repeat", () => {
  const ID = "unresolved-judgement";
  const paths = (doc: JsonObject, pending: string[]) => found(doc, ID, "card", { pending }).map((d) => d.path);
  test("the deleted key turn#3 beside a key turn: the warning is on the object that held it, not on turn", () => {
    const doc = card({ variables: { turn: "x" } });
    expect(paths(doc, ["v:/data/variables/turn#3"])).toEqual(["/data/variables"]);
  });
  test("a repeat is read as one when another pending change of the same step names its base path", () => {
    const doc = card({ variables: { turn: "x" } });
    expect(paths(doc, ["v:/data/variables/turn", "v:/data/variables/turn#2"])).toEqual(["/data/variables/turn", "/data/variables/turn"]);
    expect(paths(doc, ["v:/data/variables/turn#2", "v:/data/variables/turn#3"])).toEqual(["/data/variables/turn", "/data/variables/turn"]);
    // another step at that path is no evidence
    expect(paths(doc, ["w:/data/variables/turn", "v:/data/variables/turn#2"])).toEqual(["/data/variables/turn", "/data/variables"]);
  });
  test("#0 and #1 are never a repeat suffix; a real key that is there is always its own path", () => {
    const doc = card({ variables: { "hp#1": "1", "turn#3": "x" } });
    expect(paths(doc, ["v:/data/variables/hp#1", "v:/data/variables/gone#1", "v:/data/variables/gone#0", "v:/data/variables/turn#3"]))
      .toEqual(["/data/variables/hp#1", "/data/variables/gone#1", "/data/variables/gone#0", "/data/variables/turn#3"]);
  });
});

describe("3. kept-v4: * in an own-namespace root is only a list index", () => {
  test("an object keyed like an entry list is not the editor's namespace: the kept value goes back", () => {
    const doc: JsonObject = { data: { entries: { foo: { extensions: {} } }, extensions: { ccedit: { v4: {
      "/data/entries/foo/extensions/ccedit/x": 1,
      "/data/character_book/entries/0/extensions/ccedit/y": 2,
    } } } } };
    const rec = new Recorder();
    restoreKeptV4(doc, "card", rec);
    const data = doc.data as JsonObject;
    expect(((data.entries as JsonObject).foo as JsonObject).extensions).toEqual({ ccedit: { x: 1 } });
    // an entry's own namespace (a real index) still takes nothing: kept as a loss
    expect(rec.changes.map((c) => [c.kind, c.path])).toEqual([
      ["loss", "/data/character_book/entries/0/extensions/ccedit/y"],
      ["mechanical", "/data/entries/foo/extensions/ccedit/x"],
    ]);
  });
});

describe("4. card folders", () => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const read = (files: FolderFiles, path: string): JsonObject => JSON.parse(dec.decode(files.get(path))) as JsonObject;
  const set = (files: FolderFiles, path: string, v: Json): FolderFiles => files.set(path, enc.encode(JSON.stringify(v)));
  const problems = (files: FolderFiles): FolderProblem[] => {
    try {
      packFolder(files);
    } catch (e) {
      if (e instanceof FolderError) return e.problems;
      throw e;
    }
    return [];
  };
  const assets = { "embeded://z/last.png": new Uint8Array([3]), "embeded://a/first.png": new Uint8Array([1]), "__asset:m.png": new Uint8Array([2]) };
  const doc = () => card({
    description: "D",
    assets: [
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "emotion", uri: "embeded://z/last.png", name: "z", ext: "png" },
      { type: "emotion", uri: "embeded://a/first.png", name: "a", ext: "png" },
    ],
  });
  const base = () => unpackCard(doc(), "card", { image: makePng(), assets }, { container: "charx", source: { fileName: "c.charx", sha256: "0".repeat(64) } });

  test("unknown keys in ccedit-folder.json or its source are bad-meta", () => {
    const meta = read(base(), FOLDER_META);
    expect(problems(set(base(), FOLDER_META, { ...meta, extra: 1 })).map((p) => [p.path, p.code])).toEqual([[FOLDER_META, "bad-meta"]]);
    expect(problems(set(base(), FOLDER_META, { ...meta, source: { ...(meta.source as JsonObject), x: 1 } })).map((p) => p.code)).toEqual(["bad-meta"]);
    expect(problems(set(base(), FOLDER_META, { ...meta, assets: "a" })).map((p) => p.code)).toEqual(["bad-meta"]);
    expect(problems(base())).toEqual([]);
  });
  test.each(["picture.png", "card.json", "book.json", FOLDER_META, "assets/a/first.png", "assets/__asset/m.png"])(
    "a text marker may not point at %s (bad-marker)", (target) => {
      const files = base();
      const c = read(files, "card.json");
      (c.data as JsonObject).personality = { $file: target };
      const found = problems(set(files, "card.json", c));
      expect(found).toContainEqual(expect.objectContaining({ path: "card.json", code: "bad-marker" }));
      expect(found.find((p) => p.code === "bad-marker")!.message).toContain(target);
    });
  test("pack gives the assets back in the order unpack wrote them, so CHARX bytes are stable", () => {
    const files = base();
    expect(read(files, FOLDER_META).assets).toEqual(["assets/z/last.png", "assets/a/first.png", "assets/__asset/m.png"]);
    const back = packFolder(files);
    expect(Object.keys(back.binaries.assets)).toEqual(Object.keys(assets));
    const bytes = (d: JsonObject, image: Uint8Array | undefined, a: Record<string, Uint8Array>) =>
      writeCard(d, image ? { image, assets: a } : { assets: a }, "charx", { target: "v4+v31" }).bytes;
    expect(bytes(back.doc, back.binaries.image, back.binaries.assets)).toEqual(bytes(doc(), makePng(), assets));
  });
  test("a folder without the list (older ccedit) packs its assets in path order, as before", () => {
    const files = base();
    const { assets: _gone, ...meta } = read(files, FOLDER_META);
    const back = packFolder(set(files, FOLDER_META, meta));
    expect(Object.keys(back.binaries.assets)).toEqual(["__asset:m.png", "embeded://a/first.png", "embeded://z/last.png"]);
  });
  test("a card with no assets writes no list (its folder is as before)", () => {
    expect(Object.keys(read(unpackCard(card(), "card", { assets: {} }, { container: "json" }), FOLDER_META))).toEqual(["format", "kind", "container"]);
  });
  test("an on-disk path with a control character is bad-marker", () => {
    const found = problems(base().set("text/odd\u0007.md", enc.encode("x")));
    expect(found.map((p) => [p.path, p.code])).toEqual([["text/odd\u0007.md", "bad-marker"]]);
    expect(problems(base().set("assets/x\n.png", new Uint8Array([1]))).map((p) => p.code)).toEqual(["bad-marker"]);
  });
});

describe("5. remote-image-link: a > inside a quoted attribute does not end the tag", () => {
  const ID = "remote-image-link";
  test.each([
    `<img alt="a > b" src="https://h.example/x.png">`,
    `<img title='1>0' data-x="y" src=https://h.example/x.png>`,
    `<img alt="say \"hi\"" src="https://h.example/x.png">`,
  ])("%s", (html) => {
    expect(found(card({ first_mes: html }), ID).map((d) => d.path)).toEqual(["/data/first_mes"]);
  });
  test("src inside a quoted value is not the tag's src; a > outside quotes still ends it", () => {
    expect(found(card({ first_mes: `<img alt="src=https://h.example/x.png">` }), ID)).toEqual([]);
    expect(found(card({ first_mes: `<img alt=x> src="https://h.example/x.png"` }), ID)).toEqual([]);
  });
  test("adversarial quoted 200 KB inputs finish quickly", () => {
    for (const text of [`<img alt="${"a".repeat(990)}" `.repeat(200), "<img '".repeat(30_000), `<img a="b" `.repeat(18_000)]) {
      const t = Date.now();
      found(card({ description: text }), ID);
      expect(Date.now() - t, text.slice(0, 20)).toBeLessThan(1000);
    }
  });
});

describe("6. repeated-text: a total budget of 2,000,000 characters", () => {
  const ID = "repeated-text";
  const sentence = "The harbour master keeps a ledger of every ship.";
  test("past the budget the remaining places are not checked, and one info says so", () => {
    const filler = (n: number) => `${"x ".repeat(n / 2)}`;
    const doc = withEntries(
      ...Array.from({ length: 11 }, (_, i) => entry({ id: `e${i}`, content: `${filler(190_000)}\n${sentence}` })),
      entry({ id: "late", content: sentence }),
    );
    (doc.data as JsonObject).description = sentence;
    const ds = found(doc, ID);
    // the description and 10 entries of about 190,000 characters fit; entry 10 would pass 2,000,000, so it and "late" are skipped
    expect(ds.filter((d) => d.severity === "warning").map((d) => d.path)).toEqual(
      Array.from({ length: 10 }, (_, i) => `/data/character_book/entries/${i}/content`));
    expect(ds.filter((d) => d.severity === "info")).toEqual([{ rule: ID, severity: "info", path: "/data/character_book/entries/10/content",
      message: "The card's texts pass 2,000,000 characters in all, so 2 places from /data/character_book/entries/10 on were not checked for repeated sentences." }]);
  });
  test("under the budget there is no info", () => {
    const doc = withEntries(entry({ id: "a", content: sentence }));
    (doc.data as JsonObject).description = sentence;
    expect(found(doc, ID).map((d) => d.severity)).toEqual(["warning"]);
  });
});

describe("7. World Info edge cases (tests of today's behaviour)", () => {
  test("entries without uid whose keys collide (7 and 007) are renamed and recorded", () => {
    const { doc, report } = liftJson({ entries: { 7: { key: ["a"], content: "x" }, "007": { key: ["b"], content: "y" } } }, { fileName: "w.json" });
    const entries = (doc.data as JsonObject).entries as JsonObject[];
    expect(entries.map((e) => [e.id, e.keys])).toEqual([[7, ["b"]], ["entry-2", ["a"]]]);
    expect(report.changes.filter((c) => c.step === "lorebook.ids").map((c) => [c.path, c.before, c.after, c.message])).toEqual([
      ["/data/entries/1/id", 7, "entry-2", "The entry's id was taken, and it was given a new one."],
    ]);
  });
  test("a V1-like object with a string name and an empty entries object is World Info, losing nothing", () => {
    const json = { name: "Lore", entries: {} };
    expect(detect(json)).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
    const { doc, report } = liftJson(json);
    expect(doc).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [], extensions: {}, name: "Lore" } });
    expect(report.changes.filter((c) => c.kind === "loss")).toEqual([]);
  });
});
```

Modify the three existing test files:

```diff
diff --git a/packages/core/test/lint-content.test.ts b/packages/core/test/lint-content.test.ts
index 88cc554..d5346d1 100644
--- a/packages/core/test/lint-content.test.ts
+++ b/packages/core/test/lint-content.test.ts
@@ -202,17 +202,20 @@ describe("regex-key-invalid (error, §8.3)", () => {
 describe("unresolved-judgement (warning) and validate's pending option", () => {
   const ID = "unresolved-judgement";
   test("one warning per pending change, at the change's path", () => {
-    const d = found(card(), ID, "card", { pending: ["tags-rating:/data/rating", "appendix-f.scripts:/data/scripts#2"] });
+    const d = found(card(), ID, "card", { pending: ["tags-rating:/data/rating", "appendix-f.scripts:/data/scripts", "appendix-f.scripts:/data/scripts#2"] });
     expect(d).toEqual([
       { rule: ID, severity: "warning", path: "/data/rating", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (tags-rating:/data/rating); accept, reject or edit it in Review." },
+      { rule: ID, severity: "warning", path: "/data/scripts", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (appendix-f.scripts:/data/scripts); accept, reject or edit it in Review." },
       { rule: ID, severity: "warning", path: "/data/scripts", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (appendix-f.scripts:/data/scripts#2); accept, reject or edit it in Review." },
     ]);
   });
-  test("a real trailing #number in the path is kept; only the Recorder's repeat suffix (#2 and up) is dropped", () => {
+  test("a real trailing #number in the path is kept; the Recorder's repeat suffix (#2 and up) is dropped when another pending change of the step names the base", () => {
     const doc = card({ variables: { "hp#1": "1", "turn#3": "x" } });
     const paths = (pending: string[]) => found(doc, ID, "card", { pending }).map((d) => d.path);
+    // phase 8 §4.1: a lone missing path ending #n may be a deleted key, so it points at the object that held it
     expect(paths(["v:/data/variables/hp#1", "v:/data/variables/turn#3", "v:/data/variables/turn#3#2", "v:/data/scripts#2", "v:/data/tags#10"]))
-      .toEqual(["/data/variables/hp#1", "/data/variables/turn#3", "/data/variables/turn#3", "/data/scripts", "/data/tags"]);
+      .toEqual(["/data/variables/hp#1", "/data/variables/turn#3", "/data/variables/turn#3", "/data", "/data"]);
+    expect(paths(["v:/data/tags#2", "v:/data/tags#10"])).toEqual(["/data/tags", "/data/tags"]);
   });
   test("an id without a path points at the whole document (\"\"), not at the key \"\" (\"/\")", () => {
     expect(found(card(), ID, "card", { pending: ["step-only", "step:", "step:#2"] }).map((d) => d.path)).toEqual(["", "", ""]);
diff --git a/packages/core/test/lint-text.test.ts b/packages/core/test/lint-text.test.ts
index ffb6a5d..af3013d 100644
--- a/packages/core/test/lint-text.test.ts
+++ b/packages/core/test/lint-text.test.ts
@@ -163,8 +163,9 @@ describe("remote-image-link (warning)", () => {
 describe("repeated-text at scale", () => {
   const ID = "repeated-text";
   test("20,000 lorebook entries are compared with fields, not with each other, in linear time", () => {
+    // One sentence each keeps the card under the 2,000,000-character budget (phase 8 §4.1), so every entry is checked.
     const entries = Array.from({ length: 20_000 }, (_, i) =>
-      entry({ id: i, content: Array.from({ length: 10 }, (_, k) => `Entry ${i} sentence ${k} has quite a few distinct words in it.`).join(" ") }));
+      entry({ id: i, content: `Entry ${i} sentence has quite a few distinct words in it.` }));
     entries[19_999] = entry({ id: 19_999, content: `${S8} ${S8b} Nothing else here at all today.` });
     const doc = card({ description: `${S8} ${S8b}`, character_book: { extensions: {}, entries } });
     const t = Date.now();
diff --git a/packages/core/test/voxta.test.ts b/packages/core/test/voxta.test.ts
index 135a5f4..bedbe25 100644
--- a/packages/core/test/voxta.test.ts
+++ b/packages/core/test/voxta.test.ts
@@ -305,7 +305,7 @@ describe("pictures and files", () => {
       { type: "other", uri: "embeded://Assets/a_b-2.png", name: "Assets/a_b.png", ext: "png" },
     ]);
   });
-  test("names that come out the same are numbered from the name, one change each, and stay fast", () => {
+  test("names that come out the same are numbered from the name, one change each, and the work is checked", () => {
     const clash = (n: number) => Array.from({ length: n }, (_, i) => `Characters/c/Assets/a${String.fromCharCode(0x100 + i)}b.png`);
     const files = (names: string[]) => Object.fromEntries([["Characters/c/character.json", { $type: "character", Id: "c", Name: "C" }], ...names.map((n) => [n, makePng()])]);
     const [few] = voxtaItems(membersOf(zip(files(clash(4)))));
@@ -318,10 +318,8 @@ describe("pictures and files", () => {
       ["/data/assets/2/uri", "embeded://Assets/a_b.png", "embeded://Assets/a_b-3.png"],
       ["/data/assets/3/uri", "embeded://Assets/a_b.png", "embeded://Assets/a_b-4.png"],
     ]);
-    const members = membersOf(zip(files(clash(10_000))));
-    const started = performance.now();
-    const [many] = voxtaItems(members);
-    expect(performance.now() - started).toBeLessThan(1500);
+    // The timing of this work is final-wave.test.ts's (a 5000 ms bound); here only the work is checked.
+    const [many] = voxtaItems(membersOf(zip(files(clash(10_000)))));
     expect(Object.keys(many!.binaries.assets)).toHaveLength(10_000);
   });
   test("a thumbnail with PNG's name but not its bytes is an icon file, not the picture", () => {
```

- [ ] **Step 2: run them and see them fail.** `npx vitest run packages/core/test/core-backlog.test.ts packages/core/test/lint-content.test.ts packages/core/test/lint-text.test.ts packages/core/test/voxta.test.ts packages/core/test/folder.test.ts` → 19 tests failed: items 1–6 in `core-backlog.test.ts` (18) and lint-content's `a real trailing #number …` (`/data/scripts` where `/data` is expected). Item 7's two tests, the `say "hi"` case, the adversarial timings, `under the budget there is no info`, the no-list and no-assets folder tests and `#0 and #1` already pass (they pin today's behaviour).

- [ ] **Step 3: implement.** Apply:

```diff
diff --git a/packages/core/src/folder/index.ts b/packages/core/src/folder/index.ts
index dfb3305..60e365a 100644
--- a/packages/core/src/folder/index.ts
+++ b/packages/core/src/folder/index.ts
@@ -76,9 +76,16 @@ function entryFolders(ids: Iterable<string | number>): (id: string | number) =>
 /** A path segment starting with "." (`.git`, `.DS_Store`, editor swap files): never written, never read. */
 const hidden = (p: string): boolean => p.split("/").some((s) => s.startsWith("."));
 
+const CONTROL = /[\u0000-\u001f\u007f]/;
 /** A relative POSIX path with no empty segment, no segment starting with "." (so no "." or "..") and no backslash. */
 const safeRelative = (p: string): boolean =>
-  p !== "" && !p.includes("\\") && !/[\u0000-\u001f\u007f]/.test(p) && !hidden(p) && p.split("/").every((s) => s !== "");
+  p !== "" && !p.includes("\\") && !CONTROL.test(p) && !hidden(p) && p.split("/").every((s) => s !== "");
+/** The keys ccedit-folder.json and its source may have (phase 8 §4.1: any other is bad-meta). `assets` is the order
+ * unpack wrote the binaries in (folder paths), so pack gives them back in that order and CHARX bytes are stable. */
+const META_KEYS: readonly string[] = ["format", "kind", "container", "source", "assets"];
+const SOURCE_KEYS: readonly string[] = ["fileName", "sha256"];
+/** Files a text marker may not stand for: the folder's own files, the picture and the assets (phase 8 §4.1). */
+const notText = (path: string): boolean => [PICTURE, CARD_FILE, BOOK_FILE, FOLDER_META].includes(path) || path.startsWith(ASSETS);
 
 /** What a file system that ignores case and Unicode normalization (macOS, Windows) takes for the path's name. */
 const sameName = (p: string): string => p.normalize("NFC").toLowerCase().normalize("NFC");
@@ -176,6 +183,8 @@ export function unpackCard(doc: JsonObject, kind: "card" | "lorebook", binaries:
 
   const metaJson: JsonObject = { format: FORMAT, kind, container: meta.container };
   if (meta.source) metaJson.source = { fileName: meta.source.fileName, sha256: meta.source.sha256 };
+  const order = Object.keys(binaries.assets).flatMap((key) => assetPath(key) ?? []);
+  if (order.length) metaJson.assets = order;
   files.set(FOLDER_META, jsonFile(metaJson));
 
   if (kind === "lorebook") {
@@ -264,6 +273,12 @@ export function packFolder(input: FolderFiles): { doc: JsonObject; kind: "card"
   const problem = (path: string, code: FolderProblemCode, message: string): void => void problems.push({ path, code, message });
   /** Dot entries (`.git/`, `.DS_Store`, swap files) are not part of the card: ignored, not read. */
   const files: FolderFiles = new Map([...input].filter(([path]) => !hidden(path)));
+  // A name no folder path may have (a file system allows it): reported, and the file is not read.
+  for (const path of [...files.keys()].sort()) {
+    if (!CONTROL.test(path)) continue;
+    problem(path, "bad-marker", `${JSON.stringify(path)} has a control character in its name; a folder path may not.`);
+    files.delete(path);
+  }
   const byLowerCase = new Map<string, string>();
   for (const path of [...files.keys()].sort()) {
     const earlier = byLowerCase.get(sameName(path));
@@ -318,6 +333,10 @@ export function packFolder(input: FolderFiles): { doc: JsonObject; kind: "card"
         problem(file, "bad-marker", `${at}: a marker is {"${MARK}": "<relative path>"} with no other key and no empty, "." or ".." segment.`);
         return v;
       }
+      if (kind === "text" && notText(dir + target)) {
+        problem(file, "bad-marker", `${at}: a text marker may not point at ${dir + target} (the picture, an asset or one of the folder's own files).`);
+        return v;
+      }
       return kind === "text" ? (readText(dir + target, file) ?? "") : (readBook(dir + target, "card", file) ?? {});
     }
     const out: JsonObject = {};
@@ -390,17 +409,22 @@ export function packFolder(input: FolderFiles): { doc: JsonObject; kind: "card"
   // ccedit-folder.json
   let kind: "card" | "lorebook" = files.has(CARD_FILE) ? "card" : "lorebook";
   let meta: FolderMeta = { container: "json" };
+  let assetOrder: readonly string[] = [];
   const rawMeta = readJson(FOLDER_META, FOLDER_META, "bad-meta");
   if (rawMeta !== undefined) {
     const m = isObject(rawMeta) ? rawMeta : {};
     const source = m.source;
-    const sourceOk = source === undefined || (isObject(source) && typeof source.fileName === "string" && typeof source.sha256 === "string");
-    if (m.format !== FORMAT || !KINDS.includes(m.kind as never) || !CONTAINERS.includes(m.container as never) || !sourceOk) {
-      problem(FOLDER_META, "bad-meta", `${FOLDER_META} must be {"format": 1, "kind": "card"|"lorebook", "container": "json"|"png"|"charx"} with an optional "source": {"fileName", "sha256"}.`);
+    const sourceOk = source === undefined
+      || (isObject(source) && typeof source.fileName === "string" && typeof source.sha256 === "string" && Object.keys(source).every((k) => SOURCE_KEYS.includes(k)));
+    const assetsOk = m.assets === undefined || (Array.isArray(m.assets) && m.assets.every((p) => typeof p === "string"));
+    if (m.format !== FORMAT || !KINDS.includes(m.kind as never) || !CONTAINERS.includes(m.container as never) || !sourceOk || !assetsOk
+      || !Object.keys(m).every((k) => META_KEYS.includes(k))) {
+      problem(FOLDER_META, "bad-meta", `${FOLDER_META} must be {"format": 1, "kind": "card"|"lorebook", "container": "json"|"png"|"charx"} with an optional "source": {"fileName", "sha256"} and "assets" (a list of paths), and no other key.`);
     } else {
       kind = m.kind as "card" | "lorebook";
       meta = { container: m.container as FolderContainer };
       if (isObject(source)) meta.source = { fileName: source.fileName as string, sha256: source.sha256 as string };
+      if (Array.isArray(m.assets)) assetOrder = m.assets as string[];
     }
   }
 
@@ -414,9 +438,12 @@ export function packFolder(input: FolderFiles): { doc: JsonObject; kind: "card"
   if (root !== undefined && !isObject(root)) problem(file, "not-json", `${file} must hold a JSON object.`);
   const doc: JsonObject = isObject(root) ? root : {};
 
-  // Binaries: picture.png and everything under assets/
+  // Binaries: picture.png and everything under assets/, the assets in the order ccedit-folder.json lists (the order
+  // unpack wrote them), then any others in path order.
   const binaries: Binaries = { assets: {} };
-  for (const path of [...files.keys()].sort()) {
+  const sorted = [...files.keys()].sort();
+  const listedFirst = new Set(assetOrder.filter((p) => p.startsWith(ASSETS) && files.has(p)));
+  for (const path of [...listedFirst, ...sorted.filter((p) => !listedFirst.has(p))]) {
     if (path === PICTURE && kind === "card") binaries.image = files.get(path)!; // a lorebook has no picture: stray
     else if (path.startsWith(ASSETS)) binaries.assets[assetKey(path)] = files.get(path)!;
     else continue;
diff --git a/packages/core/src/lift/kept-v4.ts b/packages/core/src/lift/kept-v4.ts
index fcc2304..2f11d90 100644
--- a/packages/core/src/lift/kept-v4.ts
+++ b/packages/core/src/lift/kept-v4.ts
@@ -19,7 +19,8 @@ function byPlace(a: string, b: string): number {
 }
 
 /** Where a holder's own `extensions.ccedit` sits (recorder.ts ownNamespace): the card's (or a standalone lorebook's)
- * data, the card's book, and an entry of either. "*" is any entry index. */
+ * data, the card's book, and an entry of either. "*" is an entry index: a list index only (`/^\d+$/`), so an object
+ * keyed like one (`/data/entries/foo/…`) is not an entry. */
 const OWN_ROOTS: readonly (readonly string[])[] = [
   ["data", "extensions", "ccedit"],
   ["data", "character_book", "extensions", "ccedit"],
@@ -29,7 +30,7 @@ const OWN_ROOTS: readonly (readonly string[])[] = [
 /** Whether the pointer's segments lead into one of those namespaces. An `extensions`/`ccedit` pair deeper in a
  * third-party extension (`/data/extensions/myapp/extensions/ccedit`) is that application's, not the editor's. */
 const inOwnNamespace = (segs: readonly string[]) =>
-  OWN_ROOTS.some((root) => segs.length >= root.length && root.every((r, i) => r === "*" || r === segs[i]));
+  OWN_ROOTS.some((root) => segs.length >= root.length && root.every((r, i) => (r === "*" ? /^\d+$/.test(segs[i]!) : r === segs[i])));
 
 /** Put `value` at `at` (a V4 pointer into `doc`), making its container when only that is missing.
  * An array item is inserted at its index. "same": the value is already there. */
diff --git a/packages/core/src/names.ts b/packages/core/src/names.ts
index 19e033c..3f75687 100644
--- a/packages/core/src/names.ts
+++ b/packages/core/src/names.ts
@@ -15,16 +15,21 @@ export function outputName(fileName: string, kind: "card" | "lorebook", format:
   return `${base}.${target}.${kind === "lorebook" ? "json" : format}`;
 }
 
-/** Characters an output base keeps: letters (with their combining marks) and digits of any script. */
-const KEPT = /[\p{L}\p{M}\p{N}]+/gu;
+/** Characters an output base keeps: letters and digits of any script, each with the combining marks after it. A
+ * mark with no letter or digit before it stands alone and is not kept. */
+const KEPT = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
+const MARK = /^\p{M}$/u;
 const MAX_BASE = 80;
 
-/** An output base from a card's name (phase 4 §2.5): letters and digits (any script) kept; every other run of
- * characters becomes one "-"; leading and trailing "-" trimmed; cut to 80 characters (code points); "" becomes
+/** An output base from a card's name (phase 4 §2.5): letters and digits (any script) kept with their combining
+ * marks; every other run of characters becomes one "-"; leading and trailing "-" trimmed; cut to 80 characters (code
+ * points), never between a letter and its marks (phase 8 §4.1: the cut goes before that letter); "" becomes
  * "untitled". Never contains "." or "/", so outputName(baseNameFor(name), …) keeps the whole base. */
 export function baseNameFor(name: string): string {
-  const slug = (name.match(KEPT) ?? []).join("-");
-  const cut = [...slug].slice(0, MAX_BASE).join("").replace(/-+$/, "");
+  const points = [...(name.match(KEPT) ?? []).join("-")];
+  let end = Math.min(points.length, MAX_BASE);
+  if (end < points.length) while (end > 0 && MARK.test(points[end]!)) end--;
+  const cut = points.slice(0, end).join("").replace(/-+$/, "");
   return cut === "" ? "untitled" : cut;
 }
 
diff --git a/packages/core/src/validate/rules/remote-image-link.ts b/packages/core/src/validate/rules/remote-image-link.ts
index c5005f0..f397a95 100644
--- a/packages/core/src/validate/rules/remote-image-link.ts
+++ b/packages/core/src/validate/rules/remote-image-link.ts
@@ -13,10 +13,12 @@ const GREETINGS = ["alternate_greetings", "group_only_greetings"];
 const MAX_CHARS = 200_000;
 
 /** Where text makes a frontend load a picture: a Markdown image, an HTML <img src>, a CSS url(). Group 1, 2 or 3
- * is the http(s) or protocol-relative URL. */
+ * is the http(s) or protocol-relative URL. An <img> tag's body is read as quoted values and other characters, so a
+ * `>` inside quotes does not end it and a `src=` inside quotes is not its src (phase 8 §4.1); at most 1000 of those
+ * pieces, each quoted value at most 1000 characters (the caps that keep adversarial text fast, phase 6). */
 const PATTERNS = [
   /!\[[^\]\n]{0,200}\]\(\s*<?((?:https?:)?\/\/[^\s)>]+)/gi,
-  /<img\b[^>]{0,1000}?(?<![\w-])src\s*=\s*(?:"((?:https?:)?\/\/[^"]*)"|'((?:https?:)?\/\/[^']*)'|((?:https?:)?\/\/[^\s>]+))/gi,
+  /<img\b(?:[^>"']|"[^"]{0,1000}"|'[^']{0,1000}'){0,1000}?(?<![\w-])src\s*=\s*(?:"((?:https?:)?\/\/[^"]*)"|'((?:https?:)?\/\/[^']*)'|((?:https?:)?\/\/[^\s>]+))/gi,
   /\burl\(\s*(?:"((?:https?:)?\/\/[^"]*)"|'((?:https?:)?\/\/[^']*)'|((?:https?:)?\/\/[^\s)]+))/gi,
 ];
 /** The host of an http(s) or protocol-relative (//host) URL: no user, password, port, path or query. */
diff --git a/packages/core/src/validate/rules/repeated-text.ts b/packages/core/src/validate/rules/repeated-text.ts
index 9cf641d..983e881 100644
--- a/packages/core/src/validate/rules/repeated-text.ts
+++ b/packages/core/src/validate/rules/repeated-text.ts
@@ -13,6 +13,8 @@ const AFTER_GREETINGS = ["mes_example", "appearance"];
 const MIN_WORDS = 8;
 /** A text longer than this is not scanned. */
 const MAX_CHARS = 200_000;
+/** The texts of all places together: past this, the remaining places are not checked (one info says so). */
+const BUDGET = 2_000_000;
 const QUOTE_CHARS = 60;
 
 interface Place {
@@ -45,13 +47,24 @@ function sentencesOf(text: string): Map<string, string> {
   return out;
 }
 
-function places(doc: Parameters<LintRule["check"]>[0], kind: "card" | "lorebook"): Place[] {
+/** The places in comparison order, as far as the budget reaches; `skipped` counts the ones past it, from `first`. */
+function places(doc: Parameters<LintRule["check"]>[0], kind: "card" | "lorebook"): { out: Place[]; skipped: number; first?: { path: string; label: string } } {
   const out: Place[] = [];
+  let total = 0;
+  let skipped = 0;
+  let first: { path: string; label: string } | undefined;
   const add = (path: string, label: string, text: unknown, entry = false) => {
-    if (typeof text === "string" && text.length <= MAX_CHARS) out.push({ path, label, entry, sentences: sentencesOf(text) });
+    if (typeof text !== "string" || text.length > MAX_CHARS) return;
+    if (skipped || total + text.length > BUDGET) {
+      first ??= { path, label };
+      skipped++;
+      return;
+    }
+    total += text.length;
+    out.push({ path, label, entry, sentences: sentencesOf(text) });
   };
   const data = cardData(doc, kind);
-  if (!data) return [];
+  if (!data) return { out, skipped };
   for (const key of BEFORE_GREETINGS) add(pointer("data", key), key, data[key]);
   for (const key of GREETINGS) {
     const list = data[key];
@@ -61,7 +74,7 @@ function places(doc: Parameters<LintRule["check"]>[0], kind: "card" | "lorebook"
   for (const { entry, path } of entriesOf(doc, kind)) {
     if (typeof entry.content === "string") add(`${path}/content`, path, splitV4(entry.content).body, true);
   }
-  return out;
+  return first ? { out, skipped, first } : { out, skipped };
 }
 
 const quote = (s: string): string => {
@@ -75,7 +88,7 @@ export const repeatedText: LintRule = {
   id: ID,
   maxSeverity: "warning",
   check(doc, kind) {
-    const all = places(doc, kind);
+    const { out: all, skipped, first } = places(doc, kind);
     const out: Diagnostic[] = [];
     // Entries are compared with fields, never with each other, and fields come first: so only field places are
     // indexed (sentence → the field places holding it), and every place looks its sentences up once.
@@ -103,6 +116,10 @@ export const repeatedText: LintRule = {
         }
       }
     });
+    if (first) {
+      out.push({ rule: ID, severity: "info", path: first.path,
+        message: `The card's texts pass 2,000,000 characters in all, so ${skipped} place${skipped === 1 ? "" : "s"} from ${first.label} on ${skipped === 1 ? "was" : "were"} not checked for repeated sentences.` });
+    }
     return out;
   },
 };
diff --git a/packages/core/src/validate/rules/unresolved-judgement.ts b/packages/core/src/validate/rules/unresolved-judgement.ts
index a1b6048..790c6f5 100644
--- a/packages/core/src/validate/rules/unresolved-judgement.ts
+++ b/packages/core/src/validate/rules/unresolved-judgement.ts
@@ -5,19 +5,34 @@ import type { LintRule } from "../rule.ts";
 
 const ID = "unresolved-judgement";
 
-/** The Recorder's repeat suffix: `#2`, `#3`, … (the first change at a path has none, so never `#1` or `#0`). */
-const REPEAT = /#[1-9]\d*$/;
+/** The Recorder's repeat suffix: `#2`, `#3`, … (the first change at a path has none, so never `#0` or `#1`). */
+const REPEAT = /#(?:[2-9]|[1-9]\d+)$/;
 
-/** The V4 pointer a change id names: ids are `step:path`, with `#n` (n ≥ 2) added for repeats (core Recorder). A path
- * that really ends in `#n` (a variable named `turn#3`) keeps it while the document has that path. An id without a
- * path names the whole document: "". */
-function changePath(id: string, doc: JsonObject): string {
+/** An id split as `step:path`, and the path's repeat suffix when it has one. */
+function parts(id: string): { step: string; full: string; base: string | undefined } {
   const colon = id.indexOf(":");
   const full = colon < 0 ? "" : id.slice(colon + 1);
   const repeat = REPEAT.exec(full);
-  const isRepeat = repeat !== null && repeat[0] !== "#1" && (!full.startsWith("/") || getAt(doc, full) === undefined);
-  const path = isRepeat ? full.slice(0, repeat.index) : full;
-  return path.startsWith("/") ? path : "";
+  return { step: colon < 0 ? id : id.slice(0, colon), full, base: repeat ? full.slice(0, repeat.index) : undefined };
+}
+
+/**
+ * The V4 pointer a change id names: ids are `step:path`, with `#n` (n ≥ 2) added for repeats (core Recorder). A path
+ * the document has is the change's own, even when it ends in `#n` (a variable named `turn#3`). A missing path ending
+ * in `#n` is read as a repeat of its base path only when another pending change of the same step names that base
+ * (the Recorder made it); otherwise it may be a deleted key of that name, so the warning goes on the object that
+ * held it, never on a sibling key (phase 8 §4.1). An id without a path names the whole document: "".
+ */
+function changePath(id: string, doc: JsonObject, pending: readonly string[]): string {
+  const { step, full, base } = parts(id);
+  if (!full.startsWith("/")) return "";
+  if (base === undefined || getAt(doc, full) !== undefined) return full;
+  const sameBase = pending.some((other) => {
+    if (other === id) return false;
+    const p = parts(other);
+    return p.step === step && (p.full === base || p.base === base);
+  });
+  return sameBase ? base : full.slice(0, full.lastIndexOf("/"));
 }
 
 /** main §8 (V4 §2.6): an upgrade judgement still awaiting a decision (the sidecar's `pending`, passed as
@@ -26,7 +41,8 @@ export const unresolvedJudgement: LintRule = {
   id: ID,
   maxSeverity: "warning",
   check(doc, _kind, options) {
-    return (options.pending ?? []).map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id, doc), specRef: "§2.6",
+    const pending = options.pending ?? [];
+    return pending.map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id, doc, pending), specRef: "§2.6",
       message: `An upgrade judgement still awaits a decision (${id}); accept, reject or edit it in Review.` }));
   },
 };
```

- [ ] **Step 4: green.** The Step 2 command → 5 files, 252 tests passed. `pnpm typecheck` → exit 0. `pnpm test` → 139 files, 2083 passed, 8 skipped.

- [ ] **Step 5: commit.**

```bash
git add packages/core/src/names.ts packages/core/src/validate/rules/unresolved-judgement.ts packages/core/src/lift/kept-v4.ts packages/core/src/folder/index.ts packages/core/src/validate/rules/remote-image-link.ts packages/core/src/validate/rules/repeated-text.ts packages/core/test/core-backlog.test.ts packages/core/test/lint-content.test.ts packages/core/test/lint-text.test.ts packages/core/test/voxta.test.ts
git commit -m "Core backlog (phase 8 §4.1): base names, judgement paths, kept-v4 indexes, folder meta and markers, img quotes, repeated-text budget, World Info tests, voxta timing"
```

---

### Task 3: Workspace backlog (§4.2)

**Goal:** Rename `#hasOriginal`, tighten what a restore accepts, make undo never undo a step another undo claimed, count redo steps once in the history budget, and pin four missing behaviours with tests.

**Files:**
- Modify: `packages/workspace/src/workspace.ts` (rename, `backup()`, `undo`, `#undoNow`, a `notice` event)
- Modify: `packages/workspace/src/backup.ts` (`readCard` takes the manifest format; `readBackup` passes it)
- Modify: `packages/workspace/src/history.ts` (`undoBeneath` byte count)
- Test: `packages/workspace/test/authoring.test.ts`, `packages/workspace/test/hardening.test.ts`, `packages/workspace/test/history.test.ts`
- Not touched: `packages/workspace/src/summary.ts` (Task 1).

**Acceptance Criteria:**
- [ ] `#hasOriginal` is `#requireOriginal` everywhere in `workspace.ts` (no other file used it); `backup()` calls `originOf(w.record)` once per card.
- [ ] A format-1 backup ignores a record's `origin` (a record carrying `origin: "new"` restores as imported, with its original, `record.origin` undefined).
- [ ] `extractedFrom` on a record whose origin is not `"extracted"` fails that card only, with the reason `card.json has an extractedFrom, but the card wasn't extracted.`
- [ ] When the step being undone and a newer step both replace the picture and another pending undo has claimed the newer step, the first undo resolves `false`, emits `{ type: "notice", id, message: "Undo skipped: the newest change is being undone by another undo." }`, and undoes nothing; the other undo then undoes that step.
- [ ] `History.undoBeneath` counts the redo step's picture once when it is shared with the step before it (`bytes` is unchanged by the move; dropping every step returns `bytes` to 0).
- [ ] `undo(id)` with nothing to undo and no operation queued for the card resolves `false` without reading the store; with an operation queued it still waits for the queue.
- [ ] Tests pin: read-only `createBlank` / `extractLorebook` leave store, list and events unchanged; a non-array `entries` gives `ExtractError("no-entries")`; the reload-during-picture-write test asserts `WorkspaceError`.

**Verify:**
- `pnpm build && npx vitest run packages/workspace` → all workspace tests pass (320).
- `pnpm typecheck && pnpm test` → clean; 136 files, 2011 passed, 8 skipped (master count plus the new tests; other tasks add more).

**Steps:**
- [ ] **Step 1: Write the failing tests.** Apply this diff (test files only; it applies to master `15f4b37`):

```diff
diff --git a/packages/workspace/test/authoring.test.ts b/packages/workspace/test/authoring.test.ts
index eefce86..6e3924a 100644
--- a/packages/workspace/test/authoring.test.ts
+++ b/packages/workspace/test/authoring.test.ts
@@ -98,6 +98,22 @@ describe("createBlank", () => {
     expect(await other.ws.summaries()).toEqual([]);
   });
 
+  test("a read-only workspace leaves the store, the list and the events unchanged", async () => {
+    const flaky = new FlakyStore();
+    const { ws } = await open(flaky);
+    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
+    flaky.readOnly = true;
+    const events: WorkspaceEvent[] = [];
+    ws.on((e) => events.push(e));
+    const stored = await flaky.listSummaries();
+    await expect(ws.createBlank("card")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
+    await expect(ws.createBlank("lorebook")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
+    await expect(ws.extractLorebook(source!)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
+    expect(await flaky.listSummaries()).toEqual(stored);
+    expect((await ws.summaries()).map((s) => s.id)).toEqual([source]);
+    expect(events).toEqual([]);
+  });
+
   test("original, download, reset and re-upgrade throw NoOriginalError", async () => {
     const { ws } = await open();
     const id = await ws.createBlank("card");
@@ -166,9 +182,12 @@ describe("extractLorebook", () => {
     expect(await reason(ws.extractLorebook(imported[0]!))).toBe("no-book");
     expect(await reason(ws.extractLorebook(imported[1]!))).toBe("no-entries");
     expect(await reason(ws.extractLorebook(book))).toBe("no-book");
+    // `entries` that is not an array is the same as none.
+    const odd = (await ws.importFiles([jsonFile("odd.json", withBook({ ...BOOK, entries: "not a list" }, "Odd"))])).imported;
+    expect(await reason(ws.extractLorebook(odd[0]!))).toBe("no-entries");
     expect(new ExtractError("no-book").message).toBe("This card has no lorebook to extract.");
     expect(new ExtractError("no-entries").message).toBe("This card's lorebook has no entries to extract.");
-    expect((await ws.summaries()).length).toBe(3);
+    expect((await ws.summaries()).length).toBe(4);
   });
 
   test("refused read-only and when this tab is no longer the editor", async () => {
@@ -249,6 +268,42 @@ describe("backup format 2", () => {
     expect((await other.original("id-1"))?.fileName).toBe("kaylee.json");
   });
 
+  test("a format 1 backup ignores a record's origin: it reads as imported, original and all", async () => {
+    const { ws } = await open();
+    await ws.importFiles([jsonFile("kaylee.json", v3Card())]);
+    const files = unzipSync((await ws.backup()).bytes);
+    files[MANIFEST] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(files[MANIFEST]!)), format: 1 }));
+    const cardFile = JSON.parse(strFromU8(files["cards/id-1/card.json"]!));
+    cardFile.record.origin = "new";
+    files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
+    const other = (await open(new MemoryStore(), "other")).ws;
+    const result = await other.restore(zipSync(files), async () => "replace");
+    expect(result.failed).toEqual([]);
+    const record = (await other.card("id-1"))!;
+    expect(record.origin).toBeUndefined();
+    expect(originOf(record)).toBe("imported");
+    expect((await other.original("id-1"))?.fileName).toBe("kaylee.json");
+  });
+
+  test("extractedFrom is accepted only on an extracted record; any other card fails with a reason", async () => {
+    const { ws, imported, blank, extracted } = await mixed();
+    const files = unzipSync((await ws.backup()).bytes);
+    const edit = (id: string, change: (f: { record: JsonObject }) => void) => {
+      const f = JSON.parse(strFromU8(files[`cards/${id}/card.json`]!));
+      change(f);
+      files[`cards/${id}/card.json`] = strToU8(JSON.stringify(f));
+    };
+    edit(imported, (f) => { f.record.extractedFrom = { id: "x", name: "X" }; });
+    edit(blank, (f) => { f.record.extractedFrom = { id: "x", name: "X" }; });
+    const other = (await open(new MemoryStore(), "other")).ws;
+    const result = await other.restore(zipSync(files), async () => "replace");
+    expect(result.imported).toEqual([extracted]);
+    expect(result.failed).toEqual([
+      { fileName: `cards/${imported}`, reason: "card.json has an extractedFrom, but the card wasn't extracted." },
+      { fileName: `cards/${blank}`, reason: "card.json has an extractedFrom, but the card wasn't extracted." },
+    ]);
+  });
+
   test("a newer format is refused with the newer-version message", async () => {
     const { ws } = await open();
     const newer = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 3, created: "", cards: [] })) });
diff --git a/packages/workspace/test/hardening.test.ts b/packages/workspace/test/hardening.test.ts
index 7095698..7b055c2 100644
--- a/packages/workspace/test/hardening.test.ts
+++ b/packages/workspace/test/hardening.test.ts
@@ -295,7 +295,7 @@ describe("undo beneath newer steps stays consistent (review round 1)", () => {
     const reloading = ws.reload();
     hold.release();
     await reloading;
-    expect(await undoing).toBeInstanceOf(Error);
+    expect(await undoing).toBeInstanceOf(WorkspaceError);
     expect(await store.getImage("id-1")).toEqual(picture);
     expect(ws.canUndo("id-1")).toBe(false);
   });
@@ -381,6 +381,63 @@ describe("undo beneath newer steps stays consistent (review round 1)", () => {
     expect(await store.getImage("id-1")).toEqual(before);
   });
 
+  test("the both-replace-the-picture fallback never undoes a step another pending undo claimed", async () => {
+    const { ws, store } = await cards(1);
+    const a = png(100);
+    const b = png(200);
+    const before = await store.getImage("id-1");
+    const notices: string[] = [];
+    ws.on((e) => { if (e.type === "notice") notices.push(e.message); });
+    await ws.replaceAssetFile("id-1", 0, a);
+    let first: Promise<boolean> | undefined;
+    let other: Promise<boolean> | undefined;
+    // The first undo targets step a; it waits behind the second replacement. The moment that one's step is recorded
+    // (cardChanged), the second undo is pressed and claims it.
+    const off = ws.on((e) => {
+      if (e.type === "cardChanged" && first && !other) other = ws.undo("id-1");
+    });
+    const second = ws.replaceAssetFile("id-1", 0, b);
+    first = ws.undo("id-1");
+    await second;
+    off();
+    expect(other).toBeDefined();
+    expect(await first).toBe(false);
+    expect(await other).toBe(true);
+    expect(notices).toEqual(["Undo skipped: the newest change is being undone by another undo."]);
+    expect(await store.getImage("id-1")).toEqual(a);
+    expect(ws.canUndo("id-1")).toBe(true);
+    expect(await ws.undo("id-1")).toBe(true);
+    expect(await store.getImage("id-1")).toEqual(before);
+  });
+
+  test("an undo with nothing to undo answers at once when no operation is queued, without reading the store", async () => {
+    const store = new Gated();
+    const { ws } = await cards(1, { store });
+    await ws.card("id-1");
+    await ws.flush();
+    expect(ws.evictIdle([])).toEqual(["id-1"]);
+    // The card is parked with an empty history: reading it again would wait for this gate.
+    const release = store.gateNextRecord();
+    expect(await ws.undo("id-1")).toBe(false);
+    release();
+  });
+
+  test("with an operation queued, an undo with nothing to undo still goes through the queue", async () => {
+    const store = new Gated();
+    const { ws } = await cards(1, { store });
+    await ws.card("id-1");
+    const release = store.gateNextRecord();
+    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1]), type: "emotion" });
+    await idle();
+    let settled = false;
+    const undoing = ws.undo("id-1").then((v) => { settled = true; return v; });
+    await idle();
+    expect(settled).toBe(false);
+    release();
+    await adding;
+    expect(await undoing).toBe(false);
+  });
+
   test("a reload while an undo is queued: the undo changes nothing", async () => {
     const store = new Gated();
     const { ws } = await cards(1, { store });
diff --git a/packages/workspace/test/history.test.ts b/packages/workspace/test/history.test.ts
index 6de8aee..891088b 100644
--- a/packages/workspace/test/history.test.ts
+++ b/packages/workspace/test/history.test.ts
@@ -1,6 +1,6 @@
 import { describe, expect, test } from "vitest";
 import { applyPatch, PatchError, type JsonObject, type PatchOp } from "@ccedit/core";
-import { History, applyWithInverse, withDecisionStates, type HistoryEntry } from "../src/history.ts";
+import { History, applyWithInverse, entryBytes, withDecisionStates, type HistoryEntry } from "../src/history.ts";
 import type { UpgradeSidecar } from "../src/types.ts";
 
 const doc: JsonObject = { a: 1, list: ["x", "y"], obj: { k: "v" } };
@@ -65,3 +65,29 @@ test("withDecisionStates puts pending and decisions back in report order", () =>
   expect(undone).toEqual({ report: sidecar.report, pending: ["a", "b"], decisions: {} });
   expect(withDecisionStates(undone, steps, "after")).toEqual(sidecar);
 });
+
+describe("History byte accounting with shared pictures", () => {
+  const picture = (n: number) => new Uint8Array(n);
+  const step = (label: string, before: Uint8Array | undefined, after: Uint8Array | undefined): HistoryEntry => ({
+    ops: [], inverse: [], label, decisions: [], image: { before, after },
+  });
+
+  test("undoBeneath counts a picture the redo step shares with the step before it once", () => {
+    const shared = picture(1000);
+    const h = new History();
+    const a = step("a", picture(10), shared);
+    const b = step("b", shared, picture(20));
+    const c: HistoryEntry = { ops: [], inverse: [], label: "c", decisions: [] };
+    h.push(a);
+    h.push(b);
+    h.push(c);
+    const before = h.bytes;
+    h.undoBeneath(b, [[]], []);
+    // b moved from the undo stack to the redo stack; the buffer it shares with a is still held once.
+    expect(h.bytes).toBe(before);
+    expect(h.bytes).toBe(entryBytes(a) + (entryBytes(b) - shared.byteLength) + entryBytes(c));
+    // Dropping every step frees exactly what was counted.
+    while (h.dropOldest()) { /* drop */ }
+    expect(h.bytes).toBe(0);
+  });
+});
```

- [ ] **Step 2: Run them and see them fail.**

Run: `pnpm build && npx vitest run packages/workspace/test/history.test.ts packages/workspace/test/hardening.test.ts packages/workspace/test/authoring.test.ts`
Expected: 5 failed, 54 passed:
- `undoBeneath counts a picture the redo step shares with the step before it once` (expected 2072 to be 1072)
- `a format 1 backup ignores a record's origin…` (failed list not empty)
- `extractedFrom is accepted only on an extracted record…` (restored `id-1, id-3, id-2`)
- `the both-replace-the-picture fallback never undoes a step another pending undo claimed` (expected true to be false)
- `an undo with nothing to undo answers at once…` (times out at 5000 ms)

The `WorkspaceError`, read-only and `no-entries` tests already pass: they pin today's behaviour (the code already handles a non-array `entries`; the reload test already throws a `WorkspaceError` from `#undoBeneath`).

- [ ] **Step 3: Implement.** Apply this diff:

```diff
diff --git a/packages/workspace/src/backup.ts b/packages/workspace/src/backup.ts
index 09d91d9..d5dd65a 100644
--- a/packages/workspace/src/backup.ts
+++ b/packages/workspace/src/backup.ts
@@ -134,19 +134,23 @@ export function checkSidecar(value: unknown): UpgradeSidecar {
   return value as unknown as UpgradeSidecar;
 }
 
-function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
+function readCard(files: Record<string, Uint8Array>, id: string, format: number): StoredCard {
   if (!ID.test(id)) throw new Error("The card id is not a plain id.");
   const dir = `cards/${id}/`;
   const cardFile = parse(files[`${dir}card.json`], "card.json");
   if (!isObject(cardFile) || !isObject(cardFile.record) || (cardFile.original !== undefined && !isObject(cardFile.original))) throw new Error("card.json has the wrong shape.");
-  const record = cardFile.record as unknown as Omit<CardRecord, "upgrade">;
+  const stored = cardFile.record as unknown as Omit<CardRecord, "upgrade">;
+  // Format 1 records have no origin: any `origin` in one is ignored and the record reads as imported.
+  const { origin: _ignored, ...withoutOrigin } = stored;
+  const record: Omit<CardRecord, "upgrade"> = format < 2 ? withoutOrigin : stored;
   if (record.id !== id || (record.kind !== "card" && record.kind !== "lorebook") || !isObject(record.card) || !isObject(record.summary)) {
     throw new Error("card.json has the wrong shape.");
   }
-  // Format 1 records have no origin: they read as imported. Only an imported record has (and needs) an original.
+  // Only an imported record has (and needs) an original.
   if (record.origin !== undefined && !ORIGINS.has(record.origin)) throw new Error(`card.json has an unknown origin ${JSON.stringify(record.origin)}.`);
   const ex = record.extractedFrom as unknown;
   if (ex !== undefined && (!isObject(ex) || typeof ex.id !== "string" || typeof ex.name !== "string")) throw new Error("card.json has an extractedFrom that isn't an id and a name.");
+  if (ex !== undefined && originOf(record) !== "extracted") throw new Error("card.json has an extractedFrom, but the card wasn't extracted.");
   const imported = originOf(record) === "imported";
   if (!imported && cardFile.original !== undefined) throw new Error("card.json has an original, but the card was made in the editor.");
   const original = imported ? readOriginal(files, dir, cardFile.original) : undefined;
@@ -218,7 +222,7 @@ export function readBackup(bytes: Uint8Array): { manifest: BackupManifest; cards
   const ids = manifest.cards as string[];
   const cards = ids.map((id): BackupCard => {
     try {
-      return { ok: true, card: readCard(files, id) };
+      return { ok: true, card: readCard(files, id, manifest.format as number) };
     } catch (e) {
       return { ok: false, id, fileName: `cards/${id}`, reason: e instanceof Error ? e.message : String(e) };
     }
diff --git a/packages/workspace/src/history.ts b/packages/workspace/src/history.ts
index f01e9a4..f9bbadd 100644
--- a/packages/workspace/src/history.ts
+++ b/packages/workspace/src/history.ts
@@ -155,6 +155,9 @@ export class History {
     if (i < 0 || this.#undo.length - 1 - i !== inverses.length) throw new Error("That step is no longer in the undo history.");
     const removed = this.#undo.splice(i);
     for (const gone of removed) this.#bytes -= gone.bytes;
+    // The redo step shares a picture buffer with the step before it just as push() counts it: once.
+    const before = this.#undo[this.#undo.length - 1]?.entry.image?.after;
+    const sharedWithBefore = before !== undefined && entry.image?.before === before ? before.byteLength : 0;
     entry.inverse = undoneInverse;
     for (const [k, gone] of removed.slice(1).entries()) {
       gone.entry.inverse = inverses[k]!;
@@ -165,7 +168,7 @@ export class History {
       this.#undo.push(gone);
       this.#bytes += gone.bytes;
     }
-    const bytes = entryBytes(entry);
+    const bytes = entryBytes(entry) - sharedWithBefore;
     this.#redo.push({ entry, bytes });
     this.#bytes += bytes;
   }
diff --git a/packages/workspace/src/workspace.ts b/packages/workspace/src/workspace.ts
index 8d689a6..1f3e6d3 100644
--- a/packages/workspace/src/workspace.ts
+++ b/packages/workspace/src/workspace.ts
@@ -29,7 +29,9 @@ export type WorkspaceEvent =
   | { type: "listChanged" }
   | { type: "cardChanged"; id: CardId }
   | { type: "saveState"; id: CardId; state: SaveState }
-  | { type: "storageMode"; mode: StorageMode };
+  | { type: "storageMode"; mode: StorageMode }
+  /** Something the person asked for was skipped on purpose (an undo that would have undone another undo's step). */
+  | { type: "notice"; id: CardId; message: string };
 
 export interface WorkspaceOptions {
   store?: Store;
@@ -223,12 +225,12 @@ export class Workspace {
 
   /** The imported file; undefined when it is missing. Throws NoOriginalError for a card made in the editor. */
   async original(id: CardId): Promise<OriginalRecord | undefined> {
-    this.#hasOriginal(id);
+    this.#requireOriginal(id);
     return this.#store.getOriginal(id);
   }
 
   /** Throws NoOriginalError when card `id` was made in the editor (its open record or list row says so). */
-  #hasOriginal(id: CardId): void {
+  #requireOriginal(id: CardId): void {
     const origin = this.#originOfId(id);
     if (origin !== undefined && origin !== "imported") throw new NoOriginalError();
   }
@@ -479,7 +481,9 @@ export class Workspace {
     this.#used.set(history, ++this.#tick);
     const claimed = this.#claimed.get(id) ?? new Set<HistoryEntry>();
     const target = history.newestUnclaimed(claimed);
-    // With nothing to undo it still goes through the queue (a removal or reload meanwhile refuses it as before).
+    // With nothing to undo and no operation queued there is nothing to wait for. With one queued it still goes
+    // through the queue (a removal or reload meanwhile refuses it as before).
+    if (!target && (this.#busy.get(id) ?? 0) === 0) return false;
     if (target) {
       claimed.add(target);
       this.#claimed.set(id, claimed);
@@ -498,6 +502,13 @@ export class Workspace {
     // Gone meanwhile (dropped from the budget, or the history was cleared): nothing left to undo.
     if (!above) return false;
     if (above.length > 0 && !(target.image && above.some((e) => e.image))) return this.#undoBeneath(id, w, target, above);
+    // Both this step and a newer one replace the picture, so they can't be reordered and the newest would be undone.
+    // If another pending undo claimed that one, it is theirs: do nothing and say so.
+    const newest = w.history.last;
+    if (newest !== undefined && newest !== target && this.#claimed.get(id)?.has(newest)) {
+      this.#events.emit({ type: "notice", id, message: "Undo skipped: the newest change is being undone by another undo." });
+      return false;
+    }
     const entry = w.history.undo();
     if (!entry) return false;
     if (entry.image) {
@@ -910,7 +921,7 @@ export class Workspace {
   }
 
   async #original(id: CardId): Promise<OriginalRecord> {
-    this.#hasOriginal(id);
+    this.#requireOriginal(id);
     const original = await this.#store.getOriginal(id);
     if (!original) throw new Error(`There is no original for card ${id}.`);
     return original;
@@ -1046,8 +1057,9 @@ export class Workspace {
     const cards: StoredCard[] = [];
     for (const s of await this.summaries()) {
       const w = await this.#working(s.id);
-      const original = w && originOf(w.record) === "imported" ? await this.#store.getOriginal(s.id) : undefined;
-      if (!w || (!original && originOf(w.record) === "imported")) throw new Error(`Card ${s.id} is missing its ${w ? "original" : "record"}; the backup was not made.`);
+      const origin = w && originOf(w.record);
+      const original = origin === "imported" ? await this.#store.getOriginal(s.id) : undefined;
+      if (!w || (!original && origin === "imported")) throw new Error(`Card ${s.id} is missing its ${w ? "original" : "record"}; the backup was not made.`);
       cards.push({ record: w.record, ...(original ? { original } : {}), binaries: await this.#store.getBinaries(s.id) });
     }
     const now = this.#now();
```

- [ ] **Step 4: Run the workspace tests green.**

Run: `pnpm build && npx vitest run packages/workspace`
Expected: PASS, 320 tests.

- [ ] **Step 5: Whole suite.**

Run: `pnpm typecheck && pnpm test`
Expected: no type errors; all test files pass.

- [ ] **Step 6: Commit.**

```bash
git add -A && git commit -m "Workspace backlog: requireOriginal, restore origin rules, undo claims, redo byte accounting, tests"
```

---

### Task 4: Web backlog (§4.3 items 1 to 6)

**Goal:** Clear the web review minors: the export dialog, validation timeouts, apply-decisions `busy`, Scripts keys, the PWA install cache, the picture dialog's focus and refresh, folder-import progress and Cancel, and the missing tests.

**Files:**
- Modify: `apps/web/src/export/ExportDialog.tsx`, `apps/web/src/editor/lorebook/book.ts`, `apps/web/src/editor/lorebook/ExtractLorebook.tsx`
- Modify: `apps/web/src/validate/client.ts`, `apps/web/src/panels/ApplyDecisions.tsx`, `apps/web/src/editor/ScriptsTab.tsx`, `apps/web/src/editor/scriptKeys.ts`
- Modify: `apps/web/src/sw/sw.ts`
- Modify: `apps/web/src/picture/PictureDialog.tsx`, `apps/web/src/list/CardList.tsx`, `apps/web/src/editor/AssetsTab.tsx`
- Modify: `apps/web/src/list/ImportZone.tsx`, `apps/web/src/list/drop-entries.ts`
- Test: `apps/web/test/ExportDialog.test.tsx`, `authoring.test.tsx`, `validate-worker.test.ts`, `decisions-import.test.tsx`, `editor-fixups.test.tsx`, `precache.test.ts`, `picture.test.tsx`, `folder-import.test.tsx`, `sort.test.tsx` (all under `apps/web/test/`)

**Acceptance Criteria:**
- [ ] Export stays disabled until the embedded-icon check for the chosen cards has finished, and the check runs again when a chosen card is edited (a removed main icon turns a chosen PNG into the JSON fallback with the "Add a main picture" hint).
- [ ] A failed `workspace.reload()` in a read-only tab is not remembered: the next option change asks again; a successful one is still asked once.
- [ ] The Extract button's reason comes from `EXTRACT_BLOCKER_MESSAGE` (equal to `ExtractError`'s messages), not from a new `ExtractError` each render.
- [ ] Requests queued behind a hung validation Worker share one 30 s deadline at its replacement and fail together with "Validation timed out." if it hangs too; a request answered by the replacement ends the deadline.
- [ ] Apply decisions clears `busy` in a `finally`; Scripts pane keys come from the pure `rekey()` through state, with no ref written while rendering.
- [ ] A service worker install whose cache writes fail deletes the `ccedit-<hash>` cache it created, and leaves one that already existed.
- [ ] The picture dialog returns focus to the button whose click opened it (even where clicks don't focus), else to that card's row found by id, and re-reads the bytes when the card's `imageRev` changes while open.
- [ ] A dropped folder shows "Reading the folder… N files" with a Cancel button while it is walked; Cancel stops the walk, imports nothing and says "Cancelled while reading the folder. Nothing was imported."
- [ ] New tests: PNG-forced fallback, embedded-icon PNG export, Book-name typing flushed before Extract, Problems and Source form sort, per-import clock in `sort.test.tsx`, `vi.spyOn(URL, …)` in `picture.test.tsx`.

**Verify:**
- `pnpm typecheck` -> no errors
- `pnpm test` -> all pass (2023 passed, 8 skipped in the writer's clone; the 8 skips are old)
- `pnpm build:web && pnpm build:offline` -> both build
- `CI=1 npx playwright test` -> 80 passed, 4 skipped (the PWA specs on the projects that skip them)

**Steps:** six sub-steps, each test-first with its own commit. Each diff applies to master `15f4b37` plus the sub-steps before it.

#### 4a: Export dialog and Extract messages (§4.3 item 1)

- [ ] **Step 4a.1: Write the tests.** Apply this diff to the test files:

```diff
diff --git a/apps/web/test/ExportDialog.test.tsx b/apps/web/test/ExportDialog.test.tsx
--- a/apps/web/test/ExportDialog.test.tsx
+++ b/apps/web/test/ExportDialog.test.tsx
@@ -1,13 +1,13 @@
 import { beforeEach, describe, expect, test, vi } from "vitest";
 import { screen, waitFor, within } from "@testing-library/react";
 import userEvent from "@testing-library/user-event";
-import { liftFile, validate } from "@ccedit/core";
+import { liftFile, validate, writeChunks } from "@ccedit/core";
 import type { CardId } from "@ccedit/workspace";
 import { download } from "../src/download.ts";
 import { ExportDialog } from "../src/export/ExportDialog.tsx";
 import { useState } from "react";
 import { CharacterTab } from "../src/editor/CharacterTab.tsx";
-import { importCard, openWorkspace, renderWithWorkspace, typeCode } from "./helpers.tsx";
+import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode } from "./helpers.tsx";
 
 vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));
 
@@ -229,4 +229,99 @@ describe("ExportDialog", () => {
     const changes = await within(dialog).findByRole("region", { name: "Changes for Minimal" });
     expect(within(changes).getByText("embeded://assets/emotion/images/smile.png").closest("li")!.textContent).toMatch(/^Loss/);
   });
+
+  /** A 1x1 PNG, so an embedded main icon is a picture the PNG writer takes. */
+  const tinyPng = (): Uint8Array => {
+    const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
+    const raw = [0, 255, 0, 0, 255];
+    let s1 = 1;
+    let s2 = 0;
+    for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
+    const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
+    return writeChunks([
+      { type: "IHDR", data: new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]) },
+      { type: "IDAT", data: idat },
+      { type: "IEND", data: new Uint8Array() },
+    ]);
+  };
+
+  test("a card with an embedded PNG main icon (no stored picture) exports as PNG", async () => {
+    const user = userEvent.setup();
+    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
+    await ws.addAsset(ids[0]!, { name: "main.png", bytes: tinyPng(), type: "icon" });
+    await ws.flush();
+    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
+    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
+    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
+    await user.click(within(dialog).getByLabelText("PNG"));
+    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
+    await user.click(within(dialog).getByRole("button", { name: "Export" }));
+    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
+    const [name, bytes, type] = vi.mocked(download).mock.calls[0]!;
+    expect(name).toMatch(/\.png$/);
+    expect(type).toBe("image/png");
+    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
+    expect(liftFile(bytes, name).doc.data).toMatchObject({ name: "Minimal" });
+  });
+
+  test("PNG chosen, then the picture goes away: the dialog falls back to JSON and says why", async () => {
+    const user = userEvent.setup();
+    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
+    await ws.addAsset(ids[0]!, { name: "main.png", bytes: tinyPng(), type: "icon" });
+    await ws.flush();
+    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
+    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
+    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
+    await user.click(within(dialog).getByLabelText("PNG"));
+    expect(within(dialog).getByLabelText("PNG")).toHaveProperty("checked", true);
+    await ws.removeAsset(ids[0]!, (((await ws.card(ids[0]!))!.card.data as { assets: unknown[] }).assets.length) - 1);
+    await within(dialog).findByText(/Add a main picture in Assets to export as PNG/);
+    expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", true);
+    expect(within(dialog).getByLabelText("JSON")).toHaveProperty("checked", true);
+    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
+    await user.click(within(dialog).getByRole("button", { name: "Export" }));
+    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
+    expect(vi.mocked(download).mock.calls[0]![0]).toMatch(/\.json$/);
+  });
+
+  test("Export stays disabled until the embedded-icon check has settled", async () => {
+    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
+    let release!: () => void;
+    const gate = new Promise<void>((r) => { release = r; });
+    const real = ws.card.bind(ws);
+    vi.spyOn(ws, "card").mockImplementation(async (id) => { await gate; return real(id); });
+    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
+    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
+    await within(dialog).findByText(/^1 card: Minimal/);
+    // The preview has no reason to wait for the check; Export does.
+    await new Promise((r) => setTimeout(r, 50));
+    expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", true);
+    release();
+    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
+  });
+
+  test("a failed reload in a read-only tab is tried again at the next change, not kept for the dialog's life", async () => {
+    const user = userEvent.setup();
+    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
+    function Opener() {
+      const [open, setOpen] = useState(false);
+      return <><button type="button" onClick={() => setOpen(true)}>Open export</button><ExportDialog ids={ids} open={open} onOpenChange={setOpen} /></>;
+    }
+    await renderReadOnly(ws, <Opener />);
+    // The tab's own reloads are done: count only what the dialog asks for.
+    await new Promise((r) => setTimeout(r, 100));
+    const reload = vi.spyOn(ws, "reload").mockRejectedValueOnce(new Error("storage busy"));
+    await user.click(screen.getByRole("button", { name: "Open export" }));
+    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
+    await within(dialog).findByText(/^1 card: Minimal/);
+    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
+    await user.click(within(dialog).getByLabelText(/provenance/));
+    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
+    // The second one worked: a third toggle does not reload again.
+    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
+    await user.click(within(dialog).getByLabelText(/provenance/));
+    await new Promise((r) => setTimeout(r, 50));
+    expect(reload).toHaveBeenCalledTimes(2);
+  });
+
 });
diff --git a/apps/web/test/authoring.test.tsx b/apps/web/test/authoring.test.tsx
--- a/apps/web/test/authoring.test.tsx
+++ b/apps/web/test/authoring.test.tsx
@@ -1,12 +1,13 @@
 import { beforeEach, describe, expect, test, vi } from "vitest";
 import { useEffect, type ReactNode } from "react";
-import { render, screen, waitFor, within } from "@testing-library/react";
+import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
 import userEvent from "@testing-library/user-event";
 import { liftFile, validate, type JsonObject } from "@ccedit/core";
-import type { CardId, Workspace } from "@ccedit/workspace";
+import { ExtractError, type CardId, type Workspace } from "@ccedit/workspace";
 import { App } from "../src/App.tsx";
 import { download } from "../src/download.ts";
 import { EditorTabs } from "../src/editor/EditorTabs.tsx";
+import { EXTRACT_BLOCKER_MESSAGE } from "../src/editor/lorebook/book.ts";
 import { LorebookTab } from "../src/editor/lorebook/LorebookTab.tsx";
 import { ExportDialog } from "../src/export/ExportDialog.tsx";
 import { CardList } from "../src/list/CardList.tsx";
@@ -85,6 +86,12 @@ describe("New menu", () => {
   });
 });
 
+describe("the Extract blockers' sentences", () => {
+  test("a static map says what workspace ExtractError says", () => {
+    for (const reason of ["no-book", "no-entries"] as const) expect(EXTRACT_BLOCKER_MESSAGE[reason]).toBe(new ExtractError(reason).message);
+  });
+});
+
 describe("Extract as standalone lorebook", () => {
   test("copies the card's book as a new lorebook, badged \"extracted\", opened on its Lorebook tab; the card is unchanged", async () => {
     const { workspace, user } = await app();
@@ -105,6 +112,19 @@ describe("Extract as standalone lorebook", () => {
     expect(workspace.canUndo(source)).toBe(false);
   });
 
+  test("a book name still being typed is committed before Extract copies the book", async () => {
+    const workspace = await openWorkspace();
+    const id = await importCard(workspace, v2Card(), "aria.json");
+    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
+    const name = await screen.findByRole<HTMLInputElement>("textbox", { name: "Book name" });
+    fireEvent.change(name, { target: { value: "Typed just now" } });
+    // fireEvent.click moves no focus, so the field is not blurred: only the flush before Extract can commit it.
+    fireEvent.click(screen.getByRole("button", { name: "Extract as standalone lorebook" }));
+    await waitFor(async () => expect((await workspace.summaries()).some((s) => s.origin === "extracted")).toBe(true));
+    const book = (await workspace.summaries()).find((s) => s.origin === "extracted")!;
+    expect(book.name).toBe("Typed just now");
+  });
+
   test("disabled with the reason when the card has no book, or a book without entries", async () => {
     const workspace = await openWorkspace();
     const none = await importCard(workspace, v4Card({ name: "Bookless" }), "none.json");
```

- [ ] **Step 4a.2: Run them red.** `pnpm vitest run apps/web/test/ExportDialog.test.tsx apps/web/test/authoring.test.tsx` -> 4 failed: "Export stays disabled until the embedded-icon check has settled" (Export is enabled), "PNG chosen, then the picture goes away…" (no "Add a main picture" text: the icon check was keyed on ids only), "a failed reload in a read-only tab is tried again…" (reload called once, not twice), and "a static map says what workspace ExtractError says" (`EXTRACT_BLOCKER_MESSAGE` is undefined). The "embedded PNG main icon exports as PNG" test and the "a book name still being typed is committed before Extract" test already pass: they pin today's behaviour (§4.3 items 1 and 6).

- [ ] **Step 4a.3: Implement.** Apply this diff:

```diff
diff --git a/apps/web/src/editor/lorebook/ExtractLorebook.tsx b/apps/web/src/editor/lorebook/ExtractLorebook.tsx
--- a/apps/web/src/editor/lorebook/ExtractLorebook.tsx
+++ b/apps/web/src/editor/lorebook/ExtractLorebook.tsx
@@ -1,9 +1,9 @@
 import { useId } from "react";
 import type { JsonObject } from "@ccedit/core";
-import { ExtractError, type CardId } from "@ccedit/workspace";
+import type { CardId } from "@ccedit/workspace";
 import { useRun } from "../../panels/useRun.ts";
 import { useLock, useSelection, useWorkspace } from "../../state/WorkspaceContext.tsx";
-import { extractBlocker } from "./book.ts";
+import { EXTRACT_BLOCKER_MESSAGE, extractBlocker } from "./book.ts";
 
 /** Phase 4 §2.3: copy the card's lorebook into a new standalone lorebook (the card is not changed), then open it on
  * its Lorebook tab. Disabled, with the reason, when there is no book or the book has no entries. */
@@ -24,7 +24,7 @@ export function ExtractLorebook({ id, card }: { id: CardId; card: JsonObject })
       <div className="field-row">
         <button type="button" disabled={readOnly || blocker !== undefined} aria-describedby={blocker ? reasonId : undefined}
           onClick={() => void extract()}>Extract as standalone lorebook</button>
-        {blocker && <span id={reasonId} className="hint">{new ExtractError(blocker).message}</span>}
+        {blocker && <span id={reasonId} className="hint">{EXTRACT_BLOCKER_MESSAGE[blocker]}</span>}
       </div>
       {error && <p role="alert">{error}</p>}
     </div>
diff --git a/apps/web/src/editor/lorebook/book.ts b/apps/web/src/editor/lorebook/book.ts
--- a/apps/web/src/editor/lorebook/book.ts
+++ b/apps/web/src/editor/lorebook/book.ts
@@ -13,6 +13,12 @@ export function bookOf(card: JsonObject, kind: "card" | "lorebook"): JsonObject
   return isObject(data.character_book) ? data.character_book : undefined;
 }
 
+/** The sentence for each blocker: the same text as workspace ExtractError's message (a test pins that). */
+export const EXTRACT_BLOCKER_MESSAGE: Record<"no-book" | "no-entries", string> = {
+  "no-book": "This card has no lorebook to extract.",
+  "no-entries": "This card's lorebook has no entries to extract.",
+};
+
 /** Why a card's lorebook can't be extracted (workspace extractLorebook's ExtractError reasons), or undefined. */
 export function extractBlocker(card: JsonObject): "no-book" | "no-entries" | undefined {
   const book = bookOf(card, "card");
diff --git a/apps/web/src/export/ExportDialog.tsx b/apps/web/src/export/ExportDialog.tsx
--- a/apps/web/src/export/ExportDialog.tsx
+++ b/apps/web/src/export/ExportDialog.tsx
@@ -39,6 +39,8 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
   const [previews, setPreviews] = useState<Preview[] | null>(null);
   /** Cards (of those without a stored picture) whose main icon is an embedded file the PNG writer can take. */
   const [embeddedIcon, setEmbeddedIcon] = useState<ReadonlySet<CardId>>(new Set());
+  /** The `iconKey` the embedded-icon check last finished for: Export waits until it matches the current one. */
+  const [iconsSettledFor, setIconsSettledFor] = useState<string | null>(null);
   const pngReasonId = useId();
   /** A read-only tab re-reads the store once each time the dialog opens (or the tab turns read-only), not on every
    * option toggled (§3.2.3). */
@@ -69,23 +71,31 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
   const withErrors = chosen.filter((s) => s.errors > 0);
   const chosenKey = chosen.map((s) => `${s.id}:${s.updatedAt}`).join(",");
 
-  const pictureKey = chosen.filter((s) => s.kind === "card" && !s.hasImage).map((s) => s.id).join(",");
+  // The cards (of those without a stored picture) whose embedded main icon is checked, by id and last edit, so an
+  // edit that adds or removes the icon is checked again.
+  const iconKey = chosen.filter((s) => s.kind === "card" && !s.hasImage).map((s) => `${s.id} ${s.updatedAt}`).join(",");
   useEffect(() => {
-    if (!open || pictureKey === "") {
+    if (!open || iconKey === "") {
       setEmbeddedIcon(new Set());
+      setIconsSettledFor(iconKey);
       return;
     }
     let live = true;
     void (async () => {
       const found = new Set<CardId>();
-      for (const id of pictureKey.split(",")) {
+      for (const entry of iconKey.split(",")) {
+        const id = entry.slice(0, entry.indexOf(" "));
         const record = await workspace.card(id).catch(() => undefined);
         if (record && hasEmbeddedMainIcon(record.card)) found.add(id);
       }
-      if (live) setEmbeddedIcon(found);
+      if (live) {
+        setEmbeddedIcon(found);
+        setIconsSettledFor(iconKey);
+      }
     })();
     return () => { live = false; };
-  }, [open, pictureKey, workspace]);
+  }, [open, iconKey, workspace]);
+  const iconsSettled = iconsSettledFor === iconKey;
 
   const pickFormat = (f: OutputFormat) => {
     setFormat(f);
@@ -103,8 +113,16 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
     setPreviews(null);
     void (async () => {
       try {
-        if (lockState === "read-only") await (reloaded.current ??= workspace.reload());
-        else await flush();
+        if (lockState === "read-only") {
+          const reload = (reloaded.current ??= workspace.reload());
+          try {
+            await reload;
+          } catch (e) {
+            // A failed reload is not kept: the next change of option tries again.
+            if (reloaded.current === reload) reloaded.current = null;
+            throw e;
+          }
+        } else await flush();
       } catch {
         /* the export itself reports a failed commit */
       }
@@ -257,7 +275,7 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
           )}
           {error && <p role="alert">{error}</p>}
           <div className="dialog-actions">
-            <button type="button" onClick={() => void run()} disabled={busy || chosen.length === 0 || previews === null}>Export</button>
+            <button type="button" onClick={() => void run()} disabled={busy || chosen.length === 0 || previews === null || !iconsSettled}>Export</button>
             <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
           </div>
         </Dialog.Content>
```

- [ ] **Step 4a.4: Run them green.** `pnpm vitest run apps/web/test/ExportDialog.test.tsx apps/web/test/authoring.test.tsx` -> 36 passed

- [ ] **Step 4a.5: Commit.** `git add -A && git commit -m "Web: export dialog waits for the embedded-icon check, retries a failed reload, static Extract messages"`

#### 4b: Validation timeouts, apply-decisions busy, Scripts keys (§4.3 item 2)

- [ ] **Step 4b.1: Write the tests.** Apply this diff to the test files:

```diff
diff --git a/apps/web/test/decisions-import.test.tsx b/apps/web/test/decisions-import.test.tsx
--- a/apps/web/test/decisions-import.test.tsx
+++ b/apps/web/test/decisions-import.test.tsx
@@ -92,6 +92,21 @@ describe("Apply decisions file (§3.5)", () => {
     expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 1 decision to 1 card; 0 didn't match. Couldn't change 1 card(s): Bob.");
   });
 
+  test("an apply that fails leaves the dialog usable: the reason is shown and Apply works again", async () => {
+    const { workspace, aria, user } = await setup();
+    const file = await rejectFile(workspace, aria);
+    const dialog = await openDialog(user);
+    await user.upload(within(dialog).getByLabelText("Decisions file"), file);
+    const apply = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Apply" });
+    vi.spyOn(workspace, "applyDecisionsFile").mockRejectedValueOnce(new Error("The disk is full."));
+    await user.click(apply);
+    expect((await within(dialog).findByRole("alert")).textContent).toBe("The disk is full.");
+    expect(apply.disabled).toBe(false);
+    await user.click(apply);
+    expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 1 decision to 1 card; 0 didn't match.");
+    expect(within(dialog).queryByRole("alert")).toBeNull();
+  });
+
   test("Apply is disabled until a file is chosen", async () => {
     const { user } = await setup();
     const dialog = await openDialog(user);
diff --git a/apps/web/test/editor-fixups.test.tsx b/apps/web/test/editor-fixups.test.tsx
--- a/apps/web/test/editor-fixups.test.tsx
+++ b/apps/web/test/editor-fixups.test.tsx
@@ -4,7 +4,7 @@ import userEvent from "@testing-library/user-event";
 import { getAt, type Json } from "@ccedit/core";
 import { MemoryStore, Workspace, type CardId, type CardRecord } from "@ccedit/workspace";
 import { ScriptsTab } from "../src/editor/ScriptsTab.tsx";
-import { carryKeys } from "../src/editor/scriptKeys.ts";
+import { carryKeys, rekey, type Keyed } from "../src/editor/scriptKeys.ts";
 import { ExportDialog } from "../src/export/ExportDialog.tsx";
 import { PatternTester, PatternTesterContext } from "../src/scripts/PatternTester.tsx";
 import type { PatternTester as Tester } from "../src/scripts/testPattern.ts";
@@ -14,6 +14,17 @@ const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undef
 const script = (name: string) => ({ name, find: "/a/g", replace: "b", targets: ["ai_output"], mode: "display" });
 
 describe("script panes keep their state with the script (§3.2.1)", () => {
+  test("rekey: a pure step from the last keys to the new texts; an unchanged list is the same object; new keys count on", () => {
+    const start: Keyed = Object.freeze({ texts: Object.freeze(["a", "b"]) as string[], keys: Object.freeze(["script-1", "script-2"]) as string[], next: 2 });
+    expect(rekey(start, ["a", "b"])).toBe(start);
+    const moved = rekey(start, ["b", "a", "c"]);
+    expect(moved).toEqual({ texts: ["b", "a", "c"], keys: ["script-2", "script-1", "script-3"], next: 3 });
+    // Nothing of the input is written, and asking again gives the same answer.
+    expect(start).toEqual({ texts: ["a", "b"], keys: ["script-1", "script-2"], next: 2 });
+    expect(rekey(start, ["b", "a", "c"])).toEqual(moved);
+    expect(rekey(moved, ["b"])).toEqual({ texts: ["b"], keys: ["script-2"], next: 3 });
+  });
+
   test("carryKeys: equal items keep their keys wherever they move; an item edited in place keeps its position's key", () => {
     let n = 0;
     const fresh = () => `k${++n}`;
diff --git a/apps/web/test/validate-worker.test.ts b/apps/web/test/validate-worker.test.ts
--- a/apps/web/test/validate-worker.test.ts
+++ b/apps/web/test/validate-worker.test.ts
@@ -152,4 +152,68 @@ describe("the client", () => {
       vi.useRealTimers();
     }
   });
+  test("timeouts do not chain: requests queued behind a hung Worker share one deadline at its replacement, and fail together if that hangs too", async () => {
+    vi.useFakeTimers();
+    try {
+      const workers: ChannelWorker[] = [];
+      const validator = workerValidator(() => {
+        const w = new ChannelWorker();
+        if (workers.length < 2) w.postMessage = () => {}; // the first two hang
+        workers.push(w);
+        return w;
+      });
+      const doc = lifted("v3-minimal.json").doc;
+      const first = expect(validator.validate(busy(), "card", [])).rejects.toThrow("Validation timed out.");
+      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
+      const second = validator.validate(doc, "card", []);
+      const third = validator.validate(doc, "card", []);
+      const settled: string[] = [];
+      const note = (name: string, p: Promise<unknown>) => p.then(() => settled.push(`${name} ok`), () => settled.push(`${name} failed`));
+      void note("second", second);
+      void note("third", third);
+      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2); // the first one times out; the others move to Worker 2
+      await first;
+      expect(workers).toHaveLength(2);
+      expect(settled).toEqual([]);
+      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
+      expect(settled).toEqual([]);
+      await vi.advanceTimersByTimeAsync(1); // one deadline for both, 30 s after the replacement started
+      expect(settled.sort()).toEqual(["second failed", "third failed"]);
+      expect(workers).toHaveLength(2);
+      expect(workers[1]!.terminated).toBe(true);
+      vi.useRealTimers();
+      await expect(validator.validate(doc, "card", [])).resolves.toEqual(validate(doc, "card"));
+      expect(workers).toHaveLength(3);
+    } finally {
+      vi.useRealTimers();
+    }
+  });
+  test("a request answered by the replacement Worker ends the shared deadline", async () => {
+    vi.useFakeTimers();
+    try {
+      const workers: ChannelWorker[] = [];
+      const validator = workerValidator(() => {
+        const w = new ChannelWorker();
+        if (workers.length === 0) w.postMessage = () => {};
+        workers.push(w);
+        return w;
+      });
+      const doc = lifted("v3-minimal.json").doc;
+      const first = expect(validator.validate(busy(), "card", [])).rejects.toThrow("Validation timed out.");
+      const second = validator.validate(doc, "card", []);
+      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
+      await first;
+      vi.useRealTimers();
+      await expect(second).resolves.toEqual(validate(doc, "card"));
+      vi.useFakeTimers();
+      // Nothing is left waiting, so a later request on the same Worker is not cut off by the old deadline.
+      const later = validator.validate(doc, "card", []);
+      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
+      vi.useRealTimers();
+      await expect(later).resolves.toEqual(validate(doc, "card"));
+      expect(workers).toHaveLength(2);
+    } finally {
+      vi.useRealTimers();
+    }
+  });
 });
```

- [ ] **Step 4b.2: Run them red.** `pnpm vitest run apps/web/test/validate-worker.test.ts apps/web/test/decisions-import.test.tsx apps/web/test/editor-fixups.test.tsx` -> 2 failed: "timeouts do not chain…" (`expected ['second failed'] to deeply equal ['second failed','third failed']`: the second queued request fails a full timeout after the first) and "rekey: a pure step…" (`rekey is not a function`). The second new validate-worker test ("a request answered by the replacement Worker ends the shared deadline") and the decisions-import test ("an apply that fails leaves the dialog usable") pass before the change: `useRun` already catches every failure, so `busy` could not stick today; they pin that, and the `finally` is defence for a `run` that ever rejects.

- [ ] **Step 4b.3: Implement.** Apply this diff:

```diff
diff --git a/apps/web/src/editor/ScriptsTab.tsx b/apps/web/src/editor/ScriptsTab.tsx
--- a/apps/web/src/editor/ScriptsTab.tsx
+++ b/apps/web/src/editor/ScriptsTab.tsx
@@ -1,4 +1,4 @@
-import { useId, useRef, useState } from "react";
+import { useId, useState } from "react";
 import { canonicalJson, dictOf, getAt, isObject, languageTag, listed, patternProblem, pointer, splitPattern, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
 import type { CardId } from "@ccedit/workspace";
 import { PatternTester } from "../scripts/PatternTester.tsx";
@@ -6,7 +6,7 @@ import { useRun } from "../panels/useRun.ts";
 import { useCard, useLock } from "../state/WorkspaceContext.tsx";
 import { ChipInput, NumberInput, SelectInput, TextInput } from "./fields.tsx";
 import { useFreshEdit } from "./useFreshEdit.ts";
-import { carryKeys } from "./scriptKeys.ts";
+import { rekey, type Keyed } from "./scriptKeys.ts";
 
 const SCRIPTS = pointer("data", "scripts");
 /** V4 §11.2. */
@@ -167,16 +167,15 @@ export function ScriptsTab({ id }: { id: CardId }) {
   const { readOnly } = useLock();
   const { error, run } = useRun();
   const commit = useFreshEdit(id);
-  const keyed = useRef<{ texts: string[]; keys: string[]; next: number }>({ texts: [], keys: [], next: 0 });
+  const [keyed, setKeyed] = useState<Keyed>({ texts: [], keys: [], next: 0 });
   if (!record) return <p role="status">Loading…</p>;
   const scripts = scriptsOf(record.card);
   // Each pane is keyed by its script, not its position, so its open Test panel and sample text move with it (§3.2.1).
   const texts = scripts.map((s) => canonicalJson(s));
-  const k = keyed.current;
-  if (texts.length !== k.texts.length || texts.some((t, i) => t !== k.texts[i])) {
-    keyed.current = { texts, keys: carryKeys(k.texts, k.keys, texts, () => `script-${++k.next}`), next: k.next };
-  }
-  const keys = keyed.current.keys;
+  // Derived from the last keys while rendering, through state (not a ref written in render): React re-renders at once.
+  const now = rekey(keyed, texts);
+  if (now !== keyed) setKeyed(now);
+  const keys = now.keys;
   const add = () => run(() => commit((card) => listOps([...scriptsOf(card), newScript()]), "Add script"));
   return (
     <div className="scripts-tab" data-path={SCRIPTS}>
diff --git a/apps/web/src/editor/scriptKeys.ts b/apps/web/src/editor/scriptKeys.ts
--- a/apps/web/src/editor/scriptKeys.ts
+++ b/apps/web/src/editor/scriptKeys.ts
@@ -20,3 +20,15 @@ export function carryKeys(before: readonly string[], keys: readonly string[], af
   });
   return out.map((k) => k ?? fresh());
 }
+
+/** The keys last given to a list, the texts they were for, and how many keys have been made. */
+export interface Keyed { texts: readonly string[]; keys: readonly string[]; next: number }
+
+/** `prev` for the new `texts`: the same object when nothing changed, else carryKeys' keys, fresh ones numbered on
+ * from `prev.next` as `script-N`. Pure (writes nothing), so it can run while rendering. */
+export function rekey(prev: Keyed, texts: readonly string[]): Keyed {
+  if (texts.length === prev.texts.length && texts.every((t, i) => t === prev.texts[i])) return prev;
+  let next = prev.next;
+  const keys = carryKeys(prev.texts, prev.keys, texts, () => `script-${++next}`);
+  return { texts, keys, next };
+}
diff --git a/apps/web/src/panels/ApplyDecisions.tsx b/apps/web/src/panels/ApplyDecisions.tsx
--- a/apps/web/src/panels/ApplyDecisions.tsx
+++ b/apps/web/src/panels/ApplyDecisions.tsx
@@ -49,16 +49,19 @@ export function ApplyDecisions({ cardId }: { cardId: CardId }) {
     const ids = scope === "card" ? [cardId] : (summaries ?? []).filter((s) => originOf(s) === "imported").map((s) => s.id);
     setBusy(true);
     setResult(null);
-    await run(async () => {
-      const bytes = new Uint8Array(await file.arrayBuffer());
-      try {
-        setResult(await workspace.applyDecisionsFile(ids, bytes));
-      } catch (e) {
-        if (e instanceof DecisionsFileError) throw new Error(`This decisions file can't be used: ${e.message}. Nothing was changed.`);
-        throw e;
-      }
-    });
-    setBusy(false);
+    try {
+      await run(async () => {
+        const bytes = new Uint8Array(await file.arrayBuffer());
+        try {
+          setResult(await workspace.applyDecisionsFile(ids, bytes));
+        } catch (e) {
+          if (e instanceof DecisionsFileError) throw new Error(`This decisions file can't be used: ${e.message}. Nothing was changed.`);
+          throw e;
+        }
+      });
+    } finally {
+      setBusy(false);
+    }
   };
 
   return (
diff --git a/apps/web/src/validate/client.ts b/apps/web/src/validate/client.ts
--- a/apps/web/src/validate/client.ts
+++ b/apps/web/src/validate/client.ts
@@ -22,12 +22,20 @@ export const REQUEST_TIMEOUT_MS = 30_000;
 /** Validation in a Worker (main §8). Requests are answered in any order, each by its `seq`. When the Worker fails,
  * the requests waiting on it are rejected and the next request starts a new one. A request that times out is
  * rejected on its own: its Worker is presumed hung and replaced, and the newer requests still waiting are sent to
- * the new Worker (phase 4 §3.2.4). */
+ * the new Worker (phase 4 §3.2.4) under one shared deadline: if the replacement hangs too they all fail together
+ * (phase 8 §4.3), instead of one more full timeout for each. */
 export function workerValidator(spawn: () => WorkerLike): Validator {
   let worker: WorkerLike | undefined;
   let seq = 0;
   const waiting = new Map<number, { request: ValidateRequest; resolve: (d: Diagnostic[]) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
+  /** The one deadline of a replacement Worker's first requests; undefined when there is none. */
+  let shared: ReturnType<typeof setTimeout> | undefined;
+  const endShared = () => {
+    if (shared !== undefined) clearTimeout(shared);
+    shared = undefined;
+  };
   const stop = (message: string) => {
+    endShared();
     for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error(message)); }
     waiting.clear();
     worker?.terminate();
@@ -42,6 +50,7 @@ export function workerValidator(spawn: () => WorkerLike): Validator {
       if (!p) return;
       waiting.delete(r.seq);
       clearTimeout(p.timer);
+      if (waiting.size === 0) endShared();
       if (r.ok) p.resolve(r.diagnostics);
       else p.reject(new Error(r.error));
     };
@@ -72,11 +81,12 @@ export function workerValidator(spawn: () => WorkerLike): Validator {
     w.reject(new Error("Validation timed out."));
     worker?.terminate();
     worker = undefined;
-    for (const [m, other] of [...waiting]) {
-      clearTimeout(other.timer);
-      other.timer = setTimeout(() => timedOut(m), REQUEST_TIMEOUT_MS);
-      send(m);
-    }
+    endShared();
+    if (waiting.size === 0) return;
+    // The requests behind it share one deadline at the new Worker; if it hangs too they fail together.
+    for (const other of waiting.values()) clearTimeout(other.timer);
+    shared = setTimeout(() => stop("Validation timed out."), REQUEST_TIMEOUT_MS);
+    for (const m of [...waiting.keys()]) send(m);
   };
   return {
     validate(doc, kind, pending) {
```

- [ ] **Step 4b.4: Run them green.** `pnpm vitest run apps/web/test/validate-worker.test.ts apps/web/test/decisions-import.test.tsx apps/web/test/editor-fixups.test.tsx apps/web/test/scripts.test.tsx` -> all pass (validate-worker 29, decisions-import 8, editor-fixups 9, scripts 10)

- [ ] **Step 4b.5: Commit.** `git add -A && git commit -m "Web: one shared deadline for queued validation requests, apply-decisions busy in finally, Scripts keys derived without a ref write"`

#### 4c: PWA install cache (§4.3 item 3)

- [ ] **Step 4c.1: Write the tests.** Apply this diff to the test files:

```diff
diff --git a/apps/web/test/precache.test.ts b/apps/web/test/precache.test.ts
--- a/apps/web/test/precache.test.ts
+++ b/apps/web/test/precache.test.ts
@@ -68,7 +68,12 @@ describe("listFiles and writeServiceWorker", () => {
 });
 
 /** Runs a written sw.js in a fake ServiceWorkerGlobalScope at https://ccedit.test/app/. */
-async function loadWorker(dir: string, respond: (r: Request) => Response | Promise<Response> = (r) => new Response(`body of ${r.url}`)) {
+async function loadWorker(
+  dir: string,
+  respond: (r: Request) => Response | Promise<Response> = (r) => new Response(`body of ${r.url}`),
+  /** Cache puts of these urls fail (a full disk, say). */
+  putFails: (url: string) => boolean = () => false,
+) {
   const code = readFileSync(join(dir, SW_FILE), "utf8");
   const listeners = new Map<string, (e: unknown) => void>();
   const stores = new Map<string, Map<string, Response>>();
@@ -78,10 +83,14 @@ async function loadWorker(dir: string, respond: (r: Request) => Response | Promi
       const store = stores.get(name) ?? new Map<string, Response>();
       stores.set(name, store);
       return {
-        put: async (url: string, response: Response) => { store.set(url, response); },
+        put: async (url: string, response: Response) => {
+          if (putFails(url)) throw new DOMException("quota", "QuotaExceededError");
+          store.set(url, response);
+        },
         match: async (url: string) => store.get(url)?.clone(),
       };
     },
+    has: async (name: string) => stores.has(name),
     keys: async () => [...stores.keys()],
     delete: async (name: string) => stores.delete(name),
   };
@@ -141,6 +150,22 @@ describe("the service worker", () => {
     await expect(sw.lifecycle("install")).rejects.toThrow(/404/);
     expect([...sw.stores.values()].every((s) => s.size === 0)).toBe(true);
   });
+  test("an install that fails while storing deletes the partial cache it made", async () => {
+    const dir = fakeDist();
+    const { files } = await writeServiceWorker(dir);
+    const sw = await loadWorker(dir, undefined, (url) => url.endsWith(files[1]!));
+    sw.stores.set("someone-else", new Map([["k", new Response("kept")]]));
+    await expect(sw.lifecycle("install")).rejects.toThrow(/quota/);
+    expect([...sw.stores.keys()]).toEqual(["someone-else"]);
+  });
+  test("…but a ccedit-<version> cache that was already there is left alone", async () => {
+    const dir = fakeDist();
+    const { version, files } = await writeServiceWorker(dir);
+    const sw = await loadWorker(dir, undefined, (url) => url.endsWith(files[1]!));
+    sw.stores.set(`ccedit-${version}`, new Map([["https://ccedit.test/app/index.html", new Response("complete")]]));
+    await expect(sw.lifecycle("install")).rejects.toThrow(/quota/);
+    expect([...sw.stores.keys()]).toEqual([`ccedit-${version}`]);
+  });
   test("activate deletes every other ccedit-* cache and nothing else", async () => {
     const dir = fakeDist();
     const { version } = await writeServiceWorker(dir);
```

- [ ] **Step 4c.2: Run them red.** `pnpm vitest run apps/web/test/precache.test.ts` -> 1 failed: "an install that fails while storing deletes the partial cache it made" (`expected ['someone-else', 'ccedit-<version>'] to deeply equal ['someone-else']`). The "…but a ccedit-<version> cache that was already there is left alone" test passes before and after.

- [ ] **Step 4c.3: Implement.** Apply this diff:

```diff
diff --git a/apps/web/src/sw/sw.ts b/apps/web/src/sw/sw.ts
--- a/apps/web/src/sw/sw.ts
+++ b/apps/web/src/sw/sw.ts
@@ -31,8 +31,16 @@ worker.addEventListener("install", (event) => {
   // Fetch everything first, store only if all of it arrived: all or nothing.
   event.waitUntil(
     Promise.all(PRECACHE.files.map(fetchListed)).then(async (entries) => {
+      // A cache this install made and could not fill (a full disk) is deleted, so no half-stored version is left
+      // behind; one that was already there is not this install's to delete.
+      const existed = await caches.has(CACHE);
       const cache = await caches.open(CACHE);
-      await Promise.all(entries.map(([url, response]) => cache.put(url, response)));
+      try {
+        await Promise.all(entries.map(([url, response]) => cache.put(url, response)));
+      } catch (e) {
+        if (!existed) await caches.delete(CACHE);
+        throw e;
+      }
     }),
   );
 });
```

- [ ] **Step 4c.4: Run them green.** `pnpm vitest run apps/web/test/precache.test.ts` -> 13 passed, 2 skipped (the two skips were already there)

- [ ] **Step 4c.5: Commit.** `git add -A && git commit -m "Web: a failed service worker install deletes the partial cache it made"`

#### 4d: Picture dialog focus return and refresh (§4.3 item 4, and `vi.spyOn(URL, …)` from item 6)

- [ ] **Step 4d.1: Write the tests.** Apply this diff to the test files:

```diff
diff --git a/apps/web/test/picture.test.tsx b/apps/web/test/picture.test.tsx
--- a/apps/web/test/picture.test.tsx
+++ b/apps/web/test/picture.test.tsx
@@ -1,22 +1,23 @@
-import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
+import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
 import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
 import userEvent from "@testing-library/user-event";
 import { textChunk, writeChunks } from "@ccedit/core";
+import { MemoryStore, Workspace } from "@ccedit/workspace";
 import { CardList } from "../src/list/CardList.tsx";
 import { AssetsTab } from "../src/editor/AssetsTab.tsx";
 import { PictureDialog, pictureType } from "../src/picture/PictureDialog.tsx";
 import { encode, importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";
 
-/** A 1×1 PNG (IDAT as a stored zlib block); `card` goes in a ccv3 chunk. */
-function png(card?: unknown): Uint8Array {
+/** A `width`×1 PNG (IDAT as a stored zlib block); `card` goes in a ccv3 chunk. */
+function png(card?: unknown, width = 1): Uint8Array {
   const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
-  const raw = [0, 255, 0, 0, 255];
+  const raw = [0, ...Array.from({ length: width }, () => [255, 0, 0, 255]).flat()];
   let s1 = 1;
   let s2 = 0;
   for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
   const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
   return writeChunks([
-    { type: "IHDR", data: new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]) },
+    { type: "IHDR", data: new Uint8Array([...u32(width), ...u32(1), 8, 6, 0, 0, 0]) },
     { type: "IDAT", data: idat },
     ...(card === undefined ? [] : [textChunk("ccv3", encode(card).toBase64())]),
     { type: "IEND", data: new Uint8Array() },
@@ -25,16 +26,21 @@ function png(card?: unknown): Uint8Array {
 
 let n = 0;
 let made: Blob[] = [];
+// jsdom has no object URLs: the two functions exist for this file (so they can be spied on), and are removed after it.
+beforeAll(() => {
+  for (const name of ["createObjectURL", "revokeObjectURL"]) Object.defineProperty(URL, name, { configurable: true, writable: true, value: () => "" });
+});
+afterAll(() => {
+  for (const name of ["createObjectURL", "revokeObjectURL"]) delete (URL as unknown as Record<string, unknown>)[name];
+});
 beforeEach(() => {
   made = [];
-  vi.stubGlobal("URL", Object.assign(globalThis.URL, {
-    createObjectURL: vi.fn((b: Blob) => { made.push(b); return `blob:pic-${++n}`; }),
-    revokeObjectURL: vi.fn(),
-  }));
+  vi.spyOn(URL, "createObjectURL").mockImplementation((b) => { made.push(b as Blob); return `blob:pic-${++n}`; });
+  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
 });
-afterEach(() => vi.unstubAllGlobals());
+afterEach(() => vi.restoreAllMocks());
 
-const revoked = () => (URL.revokeObjectURL as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
+const revoked = () => vi.mocked(URL.revokeObjectURL).mock.calls.map((c) => c[0]);
 const loaded = (img: HTMLElement, width: number, height: number) => {
   Object.defineProperty(img, "naturalWidth", { value: width });
   Object.defineProperty(img, "naturalHeight", { value: height });
@@ -128,6 +134,56 @@ describe("from the card list", () => {
     expect(screen.getByRole("button", { name: /^Pic/ }).getAttribute("aria-current")).toBeNull();
   });
 
+  test("focus returns to the button that was clicked even where a click does not focus it (Safari, Firefox on macOS)", async () => {
+    await listWithPicture();
+    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
+    // fireEvent.click moves no focus, as those browsers' clicks on a button don't: document.activeElement stays the body.
+    expect(document.activeElement).not.toBe(thumb);
+    fireEvent.click(thumb);
+    await screen.findByRole("dialog", { name: "Picture of Pic" });
+    await userEvent.setup().keyboard("{Escape}");
+    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
+    expect(document.activeElement).toBe(thumb);
+  });
+
+  test("when that row has been unmounted by closing time, focus goes to the same card's row", async () => {
+    await listWithPicture();
+    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
+    fireEvent.click(thumb);
+    await screen.findByRole("dialog", { name: "Picture of Pic" });
+    // The list re-renders its rows (a virtual row scrolled away and back): the clicked button is a new element.
+    const search = screen.getByRole("searchbox", { name: "Search name or creator", hidden: true });
+    fireEvent.change(search, { target: { value: "zzz" } });
+    await waitFor(() => expect(thumb.isConnected).toBe(false));
+    fireEvent.change(search, { target: { value: "" } });
+    await waitFor(() => expect(screen.getByRole("button", { name: "View the picture of Pic full size", hidden: true }).isConnected).toBe(true));
+    await userEvent.setup().keyboard("{Escape}");
+    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
+    expect(document.activeElement).toBe(screen.getByRole("button", { name: "View the picture of Pic full size" }));
+    expect(document.activeElement).not.toBe(thumb);
+  });
+
+  test("the bytes refresh when the card's picture changes while the dialog is open", async () => {
+    let id = 0;
+    const open = (name: string, width = 1) => png({ spec: "chara_card_v3", spec_version: "3.0", data: { name } }, width);
+    const workspace = await Workspace.open({ store: new MemoryStore(), uuid: () => `card-${++id}` });
+    await workspace.importFiles([{ name: "pic.png", bytes: open("Pic") }]);
+    const other = await Workspace.open({ store: new MemoryStore(), uuid: () => "card-1" });
+    await other.importFiles([{ name: "pic.png", bytes: open("Pic", 8) }]);
+    const { bytes: backup } = await other.backup();
+    await renderWithWorkspace(workspace, <CardList />);
+    fireEvent.click(await screen.findByRole("button", { name: "View the picture of Pic full size" }));
+    const dialog = await screen.findByRole("dialog", { name: "Picture of Pic" });
+    const before = (await within(dialog).findByRole("img", { name: "Picture of Pic" })).getAttribute("src");
+    const first = made.at(-1)!.size;
+    expect(first).toBe((await workspace.image("card-1"))!.length);
+    await workspace.restore(backup, async () => "replace");
+    const second = (await other.image("card-1"))!.length;
+    expect(second).not.toBe(first);
+    await waitFor(() => expect(made.at(-1)!.size).toBe(second));
+    await waitFor(() => expect(within(screen.getByRole("dialog", { name: "Picture of Pic" })).getByRole("img", { name: "Picture of Pic" }).getAttribute("src")).not.toBe(before));
+  });
+
   test("works in a read-only tab", async () => {
     await listWithPicture(true);
     await waitFor(() => expect(screen.getByRole("button", { name: "New" })).toHaveProperty("disabled", true));
```

- [ ] **Step 4d.2: Run them red.** `pnpm vitest run apps/web/test/picture.test.tsx apps/web/test/assets-tab.test.tsx` -> 3 failed: "focus returns to the button that was clicked even where a click does not focus it" and "when that row has been unmounted by closing time, focus goes to the same card's row" (both `expected <body> to be <button>`: focus went nowhere), and "the bytes refresh when the card's picture changes while the dialog is open" (`expected 'blob:pic-11' not to be 'blob:pic-11'`: the dialog kept the old bytes). The URL stub in the file's `beforeEach` is replaced by `vi.spyOn(URL, …)` in the same diff.

- [ ] **Step 4d.3: Implement.** Apply this diff:

```diff
diff --git a/apps/web/src/editor/AssetsTab.tsx b/apps/web/src/editor/AssetsTab.tsx
--- a/apps/web/src/editor/AssetsTab.tsx
+++ b/apps/web/src/editor/AssetsTab.tsx
@@ -152,6 +152,7 @@ function AssetRow({ id, index, count, asset, preview, main, readOnly, onNote }:
 }) {
   const workspace = useWorkspace();
   const [viewing, setViewing] = useState(false);
+  const [opener, setOpener] = useState<HTMLElement | null>(null);
   // The picture went away (an undo, a removed file): the dialog closes and does not reopen when it comes back.
   const hasBytes = preview?.bytes !== undefined;
   useEffect(() => { if (!hasBytes) setViewing(false); }, [hasBytes]);
@@ -188,12 +189,12 @@ function AssetRow({ id, index, count, asset, preview, main, readOnly, onNote }:
         {preview === undefined ? <span className="hint">{uri.startsWith("https://") || uri.startsWith("http://") ? "A file on the web (not loaded)" : "No preview"}</span>
           : preview.bytes === undefined ? <img src={preview.url} alt={text(asset.alt) || name} width={96} height={96} />
           : (
-            <button type="button" className="picture-open" aria-label={`View ${name} full size`} onClick={() => setViewing(true)}>
+            <button type="button" className="picture-open" aria-label={`View ${name} full size`} onClick={(e) => { setOpener(e.currentTarget); setViewing(true); }}>
               <img src={preview.url} alt={text(asset.alt) || name} width={96} height={96} />
             </button>
           )}
         {preview?.bytes !== undefined && (
-          <PictureDialog open={viewing} onOpenChange={setViewing} bytes={preview.bytes} type={preview.type} label={`${name} (${type || "asset"})`} />
+          <PictureDialog open={viewing} onOpenChange={setViewing} opener={opener} bytes={preview.bytes} type={preview.type} label={`${name} (${type || "asset"})`} />
         )}
       </div>
       <div className="asset-fields">
diff --git a/apps/web/src/list/CardList.tsx b/apps/web/src/list/CardList.tsx
--- a/apps/web/src/list/CardList.tsx
+++ b/apps/web/src/list/CardList.tsx
@@ -1,4 +1,4 @@
-import { useEffect, useMemo, useState } from "react";
+import { useEffect, useMemo, useRef, useState } from "react";
 import { Dialog, DropdownMenu } from "radix-ui";
 import type { SourceForm } from "@ccedit/core";
 import { originOf, type CardId, type CardSummary } from "@ccedit/workspace";
@@ -40,18 +40,28 @@ export function CardList() {
   const { error: newError, run, clear: clearNewError } = useRun();
   const [picture, setPicture] = useState<{ id: CardId; label: string } | undefined>();
   const [pictureBytes, setPictureBytes] = useState<Uint8Array | undefined>();
+  /** The thumbnail button the opening click came from, and its card, kept after the dialog closes for the focus return. */
+  const pictureOpener = useRef<{ id: CardId; button: HTMLElement } | undefined>(undefined);
 
   // The remove dialog must not reopen by itself when this tab regains the lock.
   useEffect(() => { if (readOnly) setConfirming(false); }, [readOnly]);
 
-  // The picture shown full size (§4): read when the dialog opens; a missing one shows as a picture that can't be shown.
+  // The picture shown full size (§4): read when the dialog opens, and again when the card's picture is replaced while
+  // it is open (reset or restore: imageRev); a missing one shows as a picture that can't be shown.
+  const pictureRev = summaries?.find((s) => s.id === picture?.id)?.imageRev ?? 0;
+  useEffect(() => { setPictureBytes(undefined); }, [picture]);
   useEffect(() => {
-    setPictureBytes(undefined);
     if (picture === undefined) return;
     let live = true;
     void workspace.image(picture.id).then((b) => { if (live) setPictureBytes(b ?? new Uint8Array()); }, () => { if (live) setPictureBytes(new Uint8Array()); });
     return () => { live = false; };
-  }, [workspace, picture]);
+  }, [workspace, picture, pictureRev]);
+
+  /** The card's thumbnail button in the list, if its row is mounted (a virtual row may not be). */
+  const rowButton = (id: CardId): HTMLElement | undefined => {
+    const row = [...document.querySelectorAll<HTMLElement>(".card-row[data-card-id]")].find((r) => r.dataset.cardId === id);
+    return row?.querySelector<HTMLElement>(".thumb-open") ?? row?.querySelector<HTMLElement>(".card-open") ?? undefined;
+  };
 
   const all = summaries ?? [];
   const shown = useMemo(() => sortSummaries(filterSummaries(all, filter), sort), [all, filter, sort]);
@@ -138,12 +148,15 @@ export function CardList() {
             const s = shown[i]!;
             const current = s.id === selection.current;
             return (
-              <div className={`card-row${current ? " current" : ""}`}>
+              <div className={`card-row${current ? " current" : ""}`} data-card-id={s.id}>
                 <input type="checkbox" aria-label={`Select ${s.name || "(no name)"}`} checked={checked.has(s.id)}
                   onChange={(e) => toggle(s.id, e.target.checked)} />
                 {s.hasImage && (
                   <button type="button" className="thumb-open" aria-label={`View the picture of ${s.name || "(no name)"} full size`}
-                    onClick={() => setPicture({ id: s.id, label: `Picture of ${s.name || "(no name)"}` })}>
+                    onClick={(e) => {
+                      pictureOpener.current = { id: s.id, button: e.currentTarget };
+                      setPicture({ id: s.id, label: `Picture of ${s.name || "(no name)"}` });
+                    }}>
                     <Thumbnail summary={s} />
                   </button>
                 )}
@@ -180,7 +193,8 @@ export function CardList() {
       )}
 
       <PictureDialog open={picture !== undefined} onOpenChange={(open) => { if (!open) setPicture(undefined); }}
-        bytes={pictureBytes} label={picture?.label ?? ""} />
+        bytes={pictureBytes} label={picture?.label ?? ""} opener={pictureOpener.current?.button}
+        restoreFocus={() => (pictureOpener.current ? rowButton(pictureOpener.current.id) : undefined)} />
 
       <Dialog.Root open={confirming && !readOnly} onOpenChange={setConfirming}>
         <Dialog.Portal>
diff --git a/apps/web/src/picture/PictureDialog.tsx b/apps/web/src/picture/PictureDialog.tsx
--- a/apps/web/src/picture/PictureDialog.tsx
+++ b/apps/web/src/picture/PictureDialog.tsx
@@ -22,16 +22,21 @@ type Shown = { state: "loading" } | { state: "shown"; width: number; height: num
 /**
  * Phase 6 §4: one picture at full size, in the app's Radix dialog. Fit (the whole picture in the window) or 100%
  * (natural size, scrolling); pixel and file size below. Read-only: it changes nothing. It makes its own blob URL from
- * `bytes` and revokes it when it closes, so the list's or tab's URLs are never touched. Focus returns to the element
- * that had it when the dialog opened.
+ * `bytes` and revokes it when it closes, so the list's or tab's URLs are never touched. Focus returns to `opener` (the
+ * button the click came from: Safari and Firefox on macOS don't focus a clicked button); when that is gone, to what
+ * `restoreFocus` finds (the list row by card id); when neither is given, to the element that had focus on opening.
  */
-export function PictureDialog({ open, onOpenChange, bytes, label, type }: {
+export function PictureDialog({ open, onOpenChange, bytes, label, type, opener, restoreFocus }: {
   open: boolean;
   onOpenChange(open: boolean): void;
   bytes: Uint8Array | undefined;
   label: string;
   /** The picture's media type when the caller knows it; the first bytes are only the fallback. */
   type?: string;
+  /** The element the opening click came from. */
+  opener?: HTMLElement | null | undefined;
+  /** Where focus goes when `opener` is no longer in the page (a virtual row that unmounted). */
+  restoreFocus?: (() => HTMLElement | null | undefined) | undefined;
 }): JSX.Element {
   const [url, setUrl] = useState<string | undefined>();
   const [fit, setFit] = useState(true);
@@ -59,7 +64,8 @@ export function PictureDialog({ open, onOpenChange, bytes, label, type }: {
           onOpenAutoFocus={() => { returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
           onCloseAutoFocus={(e) => {
             e.preventDefault();
-            if (returnTo.current?.isConnected) returnTo.current.focus();
+            const target = [opener, restoreFocus?.(), returnTo.current].find((el) => el?.isConnected);
+            target?.focus();
           }}>
           <Dialog.Title>{label}</Dialog.Title>
           <Dialog.Description className="visually-hidden">The picture at full size.</Dialog.Description>
```

- [ ] **Step 4d.4: Run them green.** `pnpm vitest run apps/web/test/picture.test.tsx apps/web/test/assets-tab.test.tsx` -> picture 14 passed, assets-tab all pass; `pnpm typecheck` clean

- [ ] **Step 4d.5: Commit.** `git add -A && git commit -m "Web: picture dialog returns focus to the clicked button or the card's row and refreshes when the picture changes; picture tests spy on URL"`

#### 4e: Folder-import progress and Cancel (§4.3 item 5)

- [ ] **Step 4e.1: Write the tests.** Apply this diff to the test files:

```diff
diff --git a/apps/web/test/folder-import.test.tsx b/apps/web/test/folder-import.test.tsx
--- a/apps/web/test/folder-import.test.tsx
+++ b/apps/web/test/folder-import.test.tsx
@@ -205,6 +205,57 @@ describe("dropping a folder", () => {
   });
 });
 
+describe("reading a dropped folder", () => {
+  /** A file entry whose file() answers only when `gate` is released; `read` records that it was asked. */
+  const gated = (path: string, file: File, gate: Promise<void>, read: string[]): Fake => ({
+    isFile: true, isDirectory: false, name: file.name, fullPath: `/${path}`,
+    file: (ok: (f: File) => void) => { read.push(path); void gate.then(() => ok(file)); },
+  });
+
+  test("shows how many files it has read so far, and finishes into the normal import", async () => {
+    const { workspace } = await setup();
+    let release!: () => void;
+    const gate = new Promise<void>((r) => { release = r; });
+    const read: string[] = [];
+    const folder = dirEntry("lib", [
+      fileEntry("lib/a.json", plain("a.json", v1Card("Ay"))),
+      gated("lib/b.json", plain("b.json", v1Card("Bee")), gate, read),
+    ]);
+    drop([{ entry: folder, file: new File([], "lib") }]);
+    const status = await screen.findByText(/^Reading the folder… 1 file/);
+    expect(within(status.closest("p")!).getByRole("button", { name: "Cancel" })).toBeTruthy();
+    expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", true);
+    act(() => release());
+    expect((await summary()).textContent).toBe("Imported 2 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
+    expect(screen.queryByText(/^Reading the folder/)).toBeNull();
+    expect((await workspace.summaries()).map((s) => s.name).sort()).toEqual(["Ay", "Bee"]);
+  });
+
+  test("Cancel stops the walk where it is, imports nothing and says so", async () => {
+    const { workspace, user } = await setup();
+    let release!: () => void;
+    const gate = new Promise<void>((r) => { release = r; });
+    const read: string[] = [];
+    const folder = dirEntry("lib", [
+      fileEntry("lib/a.json", plain("a.json", v1Card("Ay"))),
+      gated("lib/b.json", plain("b.json", v1Card("Bee")), gate, read),
+      fileEntry("lib/c.json", plain("c.json", v1Card("Cee"))),
+      dirEntry("lib/sub", [fileEntry("lib/sub/d.json", plain("d.json", v1Card("Dee")))]),
+    ]);
+    drop([{ entry: folder, file: new File([], "lib") }]);
+    await screen.findByText(/^Reading the folder… 1 file/);
+    await user.click(screen.getByRole("button", { name: "Cancel" }));
+    act(() => release());
+    expect((await screen.findByText("Cancelled while reading the folder. Nothing was imported.")).closest("p")!.getAttribute("role")).toBe("status");
+    expect(screen.queryByText(/^Reading the folder/)).toBeNull();
+    expect(await workspace.summaries()).toEqual([]);
+    expect(read).toEqual(["lib/b.json"]);
+    // Imports work again afterwards.
+    drop([{ entry: dirEntry("lib2", [fileEntry("lib2/e.json", plain("e.json", v1Card("Eee")))]), file: new File([], "lib2") }]);
+    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 0 failed; 0 other files skipped");
+  });
+});
+
 describe("overlapping imports and a lost lock", () => {
   const manyFiles = () => Array.from({ length: 45 }, (_, i) => card(`many/c${String(i).padStart(2, "0")}.json`, `Card ${i}`));
 
```

- [ ] **Step 4e.2: Run them red.** `pnpm vitest run apps/web/test/folder-import.test.tsx` -> 2 failed: both new tests in "reading a dropped folder" (`Unable to find an element with the text: /^Reading the folder… 1 file/`).

- [ ] **Step 4e.3: Implement.** Apply this diff:

```diff
diff --git a/apps/web/src/list/ImportZone.tsx b/apps/web/src/list/ImportZone.tsx
--- a/apps/web/src/list/ImportZone.tsx
+++ b/apps/web/src/list/ImportZone.tsx
@@ -13,6 +13,8 @@ interface Ask { need: number; free: number; answer: (go: boolean) => void }
 const isEditable = (t: EventTarget | null): boolean =>
   t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select, [contenteditable='true']") !== null);
 
+const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
+
 const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
 
 interface Read { name: string; path: string; bytes: Uint8Array }
@@ -57,6 +59,8 @@ export function ImportZone() {
   const [dragging, setDragging] = useState(false);
   const [busy, setBusy] = useState(false);
   const [progress, setProgress] = useState<{ done: number; total: number } | undefined>();
+  /** Files found so far while a dropped folder is walked (before any is imported); undefined otherwise. */
+  const [reading, setReading] = useState<number | undefined>();
   const [summary, setSummary] = useState<string | undefined>();
   const [asking, setAsking] = useState<Ask | undefined>();
   const cancelled = useRef(false);
@@ -190,8 +194,21 @@ export function ImportZone() {
   };
 
   const fromDrop = (entries: { entry: FileSystemEntry | null; name: string }[]) => exclusive(async () => {
-    const { files, failed } = await readDropped(entries);
-    await fromFolder(files, failed);
+    // Walking a big folder takes a while: show the count, and let Cancel stop it before anything is imported.
+    cancelled.current = false;
+    setSummary(undefined);
+    setReading(0);
+    let walked: Awaited<ReturnType<typeof readDropped>>;
+    try {
+      walked = await readDropped(entries, { onFile: setReading, cancelled: () => cancelled.current });
+    } finally {
+      setReading(undefined);
+    }
+    if (cancelled.current) {
+      setSummary("Cancelled while reading the folder. Nothing was imported.");
+      return;
+    }
+    await fromFolder(walked.files, walked.failed);
   });
 
   const fromDroppedFiles = (list: FileList) => exclusive(() => fromFiles(list));
@@ -246,16 +263,16 @@ export function ImportZone() {
 
   return (
     <div className="import-zone">
-      <button type="button" onClick={() => input.current?.click()} disabled={readOnly || busy}>
+      <button type="button" onClick={() => input.current?.click()} disabled={readOnly || busy || reading !== undefined}>
         {busy ? "Importing…" : "Import"}
       </button>
       <input ref={input} type="file" multiple hidden data-testid="import-input" aria-label="Import card files"
         accept=".json,.png,.apng,.charx,.risum,.voxpkg,.zip,application/json,image/png"
         onChange={(e) => { const files = e.target.files; void exclusive(() => fromFiles(files)).then(() => { e.target.value = ""; }); }} />
-      <button type="button" onClick={() => folderInput.current?.click()} disabled={readOnly || busy}>Import folder…</button>
+      <button type="button" onClick={() => folderInput.current?.click()} disabled={readOnly || busy || reading !== undefined}>Import folder…</button>
       {/* webkitdirectory picks a folder read-only; React has no prop for it, so it is set as an attribute. */}
       <input ref={(el) => { folderInput.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden
-        data-testid="import-folder-input" aria-label="Import a folder of cards" disabled={readOnly || busy}
+        data-testid="import-folder-input" aria-label="Import a folder of cards" disabled={readOnly || busy || reading !== undefined}
         onChange={(e) => {
           const target = e.target;
           const found = [...(target.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
@@ -263,13 +280,19 @@ export function ImportZone() {
           void exclusive(() => fromFolder(found));
         }} />
       <span className="hint">or drop files or folders anywhere, or paste card JSON</span>
+      {reading !== undefined && (
+        <p role="status" className="import-progress">
+          Reading the folder… {count(reading, "file", "files")}{" "}
+          <button type="button" onClick={() => { cancelled.current = true; }}>Cancel</button>
+        </p>
+      )}
       {progress !== undefined && (
         <p role="status" className="import-progress">
           Importing {progress.done} of {progress.total}…{" "}
           <button type="button" onClick={() => { cancelled.current = true; }}>Cancel</button>
         </p>
       )}
-      {summary !== undefined && progress === undefined && (
+      {summary !== undefined && progress === undefined && reading === undefined && (
         <p role="status" className="import-summary">
           <span>{summary}</span>{" "}
           <button type="button" className="link" onClick={() => setSummary(undefined)}>Dismiss</button>
diff --git a/apps/web/src/list/drop-entries.ts b/apps/web/src/list/drop-entries.ts
--- a/apps/web/src/list/drop-entries.ts
+++ b/apps/web/src/list/drop-entries.ts
@@ -21,7 +21,12 @@ function readAll(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
 
 const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject));
 
-async function walk(entry: FileSystemEntry, out: { files: FolderFile[]; failed: FolderFailure[] }): Promise<void> {
+/** What a walk reports and obeys: `onFile` gets the number of files read so far; once `cancelled()` is true the walk
+ * reads no further entry. */
+export interface WalkHooks { onFile?: ((count: number) => void) | undefined; cancelled?: (() => boolean) | undefined }
+
+async function walk(entry: FileSystemEntry, out: { files: FolderFile[]; failed: FolderFailure[] }, hooks: WalkHooks): Promise<void> {
+  if (hooks.cancelled?.()) return;
   const path = entry.fullPath.replace(/^\/+/, "") || entry.name;
   if (entry.isDirectory) {
     let children: FileSystemEntry[];
@@ -31,10 +36,11 @@ async function walk(entry: FileSystemEntry, out: { files: FolderFile[]; failed:
       out.failed.push({ fileName: path, reason: `the folder couldn't be read: ${message(e)}` });
       return;
     }
-    for (const child of children) await walk(child, out);
+    for (const child of children) await walk(child, out, hooks);
   } else if (entry.isFile) {
     try {
       out.files.push({ path, file: await fileOf(entry as FileSystemFileEntry) });
+      hooks.onFile?.(out.files.length);
     } catch (e) {
       out.failed.push({ fileName: path, reason: `it couldn't be read: ${message(e)}` });
     }
@@ -48,12 +54,14 @@ export function dropEntries(items: DataTransferItemList | undefined): { entry: F
   return list.map((i) => ({ entry: i.webkitGetAsEntry(), name: i.getAsFile()?.name ?? "A dropped item" }));
 }
 
-/** Walk the dropped entries (folders at any depth); an item with no entry is "not a file or folder this browser can read". */
-export async function readDropped(entries: readonly { entry: FileSystemEntry | null; name: string }[]): Promise<{ files: FolderFile[]; failed: FolderFailure[] }> {
+/** Walk the dropped entries (folders at any depth); an item with no entry is "not a file or folder this browser can read".
+ * `hooks` report progress and let the caller stop the walk (what was read so far is returned). */
+export async function readDropped(entries: readonly { entry: FileSystemEntry | null; name: string }[], hooks: WalkHooks = {}): Promise<{ files: FolderFile[]; failed: FolderFailure[] }> {
   const out = { files: [] as FolderFile[], failed: [] as FolderFailure[] };
   for (const { entry, name } of entries) {
+    if (hooks.cancelled?.()) break;
     if (entry === null) out.failed.push({ fileName: name, reason: "not a file or folder this browser can read" });
-    else await walk(entry, out);
+    else await walk(entry, out, hooks);
   }
   return out;
 }
```

- [ ] **Step 4e.4: Run them green.** `pnpm vitest run apps/web/test/folder-import.test.tsx` -> 22 passed

- [ ] **Step 4e.5: Commit.** `git add -A && git commit -m "Web: progress and Cancel while a dropped folder is read"`

#### 4f: Sort tests with a fixed per-import clock (§4.3 item 6)

- [ ] **Step 4f.1: Write the tests.** Apply this diff to the test files:

```diff
diff --git a/apps/web/test/sort.test.tsx b/apps/web/test/sort.test.tsx
--- a/apps/web/test/sort.test.tsx
+++ b/apps/web/test/sort.test.tsx
@@ -85,13 +85,20 @@ describe("the Sort select", () => {
   beforeEach(() => localStorage.clear());
   afterEach(() => vi.restoreAllMocks());
 
+  /** A workspace whose clock stands where the test puts it: each import is stamped with the day it is imported on. */
+  async function clocked() {
+    const clock = { day: 0 };
+    const workspace = await Workspace.open({ store: new MemoryStore(), now: () => `2026-11-0${clock.day}T00:00:00.000Z` });
+    const add = async (card: Record<string, unknown>, file: string) => { clock.day += 1; await importCard(workspace, card, file); };
+    return { workspace, add };
+  }
+
   /** Three cards imported in the order Zed, Amy, Bob: last edited first is Bob, Amy, Zed. */
   async function three() {
-    let t = 0;
-    const workspace = await Workspace.open({ store: new MemoryStore(), now: () => `2026-11-0${++t}T00:00:00.000Z` });
-    await importCard(workspace, v2Card({ name: "Zed", creator: "Kim" }), "zed.json");
-    await importCard(workspace, v1Card("Amy", ""), "amy.json");
-    await importCard(workspace, v2Card({ name: "Bob", creator: "Al" }), "bob.json");
+    const { workspace, add } = await clocked();
+    await add(v2Card({ name: "Zed", creator: "Kim" }), "zed.json");
+    await add(v1Card("Amy", ""), "amy.json");
+    await add(v2Card({ name: "Bob", creator: "Al" }), "bob.json");
     return workspace;
   }
   const names = () => within(screen.getByRole("list", { name: "Cards" })).getAllByText(/^(Zed|Amy|Bob)$/).map((e) => e.textContent);
@@ -122,6 +129,28 @@ describe("the Sort select", () => {
     await waitFor(() => expect(names()).toEqual(["Bob"]));
   });
 
+  test("Problems puts the cards with the most to review first (then by name)", async () => {
+    // Zed and Bob are V2 cards with a pending judgement each (the "nsfw" tag); Amy is V1 with none.
+    const workspace = await three();
+    await renderWithWorkspace(workspace, <CardList />);
+    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
+    await userEvent.setup().selectOptions(await screen.findByRole("combobox", { name: "Sort" }), "problems");
+    await waitFor(() => expect(names()).toEqual(["Bob", "Zed", "Amy"]));
+    expect(localStorage.getItem("ccedit.sort")).toBe("problems");
+  });
+
+  test("Source form groups the cards by how they were read (V1 before V2), then by name", async () => {
+    const { workspace, add } = await clocked();
+    await add(v1Card("Zed", ""), "zed.json");
+    await add(v2Card({ name: "Amy", creator: "Kim" }), "amy.json");
+    await add(v2Card({ name: "Bob", creator: "Al" }), "bob.json");
+    await renderWithWorkspace(workspace, <CardList />);
+    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
+    await userEvent.setup().selectOptions(await screen.findByRole("combobox", { name: "Sort" }), "form");
+    await waitFor(() => expect(names()).toEqual(["Zed", "Amy", "Bob"]));
+    expect(localStorage.getItem("ccedit.sort")).toBe("form");
+  });
+
   test("throwing storage: the default order, and choosing still works for the page", async () => {
     vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
     vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
```

- [ ] **Step 4f.2: Run them red.** `pnpm vitest run apps/web/test/sort.test.tsx` -> none: this step is test-only (the behaviour exists), so the new tests are green on first run. They fail if the sort keys "problems" or "form" stop reordering the list, which was checked by reading the comparator, not by editing it.

- [ ] **Step 4f.3: Implement.** Nothing to change.

- [ ] **Step 4f.4: Run them green.** `pnpm vitest run apps/web/test/sort.test.tsx` -> 15 passed

- [ ] **Step 4f.5: Commit.** `git add -A && git commit -m "Web tests: sort by problems and source form, a per-import test clock"`

#### 4g: Whole-task verification

- [ ] **Step 4g.1:** `pnpm typecheck && pnpm test` -> no type errors; all tests pass.
- [ ] **Step 4g.2:** `pnpm build:web && pnpm build:offline` -> both build.
- [ ] **Step 4g.3:** `CI=1 npx playwright test` -> 80 passed, 4 skipped. Always set `CI=1`: without it Playwright starts `vite preview` on the shared port 4173.

---

### Task 5: CLI backlog (§4.4), README (§4.5), main §13 phase 8 entry, final verification

**Goal:** Land the CLI backlog (bundle-time `--version`, pack-smoke clean-up, licence lookup by package resolution, folder safety through links and `..`, `diff` error reporting, the listed tests), wrap README lines to 120 characters, add the phase 8 entry to main spec §13, and run the whole release check on the finished stack.

**Files:**
- Create: `packages/cli/test/backlog8-version.test.ts`, `packages/cli/test/backlog8-folders.test.ts`, `packages/cli/test/backlog8-diff.test.ts`, `packages/cli/test/readme.test.ts`
- Modify: `packages/cli/src/version.ts`, `packages/cli/bundle.mjs`, `tools/pack-smoke.mjs`, `packages/cli/src/inputs.ts` (new `underDir`; `isCardFolder` uses it), `packages/cli/src/safety.ts`, `packages/cli/src/folder.ts`, `packages/cli/src/commands/convert.ts`, `packages/cli/src/commands/pack.ts`, `packages/cli/src/commands/diff.ts`, `README.md`, `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
- Test: `packages/cli/test/folder-output.test.ts` (one test title only: "…an empty one is replaced")

**Acceptance Criteria:**
- [ ] `packages/cli/src/version.ts` holds no version number; `node packages/cli/bundle.mjs && node packages/cli/dist/ccedit.js --version` prints `packages/cli/package.json`'s version; running from source (vitest, `dist/main.js`) reads the same file; the equality test with `CORE_VERSION` still passes.
- [ ] The bundle's footer still carries the fflate and `@noble/hashes` licence texts, found through `createRequire` from `packages/core/package.json` (no `../core/node_modules` path in `bundle.mjs`).
- [ ] `pnpm pack-smoke` removes its temp folder on failure as well as on success, and sets the input's mtime to 2001-01-01 before running; it prints `pack-smoke: OK`.
- [ ] A folder target (`unpack`, `--format folder`) that is a link to a folder holding an input (or to the input's place) refuses the whole run: `refusing to run, nothing was written` and `…: is a link to a folder holding an input (<input>)`; a link to any other folder still blocks only that card.
- [ ] `writeFolder` checks every subfolder it makes inside the temporary folder with `lstat` (a file or link in the way gives a `SafetyError`, nothing written, no temporary folder left).
- [ ] A `..` after a link in `-o`, `--report`, a pack operand or a card folder's files goes where the system takes it (`underDir`, `realpathSync.native`), not where dropping the previous name would.
- [ ] The README says "An existing empty folder is replaced."; the test title says the same.
- [ ] `diff` reports a folder's read problems (links, FIFOs) alone, before `packFolder` runs, each once; any non-`FolderError` from `packFolder` exits 2 with `diff: <folder>: <message>`; `FileChange` is no longer exported.
- [ ] New tests pass: `--image` through a symlink and a hard link refused as an input; the `not-a-file` problem (a FIFO); refused outputs listed in operand order; `diff`'s code-point cut, embedded assets (`assets/`, `assets/__asset/`) and lorebook-vs-lorebook entry matching.
- [ ] No README line is over 120 characters (`readme.test.ts`); the short phase 8 notes are in the README; main spec §13 has entry 8.
- [ ] `CI=1 pnpm release-check` passes on the full stack 0 → 5.

**Verify:** `pnpm typecheck && pnpm test` → all green (on the full stack 0 → 5: vitest 143 files, 2133 passed; this task alone on master: 140 files, 2020 passed, 8 skipped, of which 23 CLI files / 193 tests); then `CI=1 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create these four files exactly. (Read the comments: three of the tests pin today's behaviour on purpose — see the red run below.)

`packages/cli/test/backlog8-version.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const cliDir = fileURLToPath(new URL("..", import.meta.url));

describe("--version is defined at bundle time (phase 8 §4.4 item 1)", () => {
  test("version.ts carries no version number of its own", async () => {
    const source = await readFile(new URL("../src/version.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/\d+\.\d+\.\d+/);
  });

  test("the bundle prints package.json's version and ends with both licence texts", async () => {
    const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    execFileSync(process.execPath, ["bundle.mjs"], { cwd: cliDir });
    const bundle = fileURLToPath(new URL("../dist/ccedit.js", import.meta.url));
    expect(execFileSync(process.execPath, [bundle, "--version"], { encoding: "utf8" })).toBe(`${pkg.version}\n`);
    const text = await readFile(bundle, "utf8");
    expect(text).toMatch(/\nfflate:\n\nMIT License/);
    expect(text).toMatch(/\n@noble\/hashes:\n\nThe MIT License \(MIT\)/);
  });
});
```

`packages/cli/test/backlog8-folders.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { link, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { guardInputs, planOutputs, SafetyError, writeFolder } from "../src/safety.ts";
import { textChunk } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, treeFiles, v3, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytes = (s: string) => new TextEncoder().encode(s);

describe("folder safety (phase 8 §4.4 item 2)", () => {
  test("a folder target that is a link to a folder holding an input refuses the whole run", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const inputs = [...all(w), four];
    await mkdir(w.outDir);
    await symlink(w.inDir, join(w.outDir, "four.v4")); // the link's target is the folder holding the input
    const r = await cliKeeping(inputs, "unpack", four, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^unpack: refusing to run, nothing was written:\n.*four\.v4: is a link to a folder holding an input \(.*four\.json\)/);
    expect(await readdir(w.inDir)).toContain("four.json");
  });

  test("a folder target that is a link to some other folder is still blocked for that card only", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const elsewhere = join(w.root, "elsewhere");
    await mkdir(elsewhere);
    await mkdir(w.outDir);
    await symlink(elsewhere, join(w.outDir, "four.v4"));
    const r = await cliKeeping([...all(w), four], "unpack", four, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/four\.json: failed: .*four\.v4: is a link; a folder is never written through a link/);
    expect(await readdir(elsewhere)).toEqual([]);
  });

  test("every subfolder of the temporary folder is checked before a file goes into it", async () => {
    const w = await workspace();
    const guard = await guardInputs([]);
    const [plan] = await planOutputs(guard, [{ path: join(w.outDir, "x.v4"), kind: "folder" }], false);
    // "a" is written as a file, then "a/b" needs a folder at that place.
    const files = new Map([["a", bytes("file")], ["a/b", bytes("inner")]]);
    await expect(writeFolder(plan!, files)).rejects.toThrow(SafetyError);
    await expect(writeFolder(plan!, files)).rejects.toThrow(/a\/b needs a folder where "a" is not one; nothing was written/);
    expect(await readdir(w.outDir)).toEqual([]); // no temporary folder left behind
  });

  test("a .. in an operand is resolved on the real path, not by dropping the name before it", async () => {
    const w = await workspace();
    const deep = join(w.root, "deep");
    await mkdir(join(deep, "sub"), { recursive: true });
    const report = join(deep, "report.json"); // a card, and the real place of the --report below
    await writeFile(report, JSON.stringify(v3({ name: "Report" })));
    await symlink(join(deep, "sub"), join(w.root, "lnk")); // lnk/.. is deep/, not the folder holding lnk
    const r = await cliKeeping([...all(w), report], "upgrade", w.files.plain, report, "-o", w.outDir, "--report", `${w.root}/lnk/../report.json` /* join() would drop the name before the .. */);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/refusing to run, nothing was written:\n.*deep\/report\.json: is an input/);
  });

  test("a card folder reached through a link and .. is found where the system finds it", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    const real = join(w.root, "four.v4");
    await mkdir(join(real, ".inner")); // the folder the link points into
    const holder = join(w.root, "holder");
    await mkdir(holder);
    await symlink(join(real, ".inner"), join(holder, "lnk"));
    await symlink(holder, join(w.root, "a")); // a is a link: "a/lnk/.." is the card folder, "a" itself is not
    const r = await cliKeeping([...all(w), ...(await treeFiles(real))], "pack", `${w.root}/a/lnk/..`, "-o", join(w.root, "packed"));
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(await readdir(join(w.root, "packed"))).toEqual(["four.json"].map((n) => n.replace(/\.json$/, ".v4.json")));
  });
});

describe("pack's read problems", () => {
  test.skipIf(process.platform === "win32")("a FIFO in a card folder is a not-a-file problem and is never opened", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    const dir = join(w.root, "four.v4");
    execFileSync("mkfifo", [join(dir, "notes")]);
    const r = await cliKeeping([...all(w), ...(await treeFiles(dir))], "pack", dir, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${dir}: failed: the folder has 1 problem\n  notes: notes is neither a file nor a folder [not-a-file]\n`);
    expect(await readdir(w.root)).not.toContain("out");
  });
});

describe("--image and the order of refusals (phase 8 §4.4 item 4)", () => {
  const face = () => makePng([textChunk("Comment", "face")]);

  test("an --image reached through a link, or by a hard link, is refused as an input: no output may be the file itself", async () => {
    const w = await workspace();
    const real = join(w.outDir, "pic.v4+v31.png"); // where upgrade would write pic.png's output
    await mkdir(w.outDir);
    await writeFile(real, face());
    const viaLink = join(w.root, "face-link.png");
    const viaHard = join(w.root, "face-hard.png");
    await symlink(real, viaLink);
    await link(real, viaHard);
    for (const image of [viaLink, viaHard]) {
      const r = await cliKeeping([...all(w), real, image], "upgrade", w.files.pic, "-o", w.outDir, "--image", image, "--force");
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/refusing to run, nothing was written:\n.*pic\.v4\+v31\.png: is an input/);
    }
  });

  test("refused outputs are listed in the order of the operands", async () => {
    const w = await workspace();
    const first = await cliKeeping(all(w), "upgrade", w.files.pic, w.files.plain, "-o", w.outDir);
    expect(first.code).toBe(0);
    const order = async (...operands: string[]) => {
      const r = await cliKeeping(all(w), "upgrade", ...operands, "-o", w.outDir);
      expect(r.code).toBe(1);
      return [...r.err.matchAll(/^.*\/(pic|plain)\.v4\+?\w*\.\w+: exists \(use --force to replace an earlier output\)$/gm)].map((m) => m[1]);
    };
    expect(await order(w.files.pic, w.files.plain)).toEqual(["pic", "plain"]);
    expect(await order(w.files.plain, w.files.pic)).toEqual(["plain", "pic"]);
  });
});
```

`packages/cli/test/backlog8-diff.test.ts`:

```ts
import { describe, expect, test, vi } from "vitest";
import { mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unpackCard, writeV4, type Binaries, type JsonObject } from "@ccedit/core";
import { cliKeeping, treeFiles, v4File, workspace } from "./helpers.ts";

const state = vi.hoisted(() => ({ boom: false }));
vi.mock("@ccedit/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@ccedit/core")>();
  return { ...real, packFolder: (...args: Parameters<typeof real.packFolder>) => { if (state.boom) throw new RangeError("packFolder blew up"); return real.packFolder(...args); } };
});

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);

async function writeTree(dir: string, files: Map<string, Uint8Array>) {
  for (const [path, data] of files) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), data);
  }
}
const cardWithAssets = (): JsonObject => ({
  spec: "chara_card_v4", spec_version: "4.0",
  data: { name: "A", assets: [{ type: "emotion", uri: "embeded://emotion/a.png", name: "a", ext: "png" }, { type: "x", uri: "__asset:old", name: "old", ext: "png" }] },
});
const assets = (a: number, b: number): Binaries => ({ assets: { "embeded://emotion/a.png": new Uint8Array([a]), "__asset:old": new Uint8Array([b]) } });

describe("diff (phase 8 §4.4 items 3 and 4)", () => {
  test("a value is cut at 80 code points, never inside a surrogate pair", async () => {
    const w = await workspace();
    const a = join(w.root, "a.json");
    const b = join(w.root, "b.json");
    await v4File(a, (d) => void (d.description = "😀".repeat(100)));
    await v4File(b);
    const r = await cliKeeping([...all(w), a, b], "diff", a, b);
    expect(r).toEqual({ code: 1, out: `~ /data/description: "${"😀".repeat(78)}… → ""\n`, err: "" });
  });

  test("embedded files compare by sha256 under assets/ and assets/__asset/", async () => {
    const w = await workspace();
    const [left, right] = [join(w.root, "left"), join(w.root, "right")];
    await writeTree(left, unpackCard(cardWithAssets(), "card", assets(1, 2), { container: "charx" }));
    await writeTree(right, unpackCard(cardWithAssets(), "card", assets(1, 2), { container: "charx" }));
    const inputs = async () => [...all(w), ...(await treeFiles(left)), ...(await treeFiles(right))];
    expect(await cliKeeping(await inputs(), "diff", left, right)).toEqual({ code: 0, out: "", err: "" });
    await writeTree(right, unpackCard(cardWithAssets(), "card", assets(9, 8), { container: "charx" }));
    const r = await cliKeeping(await inputs(), "diff", left, right);
    expect(r).toEqual({ code: 1, out: "~ assets/__asset/old (contents differ)\n~ assets/emotion/a.png (contents differ)\n", err: "" });
    expect(JSON.parse((await cliKeeping(await inputs(), "diff", left, right, "--json")).out).files).toEqual([
      { path: "assets/__asset/old", change: "changed" }, { path: "assets/emotion/a.png", change: "changed" },
    ]);
  });

  test("two lorebooks match their entries by id: a changed, a removed and an added entry", async () => {
    const w = await workspace();
    const book = (entries: JsonObject[]): Uint8Array =>
      writeV4({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries } }, { assets: {} }, "json").bytes;
    const entry = (id: string, content: string): JsonObject => ({ id, keys: ["k"], content, enabled: true, insertion_order: 0, extensions: {} });
    const [a, b] = [join(w.root, "a.json"), join(w.root, "b.json")];
    await writeFile(a, book([entry("a", "A"), entry("b", "B"), entry("c", "C")]));
    await writeFile(b, book([entry("n", "N"), entry("a", "A"), entry("c", "C2")]));
    const r = await cliKeeping([...all(w), a, b], "diff", a, b);
    expect(r.code).toBe(1);
    const lines = r.out.trimEnd().split("\n");
    expect(lines[0]).toBe('~ /data/entries/2/content: "C" → "C2"');
    expect(lines[1]).toMatch(/^- \/data\/entries\/1: \{"id":"b",/);
    expect(lines[2]).toMatch(/^\+ \/data\/entries\/0: \{"id":"n",/);
    expect(lines).toHaveLength(3);
  });

  test("a folder's read problems are listed once, before packing is tried", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    const dir = join(w.root, "four.v4");
    const card = join(dir, "card.json");
    await symlink(four, join(w.root, "elsewhere.json"));
    await (await import("node:fs/promises")).rm(card);
    await symlink(four, card); // a link where card.json should be: one problem, and packing would add "missing card.json"
    const r = await cliKeeping([...all(w), four], "diff", four, dir);
    expect(r.code).toBe(2);
    const lines = r.err.trimEnd().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/four\.v4: card\.json: card\.json is a link; .*\[link\]$/);
  });

  test("anything packFolder throws other than a FolderError is exit 2 with its message", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    state.boom = true;
    try {
      const r = await cliKeeping([...all(w), four], "diff", four, join(w.root, "four.v4"));
      expect(r).toEqual({ code: 2, out: "", err: `diff: ${join(w.root, "four.v4")}: packFolder blew up\n` });
    } finally {
      state.boom = false;
    }
    expect(await readdir(w.root)).toContain("four.v4");
  });
});
```

`packages/cli/test/readme.test.ts`:

```ts
import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dirname, "../../..");

test("README lines are 120 characters or fewer (phase 8 §4.5)", async () => {
  for (const file of ["README.md", "packages/cli/README.md"]) {
    const long = (await readFile(join(root, file), "utf8")).split("\n").flatMap((line, n) => ([...line].length > 120 ? [`${file}:${n + 1} (${[...line].length})`] : []));
    expect(long).toEqual([]);
  }
});
```

Change one test title in `packages/cli/test/folder-output.test.ts` (line 67): `…; an empty one is filled` becomes `…; an empty one is replaced`.

- [ ] **Step 2: Run them and see the failures**

```
npx vitest run packages/cli/test/backlog8 packages/cli/test/readme
```
Expected: 8 failed. `backlog8-version`: "version.ts carries no version number of its own"; `backlog8-folders`: "a folder target that is a link to a folder holding an input refuses the whole run", "every subfolder of the temporary folder is checked…" (`writeFolder` throws a raw `EEXIST`, not `SafetyError`), "a .. in an operand is resolved on the real path…", "a card folder reached through a link and .. is found…"; `backlog8-diff`: "a folder's read problems are listed once…" (10 lines, not 1) and "anything packFolder throws other than a FolderError…" (`RangeError: packFolder blew up` escapes); `readme`: `README.md:364 (122)`, `README.md:365 (172)`. The other tests (the bundle's version and licence footer, the FIFO, `--image` through links, operand order, the code-point cut, embedded assets, lorebook entries, the blocked-link case) pass already: they pin behaviour the spec asks to have tested.

- [ ] **Step 3: Implement: version at bundle time, licence lookup, pack-smoke**

Apply this diff (`packages/cli/src/version.ts`, `packages/cli/bundle.mjs`, `tools/pack-smoke.mjs`):

```diff
diff --git a/packages/cli/bundle.mjs b/packages/cli/bundle.mjs
index 86b1c4b..69070ef 100644
--- a/packages/cli/bundle.mjs
+++ b/packages/cli/bundle.mjs
@@ -2,17 +2,33 @@
 // package ships (phase 4 §5.1). `tsc -b` stays the type-check and still emits dist/main.js for running from the
 // repository. The core is bundled from its source, so the bundle never depends on core's tsc output being current.
 import { readFile } from "node:fs/promises";
+import { createRequire } from "node:module";
+import { dirname, join } from "node:path";
 import { fileURLToPath } from "node:url";
 import { build } from "esbuild";
 
 const here = (p) => fileURLToPath(new URL(p, import.meta.url));
 
-// The bundle carries fflate and @noble/hashes (both MIT): their notices go at the end of the file.
-const notices = await Promise.all(
-  [["fflate", "../core/node_modules/fflate/LICENSE"], ["@noble/hashes", "../core/node_modules/@noble/hashes/LICENSE"]].map(
-    async ([name, path]) => `${name}:\n\n${(await readFile(here(path), "utf8")).trim()}`,
-  ),
-);
+// The bundle carries fflate and @noble/hashes (both MIT): their notices go at the end of the file. The texts are found
+// through package resolution from the core package, wherever the package manager put them.
+const requireFromCore = createRequire(here("../core/package.json"));
+/** The licence text of an installed package: the LICENSE beside the package.json that names it, found from its entry. */
+async function licenceOf(name) {
+  let dir = dirname(requireFromCore.resolve(name));
+  for (;;) {
+    try {
+      if (JSON.parse(await readFile(join(dir, "package.json"), "utf8")).name === name) return (await readFile(join(dir, "LICENSE"), "utf8")).trim();
+    } catch (e) {
+      if (e.code !== "ENOENT") throw e;
+    }
+    const parent = dirname(dir);
+    if (parent === dir) throw new Error(`${name}: no package.json naming it above its entry file`);
+    dir = parent;
+  }
+}
+const notices = await Promise.all(["fflate", "@noble/hashes"].map(async (name) => `${name}:\n\n${await licenceOf(name)}`));
+// --version: the package's own version, defined into the bundle (src/version.ts is not a bump point).
+const { version } = JSON.parse(await readFile(here("./package.json"), "utf8"));
 
 await build({
   entryPoints: [here("./src/main.ts")],
@@ -22,6 +38,7 @@ await build({
   format: "esm",
   target: "node26",
   sourcemap: true,
+  define: { __CCEDIT_VERSION__: JSON.stringify(version) },
   alias: { "@ccedit/core": here("../core/src/index.ts") },
   footer: { js: `/*! Bundled third-party code and its licences.\n\n${notices.join("\n\n").replaceAll("*/", "* /")}\n*/` },
   logLevel: "warning",
diff --git a/packages/cli/src/version.ts b/packages/cli/src/version.ts
index 48009a0..65e7e69 100644
--- a/packages/cli/src/version.ts
+++ b/packages/cli/src/version.ts
@@ -1,3 +1,12 @@
-/** The published package's version (package.json "version"). A test keeps it equal to package.json and to
- * CORE_VERSION, so `ccedit --version` and the converter recorded in provenance never drift apart. */
-export const CLI_VERSION = "0.1.0";
+import { readFileSync } from "node:fs";
+
+/** Replaced by esbuild's `define` (bundle.mjs) with packages/cli/package.json's "version". */
+declare const __CCEDIT_VERSION__: string | undefined;
+
+/** The published package's version. In the bundle it is the literal bundle.mjs defines from package.json; run from the
+ * source (tests, dist/main.js from tsc) it is read from that same package.json, so no number is kept here. A test keeps
+ * it equal to CORE_VERSION, so `ccedit --version` and the converter recorded in provenance never drift apart. */
+export const CLI_VERSION: string =
+  typeof __CCEDIT_VERSION__ === "string"
+    ? __CCEDIT_VERSION__
+    : (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
diff --git a/tools/pack-smoke.mjs b/tools/pack-smoke.mjs
index 02b8ecf..763e0e6 100644
--- a/tools/pack-smoke.mjs
+++ b/tools/pack-smoke.mjs
@@ -1,10 +1,11 @@
 // `pnpm pack-smoke` (phase 4 §5.4, phase 5 §8): pack the CLI as npm would publish it, install the tarball offline into
 // a fresh project, and run the installed `ccedit` on a fixture PNG: inspect, upgrade, export, then unpack, diff and
-// pack. Exits non-zero with a reason on the first failure and keeps the temp folder for a look;
-// removes it on success. Uses no network: the package has no dependencies.
+// pack. Exits non-zero with a reason on the first failure. The temp folder is removed either way (a failure prints
+// its reason and the command's output first). Uses no network: the package has no dependencies.
 import { spawnSync } from "node:child_process";
 import { createHash } from "node:crypto";
-import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
+import { rmSync } from "node:fs";
+import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
 import { tmpdir } from "node:os";
 import { join } from "node:path";
 import { fileURLToPath } from "node:url";
@@ -17,7 +18,8 @@ const EXPECTED_FILES = ["package/LICENSE", "package/README.md", "package/dist/cc
 
 const tmp = await mkdtemp(join(tmpdir(), "ccedit-pack-smoke-"));
 function fail(message) {
-  console.error(`pack-smoke: FAILED: ${message}\n(temp folder kept: ${tmp})`);
+  console.error(`pack-smoke: FAILED: ${message}`);
+  rmSync(tmp, { recursive: true, force: true });
   process.exit(1);
 }
 /** Runs a command; fails the smoke test unless it exits with `code`. Returns stdout. */
@@ -88,6 +90,8 @@ const work = join(tmp, "work");
 await mkdir(work);
 const input = join(work, "two.png");
 await writeFile(input, await fixturePng());
+// An old mtime, so a run that touched the input shows in the comparison below whatever the clock's resolution.
+await utimes(input, new Date("2001-01-01T00:00:00Z"), new Date("2001-01-01T00:00:00Z"));
 const before = await fingerprint(input);
 const inspected = run(ccedit, ["inspect", input], work);
 if (!/form\s+v2/.test(inspected)) fail(`inspect did not report a V2 card:\n${inspected}`);
```

- [ ] **Step 4: Implement: folder safety, `..`, `diff`**

Apply this diff (`underDir` lives in `inputs.ts` and is used by `safety.ts`, `folder.ts`, `convert.ts` and `pack.ts`; `path.join` normalises `..` away, so every output path and every path inside an operand folder is built with it):

```diff
diff --git a/packages/cli/src/commands/convert.ts b/packages/cli/src/commands/convert.ts
index 5c0a785..6f155d9 100644
--- a/packages/cli/src/commands/convert.ts
+++ b/packages/cli/src/commands/convert.ts
@@ -9,7 +9,7 @@ import {
 import type { Io } from "../io.ts";
 import { parseConvertArgs, type ConvertArgs } from "../args.ts";
 import { pictureRefusal, readImageOption, withImage } from "../image.ts";
-import { gatherInputs, readBytes, readFailure, type InputFile } from "../inputs.ts";
+import { gatherInputs, readBytes, readFailure, underDir, type InputFile } from "../inputs.ts";
 import { itemTitle, reportJson, reportMarkdown, type ReportItem } from "../report.ts";
 import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeFolder, writeOutput, type Planned, type Target } from "../safety.ts";
 
@@ -244,8 +244,8 @@ export async function convert(command: ConvertCommand, args: readonly string[],
   // 2. Check every output before writing any (names only). A directory's files keep their folders under -o.
   const ready = items.filter((i) => i.status === "written");
   const targets: Target[] = ready.map((i) => i.format === "folder"
-    ? { path: join(opts.out!, i.under ?? "", folderName(outputBase(i.input, i.item))), kind: "folder", from: itemTitle(i) }
-    : { path: join(opts.out!, i.under ?? "", outputName(outputBase(i.input, i.item), i.kind!, i.format!, i.target!)), kind: "card", from: itemTitle(i),
+    ? { path: underDir(opts.out!, i.under ?? "", folderName(outputBase(i.input, i.item))), kind: "folder", from: itemTitle(i) }
+    : { path: underDir(opts.out!, i.under ?? "", outputName(outputBase(i.input, i.item), i.kind!, i.format!, i.target!)), kind: "card", from: itemTitle(i),
       source: basename(i.input), ...(i.item ? { item: i.item.id } : {}) });
   if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
   let planned: Planned[];
diff --git a/packages/cli/src/commands/diff.ts b/packages/cli/src/commands/diff.ts
index ebe2ee1..1d2e921 100644
--- a/packages/cli/src/commands/diff.ts
+++ b/packages/cli/src/commands/diff.ts
@@ -23,7 +23,7 @@ interface Side {
   files: Map<string, string>;
 }
 
-export interface FileChange {
+interface FileChange {
   path: string;
   change: "added" | "removed" | "changed";
 }
@@ -47,13 +47,14 @@ async function readSide(path: string): Promise<Side | string[]> {
     if ((await stat(path)).isDirectory()) {
       if (!(await isCardFolder(path))) return [`${path}: not a card folder (no ccedit-folder.json)`];
       const { files, problems } = await readFolder(path);
+      // Links and the like are reported on their own: packing what was read would only add "missing" for each of them.
+      if (problems.length) return problems.map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
       try {
         const packed = packFolder(files);
-        if (problems.length) return problems.map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
         return { doc: packed.doc, kind: packed.kind, files: hashes(packed.binaries) };
       } catch (e) {
-        if (!(e instanceof FolderError)) throw e;
-        return [...problems, ...e.problems].map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
+        if (e instanceof FolderError) return e.problems.map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
+        return [`${path}: ${e instanceof Error ? e.message : String(e)}`];
       }
     }
     const lifted = liftFile(await readBytes(path), basename(path));
diff --git a/packages/cli/src/commands/pack.ts b/packages/cli/src/commands/pack.ts
index b5e4fef..262a95b 100644
--- a/packages/cli/src/commands/pack.ts
+++ b/packages/cli/src/commands/pack.ts
@@ -7,7 +7,7 @@ import type { Io } from "../io.ts";
 import { parseConvertArgs, type ConvertArgs } from "../args.ts";
 import { findFolders, folderBase, readFolder, type FoundFolder } from "../folder.ts";
 import { pictureRefusal, readImageOption, withImage } from "../image.ts";
-import { readFailure } from "../inputs.ts";
+import { readFailure, underDir } from "../inputs.ts";
 import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
 import { guardInputs, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";
 import { chooseFormat } from "./convert.ts";
@@ -110,7 +110,7 @@ export async function pack(args: readonly string[], io: Io): Promise<number> {
         continue;
       }
       const { doc, kind, binaries, meta } = result.packed;
-      read.push(...[...result.files.keys()].map((p) => join(folder.path, ...p.split("/"))));
+      read.push(...[...result.files.keys()].map((p) => underDir(folder.path, ...p.split("/"))));
       const format = chooseFormat(opts.format, kind, meta.container);
       const target = (opts.target as CardTarget | undefined) ?? defaultTarget(format);
       checkTarget(kind, format, target);
@@ -137,7 +137,7 @@ export async function pack(args: readonly string[], io: Io): Promise<number> {
   // 2. Check every output before writing any: never an input, never inside a folder being packed.
   const guard = await guardInputs([...read, ...(opts.image === undefined ? [] : [opts.image])], found.folders.map((f) => f.path));
   const ready = items.filter((i) => i.status === "written");
-  const targets: Target[] = ready.map((i) => ({ path: join(opts.out!, i.under ?? "", outputName(`${packBase(i.name)}.x`, i.kind!, i.format!, i.target!)), kind: "card", from: i.input, source: i.name }));
+  const targets: Target[] = ready.map((i) => ({ path: underDir(opts.out!, i.under ?? "", outputName(`${packBase(i.name)}.x`, i.kind!, i.format!, i.target!)), kind: "card", from: i.input, source: i.name }));
   if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
   let planned: Planned[];
   try {
diff --git a/packages/cli/src/folder.ts b/packages/cli/src/folder.ts
index 3a0ed12..86c94e1 100644
--- a/packages/cli/src/folder.ts
+++ b/packages/cli/src/folder.ts
@@ -1,8 +1,8 @@
-import { constants } from "node:fs";
+import { constants, realpathSync } from "node:fs";
 import { lstat, open, readdir, realpath } from "node:fs/promises";
 import { basename, dirname, join, relative, resolve } from "node:path";
 import type { FolderFiles } from "@ccedit/core";
-import { isCardFolder, readFailure } from "./inputs.ts";
+import { isCardFolder, readFailure, underDir } from "./inputs.ts";
 
 /** A part of a card folder the CLI doesn't read: a link (never followed) or something that is neither file nor folder. */
 export interface ReadProblem {
@@ -42,7 +42,7 @@ export async function readFolder(dir: string): Promise<{ files: FolderFiles; pro
     for (const e of entries) {
       if (e.name.startsWith(".")) continue;
       const path = rel === "" ? e.name : `${rel}/${e.name}`;
-      const full = join(at, e.name);
+      const full = underDir(at, e.name);
       if (e.isSymbolicLink()) problems.push({ path, code: "link", message: `${path} is a link; links in a card folder are not followed (put the file itself there)` });
       else if (e.isDirectory()) await walk(full, path);
       else if (e.isFile()) files.set(path, await readNoFollow(full));
@@ -54,7 +54,13 @@ export async function readFolder(dir: string): Promise<{ files: FolderFiles; pro
 }
 
 /** A folder's own name (phase 5 §4: pack's output base and provenance fileName), also for "." or a trailing "/". */
-export const folderBase = (dir: string): string => basename(resolve(dir));
+export function folderBase(dir: string): string {
+  try {
+    return basename(realpathSync.native(dir)); // a ".." through a link names the folder the system reaches
+  } catch {
+    return basename(resolve(dir)); // gone or unreadable: the name as given
+  }
+}
 
 /**
  * pack's operands: each folder given (not a link), or with `recursive` the operand when it is a card folder, else
@@ -76,7 +82,7 @@ export async function findFolders(operands: readonly string[], recursive: boolea
     const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
     for (const e of entries) {
       if (e.name.startsWith(".") || !e.isDirectory()) continue;
-      const p = join(dir, e.name);
+      const p = underDir(dir, e.name);
       if (await isCardFolder(p)) {
         await add(p, relative(operand, dirname(p)));
         found++;
@@ -86,7 +92,8 @@ export async function findFolders(operands: readonly string[], recursive: boolea
   };
   for (const operand of operands) {
     try {
-      const entry = await lstat(resolve(operand)); // resolve drops a trailing "/." that would let a link pass
+      // A trailing "/." would let a link pass (lstat follows it there), so it is cut off; a ".." stays for the system to resolve.
+      const entry = await lstat(operand.replace(/(?:\/\.?)+$/, "") || "/");
       if (entry.isSymbolicLink()) problems.push({ path: operand, message: "a link; give the folder itself" });
       else if (!entry.isDirectory()) problems.push({ path: operand, message: "not a folder (pack reads card folders; ccedit export reads card files)" });
       else if (!recursive || (await isCardFolder(operand))) await add(operand);
diff --git a/packages/cli/src/inputs.ts b/packages/cli/src/inputs.ts
index 8a0edc2..5647552 100644
--- a/packages/cli/src/inputs.ts
+++ b/packages/cli/src/inputs.ts
@@ -1,5 +1,5 @@
 import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
-import { dirname, extname, join, relative } from "node:path";
+import { dirname, extname, join, relative, sep } from "node:path";
 import { FOLDER_META, ReadError } from "@ccedit/core";
 import type { Io } from "./io.ts";
 
@@ -19,8 +19,14 @@ export interface InputFile {
   under?: string;
 }
 
+/** `dir` and the names under it, joined as text: unlike path.join it keeps a ".." where it is, so the system (not a
+ * string) decides which folder it means when that folder is reached through a link. Use it for every output path. */
+export function underDir(dir: string, ...names: string[]): string {
+  return names.filter((n) => n !== "").reduce((path, name) => (path.endsWith(sep) ? path + name : path + sep + name), dir);
+}
+
 /** Whether `dir` is a card folder (phase 5 §2): it holds a ccedit-folder.json (any kind of entry). */
-export const isCardFolder = (dir: string): Promise<boolean> => lstat(join(dir, FOLDER_META)).then(() => true, () => false);
+export const isCardFolder = (dir: string): Promise<boolean> => lstat(underDir(dir, FOLDER_META)).then(() => true, () => false);
 
 /** Why a per-file read or lift failed, or null for a programmer error (which must propagate). */
 export function readFailure(e: unknown): string | null {
diff --git a/packages/cli/src/safety.ts b/packages/cli/src/safety.ts
index 93b64e1..cee3979 100644
--- a/packages/cli/src/safety.ts
+++ b/packages/cli/src/safety.ts
@@ -2,8 +2,9 @@ import type { Stats } from "node:fs";
 import { constants } from "node:fs";
 import { copyFile, link, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
 import { randomBytes } from "node:crypto";
-import { basename, dirname, join, resolve, sep } from "node:path";
+import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
 import { isObject, unpack, type FolderFiles } from "@ccedit/core";
+import { underDir } from "./inputs.ts";
 
 /** Spec goal 8: no output may be, replace or write through to an input. */
 export class SafetyError extends Error {
@@ -96,9 +97,10 @@ export async function isEarlierOutput(path: string, kind: "card" | "report", sou
   }
 }
 
-/** Where `p` will really be: the nearest existing ancestor is resolved, the missing rest is appended. Creates nothing. */
+/** Where `p` will really be: the nearest existing ancestor is resolved (a ".." through a link goes where the system
+ * takes it), the missing rest is appended. Creates nothing. */
 async function resolveTarget(p: string): Promise<string> {
-  let dir = resolve(dirname(p));
+  let dir = dirname(isAbsolute(p) ? p : underDir(process.cwd(), p));
   const rest: string[] = [];
   for (;;) {
     try {
@@ -153,14 +155,21 @@ export async function planOutputs(guard: Guard, targets: readonly (Target | stri
       problems.push(`${full}: is inside a folder being packed (${packed.path})`);
       continue;
     }
+    const entry = await lstat(full).catch(() => undefined);
     if (kind === "folder") {
       const held = guard.inputs.find((i) => i.real.startsWith(full + sep));
       if (held) {
         problems.push(`${full}: holds an input (${held.path})`);
         continue;
       }
+      // A link is blocked below, but one that leads to (or into) an input's place refuses the whole run.
+      const leads = entry?.isSymbolicLink() ? await realpath(full).catch(() => undefined) : undefined;
+      const linked = leads === undefined ? undefined : guard.inputs.find((i) => i.real === leads || i.real.startsWith(leads + sep));
+      if (linked) {
+        problems.push(`${full}: is a link to a folder holding an input (${linked.path})`);
+        continue;
+      }
     }
-    const entry = await lstat(full).catch(() => undefined);
     if (!entry) continue;
     if (kind === "folder") {
       if (entry.isSymbolicLink()) plan.blocked = `${full}: is a link; a folder is never written through a link`;
@@ -290,9 +299,17 @@ export async function writeFolder(plan: Planned, files: FolderFiles): Promise<vo
   try {
     for (const path of [...files.keys()].sort()) {
       if (!plainRelative(path)) throw new SafetyError(`${full}: ${path} is not a plain relative path; nothing was written`);
-      const at = join(tmp, ...path.split("/"));
-      await mkdir(dirname(at), { recursive: true });
-      await writeFile(at, files.get(path)!, { flag: "wx" });
+      const names = path.split("/");
+      let inside = tmp;
+      for (const name of names.slice(0, -1)) {
+        inside = join(inside, name);
+        await mkdir(inside).catch((e: NodeJS.ErrnoException) => {
+          if (e.code !== "EEXIST") throw e;
+        });
+        // Whatever is there must be a real folder made by this run: never a file or a link put in the way.
+        if (!(await lstat(inside)).isDirectory()) throw new SafetyError(`${full}: ${path} needs a folder where "${relative(tmp, inside).split(sep).join("/")}" is not one; nothing was written`);
+      }
+      await writeFile(join(inside, names.at(-1)!), files.get(path)!, { flag: "wx" });
     }
     const entry = await lstat(full).catch(() => undefined);
     if (entry && (entry.isSymbolicLink() || !entry.isDirectory() || (await readdir(full)).length)) throw appeared();
```

- [ ] **Step 5: README and main spec §13**

Apply this diff:

```diff
diff --git a/README.md b/README.md
index 0300785..e139f76 100644
--- a/README.md
+++ b/README.md
@@ -13,7 +13,9 @@ phase 3 adds V3.1 output, `ccedit export`, decisions replay, the remaining edito
 adds blank cards and lorebooks and lorebook extraction in the editor, decisions-file import there, an installable
 offline web app and an npm-ready CLI; phase 5 adds card folders (`unpack`, `pack`, `--format folder`), `ccedit diff`
 and `--image` on the command line; phase 6 adds SillyTavern World Info and library comforts in the editor; phase 7
-reads the native files of Agnai, RisuAI and Voxta (see Imports from other apps).
+reads the native files of Agnai, RisuAI and Voxta (see Imports from other apps); phase 8 keeps a field you deleted
+deleted through V4 → V3.1 → V4, keeps warning-only lint rules off the autosave path, and tightens the command line's
+folder checks (see Card folders).
 
 ## Install
 
@@ -264,9 +266,11 @@ Writing folders:
 - Each card becomes `<out>/<name>.v4/`. A folder is V4 only: `--format folder` with `--target v31` or `v4+v31` is
   refused before anything is written (pack the folder with `--target` instead).
 - **A folder that exists and isn't empty is never replaced**, with or without `--force`: it may hold your edits. That
-  card fails and the rest go on. An empty folder is filled.
+  card fails and the rest go on. An existing empty folder is replaced.
 - Each folder is written to a temporary folder beside it and renamed into place only when complete, so a half-written
   folder never sits under the real name. As for files, no output may be, contain, or write through a link to an input.
+  A folder path that is a link to a folder holding an input refuses the whole run; any other link there blocks only
+  that card. A `..` in an `-o` or folder operand goes where the system takes it, also through a link.
 - `-r` never reads a card folder's files as cards.
 
 Packing folders:
@@ -361,8 +365,9 @@ and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**
   names any card that couldn't be changed.
 - **Problems** runs the full lint set (decorators, stale translations, legacy placeholders, duplicate extensions,
   icon count, asset ratings, missing alt text, invalid script patterns and regex keys, unresolved judgements, the same
-  sentence in two places (`repeated-text`), pictures loaded from the web (`remote-image-link`, which also catches `//host`
-  links and doesn't report lazy-loading `data-src`)) in a background Worker, a moment after you stop typing. Many problems offer a quick fix. The Worker lives for the page.
+  sentence in two places (`repeated-text`), pictures loaded from the web (`remote-image-link`, which also catches
+  `//host` links and doesn't report lazy-loading `data-src`)) in a background Worker, a moment after you stop typing.
+  Many problems offer a quick fix. The Worker lives for the page.
 - **Pattern tester:** a script's Test panel runs its pattern on sample text in a separate Worker with a 250 ms limit;
   a pattern that takes longer is stopped and reported as "pattern too slow". The sample is capped at 100,000
   characters and the whole reply at 200,000 (output, match text and groups, at most 20 groups per match). Patterns
@@ -519,9 +524,9 @@ Playwright suite too).
 Nothing in the repository publishes on its own; publishing is a manual step.
 
 1. Bump the version in every place that names it: `packages/core/src/version.ts` (`CORE_VERSION`, recorded as the
-   converter in provenance), `packages/cli/src/version.ts` (`CLI_VERSION`, printed by `ccedit --version`) and the
-   `version` of every `package.json` under `packages/` and `apps/`. A test fails if `CLI_VERSION`, the CLI's
-   package.json and `CORE_VERSION` disagree.
+   converter in provenance) and the `version` of every `package.json` under `packages/` and `apps/`. The CLI's
+   `--version` is taken from `packages/cli/package.json` when the bundle is built (`packages/cli/src/version.ts` holds
+   no number). A test fails if the CLI's package.json and `CORE_VERSION` disagree.
 2. Run `pnpm release-check`: build, type-check, both web builds, the tests, `pnpm pack-smoke` (packs the CLI, installs
    the tarball offline into a temporary project, runs `inspect`, `upgrade` and `export` on a test PNG, then `unpack`,
    `diff` and `pack`, checks every input is unchanged and that the repacked card equals a direct export byte for byte)
@@ -540,4 +545,6 @@ README in `packages/cli/README.md`. Neither exists yet, because the repository h
 - Card folders, diff and `--image` (phase 5): `docs/superpowers/specs/2026-11-23-ccedit-phase5-design.md`
 - Library comforts, World Info and two lint rules (phase 6): `docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md`
 - Imports from Agnai, RisuAI and Voxta (phase 7): `docs/superpowers/specs/2026-11-23-ccedit-phase7-design.md`
+- V3.1 round trip, lint off the autosave path and the backlog (phase 8):
+  `docs/superpowers/specs/2026-11-23-ccedit-phase8-design.md`
 - Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
diff --git a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
index c2b2a3c..c60bc73 100644
--- a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
+++ b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
@@ -548,6 +548,16 @@ one, and `--decisions` replays it, before `--guesses` handles whatever is left.
    original the whole file plus the item id; duplicates by sha256 and item id; "from ‹file›" in the list), and one
    CLI output per item named `<base>.<item>.<target>.<ext>`, its provenance and `--force` matching the item id. Chats
    were left out. Detailed in `2026-11-23-ccedit-phase7-design.md`.
+8. **V3.1 round trip, lint off the autosave path, and the backlog.** A V4 field the upgrade derived from a source
+   extension (`variables`, a lorebook entry's leading decorator run) is named in a `derived` list on the object that
+   holds it, so V4 → V3.1 → V4 no longer brings back what the user deleted (the source extension is dropped, with an
+   `info` change). Each lint rule declares `maxSeverity`; `validate(..., { only: "errors" })` runs the schema and the
+   rules that can report an error, and the workspace summary (autosave) uses it while the Problems panel and CLI
+   `validate` still run every rule. Every deferred minor from phases 4 to 7 not already fixed: core (names, lint
+   edge cases and budgets, card-folder checks), workspace (restore and undo rules), web (export dialog, validation
+   client, PWA install, picture dialog, folder import progress) and CLI (the version defined at bundle time, folder
+   safety through links and `..`, `diff` error reporting), plus README line lengths. Detailed in
+   `2026-11-23-ccedit-phase8-design.md`.
 
 Each phase gets its own implementation plan.
 
```

- [ ] **Step 6: Run green, type-check, pack-smoke**

```
npx vitest run packages/cli          # 23 files, 193 tests passed
pnpm typecheck                       # no output errors
pnpm test                            # master + Task 5: 140 files, 2020 passed, 8 skipped; full stack 0 → 5: 143 files, 2133 passed
pnpm pack-smoke                      # ends with "pack-smoke: OK"; no ccedit-pack-smoke-* folder left in the temp dir
```

- [ ] **Step 7: Commit**

```
git add -A
git commit -m "CLI backlog: bundle-time version, licence lookup, link and .. handling, diff errors, tests; README wrap; phase 8 entry in main spec"
```

- [ ] **Step 8: Final verification on the full stack**

Run only after Tasks 0–4 are committed on the same branch (the executor, not a task writer, does this):

```
pnpm install --frozen-lockfile
CI=1 pnpm release-check
```
Expected totals on the full stack 0 → 5: vitest 143 files, 2133 passed; `pack-smoke: OK`; Playwright 80 passed, 4 skipped. Exit 0 after, in order, `pnpm build`, `pnpm typecheck`, both web builds, `pnpm test`, `pnpm pack-smoke` (`pack-smoke: OK`) and the Playwright suite on all four projects. `CI=1` is required (it keeps `vite preview` off the shared port 4173 and makes Playwright start its own server). If a step fails, fix that task, not the check. Also confirm: `git status --short` is clean, `git log --oneline` shows one commit per task and no commit message mentions Claude.

Writer's run (clone `S/try-cli`, master `15f4b37` plus this task only, commit `9e6d2faa20774b3464fa1f3c6ecd017c4befceee`): last lines of the log:
```
  ✓  76 [firefox-offline] › apps/web/e2e/phase4.spec.ts:99:1 › apply a decisions file exported from another card (4.9s)
  ✓  73 [firefox-offline] › apps/web/e2e/phase4.spec.ts:11:1 › a blank card: fill the name, add a picture, export PNG and read it back (6.3s)
  ✓  77 [firefox-offline] › apps/web/e2e/phase6.spec.ts:38:1 › the card list sorts by name by default; another order is remembered (4.5s)
  ✓  79 [firefox-offline] › apps/web/e2e/phase6.spec.ts:58:1 › import a folder: cards at any depth; a .DS_Store and a card folder skipped and counted (4.2s)
  ✓  78 [firefox-offline] › apps/web/e2e/phase6.spec.ts:25:1 › a SillyTavern World Info file is listed as a lorebook read from st-world-info (4.1s)
  ✓  75 [firefox-offline] › apps/web/e2e/phase3.spec.ts:74:1 › the Scripts tab's Test panel runs a pattern in its Worker; a runaway pattern is stopped as too slow (5.4s)
  ✓  80 [firefox-offline] › apps/web/e2e/phase6.spec.ts:87:1 › open a card's picture full size and close it (4.4s)
  ✓  81 [firefox-offline] › apps/web/e2e/phase7.spec.ts:38:1 › a Voxta .voxpak is refused with the way out; the package imported twice names each item already there (4.2s)
  ✓  82 [firefox-offline] › apps/web/e2e/phase7.spec.ts:14:1 › an Agnai character and memory book, a RisuAI lorebook and module, and a Voxta package are listed item by item (4.7s)
  ✓  67 [firefox-offline] › apps/web/e2e/editor.spec.ts:102:1 › import, review, edit and undo, export, back up, reload, restore (13.9s)

  4 skipped
  80 passed (42.8s)
EXIT 0
```

---

## Appendix: what the plan writers ran

**Full stack.** S/plan8/try-stack branch stack: 15f4b37 → 3929b2c (T0) → 3fc0209 (T1) → 4380211 (T2) → fe5375c (T3) → 3fa95f9..59bc7fc (T4, six commits) → 56afb0e (T5), cherry-picked without conflict. `CI=1 pnpm release-check` exit 0 on the first run: 143 files, 2133 tests, pack-smoke OK, Playwright 80 passed, 4 skipped. Each writer replayed its plan text on a fresh checkout of 15f4b37 and got a tree identical to its commits (S = `/tmp/claude-1000/-home-ramccor-repos-character-card-editor/8d0c9097-6f2d-49b5-bc52-a40af4562929/scratchpad/plan8`).

### core8 notes (Tasks 0–2)

Clone `S/try-core` from master `15f4b37`. Commits: Task 0 `3929b2c`, Task 1 `3fc0209`, Task 2 `4380211`. `tasks-core.md` is generated from
those commits (`git show` / `git diff sha^ sha`). Its blocks were applied in order to a fresh `15f4b37` worktree (new files written,
diffs through `git apply`), and the result was diffed against `4380211`: no difference.

### What ran
- Master baseline: `pnpm test` → 136 files, 2004 passed, 8 skipped.
- Task 0. Red: 4 files, 15 failed / 50 passed (`roundtrip-v31.test.ts` fails to load without `ST_SETTINGS`). With the test edits alone on
  master src, the mutation property failed on a `StRisu` card whose variables came back. Green: 4 files, 75 passed (property file run 3×).
  `pnpm typecheck` 0. `pnpm test` → 137 files, 2019 passed, 8 skipped.
- Task 1. Red: 5 files, 59 failed / 60 passed. Green: 5 files, 125 passed. `pnpm typecheck` 0. `pnpm test` → 138 files, 2057 / 8.
- Task 2. Red: 19 failed (items 1–6 and lint-content's `#n` test). Green: 5 files, 252 passed. `pnpm typecheck` 0. `pnpm test` → 139 files, 2083 / 8.
- Not run: web builds and Playwright (no web file changed). The web vitest suites are part of `pnpm test` and pass.

### Stubs
None. Task 1's summary test wraps the real `validate` in `vi.mock("@ccedit/core")` so it can assert the call arguments.

### Decisions (the spec was silent or terse)
- §2 "built from the entry's SillyTavern extension fields" is defined as `ST_SETTINGS` (appendix-f-entries.ts). The record is made when
  any setting gives a line, whether or not F.1 added it now, so re-reading a V3.1 export records it again. Second keys
  (`selectiveLogic`) don't count: they need the V3 `selective`/`secondary_keys` fields, which a V4-born V3.1 entry never has, so they can't
  bring decorators back. The record is never written to V3.1 output (the plan head's "except inside ccedit.v4" is moot: kept-v4 refuses
  own-namespace pointers). It is re-derived on re-lift, so a plain conversion's bytes stay identical, which the 39-item hash table
  checks.
- "Writes the source extension from the current V4 value" (entries): only settings the fields give lines for are touched. If the lines
  agree, nothing changes (this keeps ST's numeric strings). If they differ, the keys are written from the run. If the run lacks them, or
  ST can't say them (`@@reverse_depth`, several placement lines, a non-numeric value), the keys are removed. Lines the user added where
  ST had nothing are not written to ST. Message for the non-empty-run case (spec gives only the removed one):
  `decorators changed in V4; SillyTavern settings written from them: k1, k2; not written: k3`.
- Rejecting the entry judgement must take the record away (§2: "a rejected judgement keeps today's behaviour"). The alternative gets one
  more op, `setOrRemove(<entry>/extensions/ccedit, before)`. Without a fix that would move `editPath` from `/content` to the entry, so
  core `decisions.ts` `editPath` now ignores ops under `/extensions/ccedit` (workspace review and decisions-import tests depend on it).
  Rejecting the mechanical card variables step is impossible (no alternative), so `"variables"` stays with them.
- §3: the 1500 ms bound passes on master too (summary ≈ 250–870 ms there, ≈ 130 ms after), so the red test is the `validate`-call spy.
  "Every lint fixture" means every `found()` call: the helper `checkedValidate` asserts the maxSeverity and `only: "errors"` contract
  on each. `lint-fix.test.ts`'s direct `validate` calls are not wrapped.
- §4.1.1: a mark with no letter or digit before it is dropped anywhere in the name, not only at the start (one regex).
- §4.1.2: a lone `#n` id and a deleted key with a sibling cannot be told apart from the id and the document. A missing path is read as
  a repeat only when pending also holds the same step at the base path; otherwise the warning goes on the parent. Two existing
  lint-content expectations change: `/data/scripts#2` and `/data/tags#10` alone now point at `/data`.
- §4.1.4: the asset order is a new `"assets"` key in `ccedit-folder.json`, written only when the card has assets, as folder paths.
  Listed paths with no file are ignored (the card's own missing-file check still reports them). Older folders without the key pack in
  path order, as before. A control-character path is dropped from the read as well as reported, so it raises no second stray-file.
- §4.1.5: quote-aware scanning also stops `src=` inside a quoted value (`alt="src=//x"`) being reported. That is a fix, but a
  behaviour change.
- §4.1.6: once one place is past the budget, every later place is skipped, even short ones, as the spec's "remaining places" says.
  The lint-text 20,000-entry test now uses one sentence per entry (it was 11 M characters) so it still checks every entry.
- §4.1.7 needed no code. Both are pinned as today's behaviour (`"007"` sorts first and keeps id 7).

### Risks / for the other writers and the executor
- `packages/workspace/src/summary.ts` changes in Task 1 only (as agreed). Task 3 (ws8) must not touch it.
- `decisions.ts` `editPath` is core and shared with web `ReviewPanel` (presets). Its behaviour is unchanged for every judgement that has
  no `extensions/ccedit` op.
- `ccedit-folder.json` gains `"assets"`. CLI and workspace folder code goes through `unpackCard`/`packFolder` (their tests pass). Task 5
  may want one README line on it. Phase 5 spec line 32 shows the old shape.
- Lifted V4 docs of SillyTavern and RisuAI cards now hold `extensions.ccedit.derived`. Web or workspace snapshots of whole V4 documents
  would see it (none failed). `withoutOwn` golden comparisons strip it.
- Task 2's diffs apply on top of Task 1 (`maxSeverity` lines in `repeated-text.ts`, `remote-image-link.ts` and `unresolved-judgement.ts`).

### Notes: ws8 (Task 3, workspace backlog §4.2)

Clone: S/try-ws, one commit on top of 15f4b37: `4ca4a32d375799fdf56504d38b8455626f870f0f`. Output: S/tasks-ws.md.

### What ran
- `pnpm build` (core must be built before vitest resolves `@ccedit/core` in a fresh clone).
- Red: `npx vitest run packages/workspace/test/{history,hardening,authoring}.test.ts` → 5 failed, 54 passed.
- Green: `npx vitest run packages/workspace` → 320 passed.
- `pnpm typecheck` clean; `pnpm test` → 136 files, 2011 passed, 8 skipped. No web/CLI build needed (no web file touched).

### Per item
1. Rename `#hasOriginal` → `#requireOriginal` (3 uses); `backup()` computes `originOf(w.record)` once.
2. `readCard(files, id, format)`: for format < 2 the record's `origin` is dropped (reads as imported). `extractedFrom`
   with origin other than "extracted" fails that card: "card.json has an extractedFrom, but the card wasn't extracted."
   (format 1 backups never had extractedFrom, so one there fails too; chosen as simplest.)
3. Undo:
   - Fallback (target and a newer step both replace the picture): if the newest step is claimed by another pending
     undo, return false and emit a notice. The spec's "notice" had no existing mechanism, so I added a WorkspaceEvent
     member `{ type: "notice"; id; message }` (additive; typecheck of apps/web passes unchanged). The web writer may
     show it (toast) or ignore it; nothing requires web to handle it. Message: "Undo skipped: the newest change is
     being undone by another undo."
   - Redo counted once: the only double count I could find is `History.undoBeneath`, which put the redo step on the
     redo stack with full `entryBytes` even when its `image.before` is the previous step's `image.after` (push()
     counts that buffer once). Now it subtracts the shared buffer. If the finding meant something else, the test
     in history.test.ts ("undoBeneath counts a picture the redo step shares…") is the one to adjust.
   - Empty undo: `if (!target && busy === 0) return false` before the queue. With ops queued it still queues (a
     removal/reload meanwhile still refuses it). Observable only through a parked card (no store read).
4. Tests: read-only createBlank/extractLorebook (store, list, events unchanged); non-array `entries` (already
   behaved: pin only; the existing 3-card summary count in that test became 4); reload-during-write now asserts
   WorkspaceError (already true: pin only).

### Risks / for the executor
- The new fallback test uses a `cardChanged` listener to press the second undo at the instant the second
  replacement's step is recorded; it depends on the queue running the first undo after that op. It passed reliably
  here (several runs); if flaky, hold the second replacement with `PictureGated.holdPicture()` instead.
- Files other tasks touch in packages/workspace: Task 1 owns `summary.ts` and its test (`summary.test.ts`); I did not
  touch either. My tests edit `authoring.test.ts`, `hardening.test.ts`, `history.test.ts`: no other task is expected
  to edit those, but the `entries` summary count (3 → 4) in authoring.test.ts is a hunk to re-apply if one does.
- No stubs used. No Cross-task interface changed; the only new public surface is the `notice` event.

### Notes: web8 (Task 4, web backlog, spec 4.3 items 1 to 6)

Clone: S/try-web, from master 15f4b37. Final commit SHA: c5725173b599368c66454e9fd300500497d43eaf.
Commits: 40db597 (4a), ae1feb0 (4b), 4354cf5 (4c), 46ce50e (4d), 9362018 (4e), c572517 (4f).

### What ran
- `pnpm install --frozen-lockfile`, `pnpm build` (the web tests import the built workspace package).
- Baseline `pnpm vitest run apps/web`: 40 files, 408 passed, 8 skipped. After: 40 files, 423 passed, 8 skipped.
- Per sub-step red/green counts are in tasks-web.md: 4a 36 green (4 red), 4b 29+8+9+10 green (2 red), 4c 13 green (1 red),
  4d picture 14 green (3 red), 4e 22 green (2 red), 4f 15 green (none red, test-only).
- Final: `pnpm typecheck` clean; `pnpm test` 136 files, 2023 passed, 8 skipped; `pnpm build:web` and `pnpm build:offline` build;
  `CI=1 npx playwright test` 80 passed, 4 skipped (the PWA specs, skipped on the non-static projects as before).

### Items already fine today (pinned, not changed)
- Apply decisions `busy`: `useRun().run` catches every error, so `busy` could not stick. The `try/finally` is defence;
  the new decisions-import test pins that a failed apply leaves Apply usable.
- Book-name typing before Extract: `useRun` flushes the buffered fields first, so it already works. New test pins it
  (uses `fireEvent.click` so the input is not blurred and only the flush can commit it).
- Embedded-icon PNG export already worked; the new test pins it.

### Decisions (spec silent or terse)
- Embedded-icon check is keyed on id plus `updatedAt` of the chosen cards without a stored picture (it was ids only), so
  removing the icon while the dialog is open re-checks; Export waits for `iconsSettledFor === iconKey`. The key joins
  id and timestamp with a space (timestamps contain colons).
- "ExtractError messages from a static map": `EXTRACT_BLOCKER_MESSAGE` in `editor/lorebook/book.ts`, equal to the
  workspace messages (a test compares them), so the web code no longer imports `ExtractError` at all.
- Validation: a timeout of request n rejects only n, replaces the Worker, clears the other requests' own timers and gives
  them one shared 30 s timer; when it fires `stop("Validation timed out.")` rejects everything still waiting and ends
  the Worker. The shared timer ends when the waiting set empties. Later requests on the replacement use their own timers
  (they cannot outlive the shared one, which fires first).
- Scripts keys: new pure `rekey(prev, texts)` in `scriptKeys.ts` (+ `Keyed` type); `ScriptsTab` holds it in `useState`
  and calls `setKeyed` during render (React's derived-state pattern), so no ref is written in render.
- PWA: delete the cache on a failed `put` only if `caches.has(CACHE)` was false before the install opened it. A
  same-version cache that already existed is left alone (a test pins it). `sw.ts` now calls `caches.has`; the fake in
  `precache.test.ts` got `has` and a `putFails` option.
- Picture dialog: new optional props `opener` and `restoreFocus` on `PictureDialog` (both accept `undefined` for
  `exactOptionalPropertyTypes`); the old "element focused at open" stays as the last fallback, so callers that pass
  neither behave as before. `CardList` rows carry `data-card-id`; the fallback target is that row's `.thumb-open`
  (else `.card-open`). The refresh re-reads on the card's `imageRev` (as `Thumbnail` does), keeps showing the old
  picture until the new bytes arrive. The Assets tab already refreshes (its previews follow `imageRev`); it only got `opener`.
- Folder progress: only a dropped folder is walked; the `webkitdirectory` picker hands over a ready list, so it has no
  reading phase. `readDropped(entries, hooks?)` takes `{ onFile(count), cancelled() }`; a cancelled walk returns what it
  has and `ImportZone` imports nothing. The Import buttons and the folder input are disabled while reading.
  Cancel reuses the existing `cancelled` ref; it is reset at the start of each walk.
- `picture.test.tsx`: jsdom has no `URL.createObjectURL`, so the file defines placeholder functions in `beforeAll`
  (removed in `afterAll`) and each test uses `vi.spyOn(URL, ...)`, restored in `afterEach`. The other files that still
  stub the URL global (`assets-tab`, `lock-and-page`, `review`, `banners`) are outside the spec's item and untouched.
- `sort.test.tsx`: `clocked()` stamps each import with the day the test sets, so the order no longer depends on how
  many times the workspace reads the clock per import.

### Risks and files other tasks touch
- No file outside `apps/web` was edited. No core, workspace or CLI file is touched, so no cross-task hunks.
- Task 5 (README and main section 13 entry) may want to mention nothing new from here; no user-visible text besides
  "Reading the folder… N files" with Cancel, and "Cancelled while reading the folder. Nothing was imported."
- Playwright must run with `CI=1` (shared port 4173).

### Notes: cli8 (Task 5), clone S/try-cli, commit see tasks-cli.md

### What ran (master 15f4b37 + Task 5 only)
- Red: `npx vitest run packages/cli/test/backlog8 packages/cli/test/readme` -> 8 failed, 8 passed (the passing ones pin
  behaviour the spec asks to have tested: bundle version and licence footer, FIFO `not-a-file`, `--image` via symlink
  and hard link, operand order, diff code-point cut, embedded assets, lorebook entry matching, blocked-link case).
- Green: `npx vitest run packages/cli` 23 files / 193 tests; `pnpm typecheck` clean; `pnpm test` 140 files, 2020 passed,
  8 skipped; `pnpm pack-smoke` OK (no temp folder left); `CI=1 pnpm release-check`: exit 0 (80 Playwright tests passed, 4 skipped; see the end of tasks-cli.md).
- New CLI tests: 4 files (backlog8-version 2, backlog8-folders 7, backlog8-diff 5, readme 1) = 15 tests.

### Decisions
- `--version`: `version.ts` reads `../package.json` unless esbuild `define` supplies `__CCEDIT_VERSION__` (bundle.mjs
  defines it from packages/cli/package.json). The dead branch stays in the bundle (one unused `readFileSync` import).
  README "Releasing" step 1 no longer lists `packages/cli/src/version.ts`.
- Licence lookup: `createRequire(core/package.json).resolve(name)`, then walk up to the dir whose package.json names the
  package (`@noble/hashes` does not export `./package.json`).
- pack-smoke: temp folder removed on failure (reason + command output printed first); input mtime set to 2001-01-01.
- `..` handling: `path.join`/`resolve` collapse `..` lexically, which differs from the system when the name before it is
  a link. New `underDir(dir, ...names)` (text join, in `inputs.ts`) is used for output paths, folder files and the
  card-folder marker; `resolveTarget` no longer calls `resolve()`; `folderBase` uses `realpathSync.native` (the JS
  `realpathSync` also collapses `..`); `findFolders` strips a trailing `/.` textually instead of `resolve()`.
- Link to a folder holding an input: refuses the whole run (spec); a link to anything else still blocks that card only.
- temp-subdirectory `lstat`: tested through a file standing where a folder is needed (`a` and `a/b`); a race that swaps
  in a link cannot be staged in a unit test, the code path is the same check (`isDirectory()` on `lstat`).
- `diff`: link/FIFO problems are returned before `packFolder` is called; a non-`FolderError` becomes
  `diff: <folder>: <message>` (exit 2). No real input makes core throw one today, so the test mocks `packFolder`.
- "Order of refused operands": pinned as the order of the "exists (use --force...)" lines in the refusal, i.e. operand
  order; no behaviour change was needed.
- README: only lines 364-365 were over 120; added a short phase 8 sentence in the intro, two lines under "Writing
  folders" (link/`..` behaviour), the Specs bullet. Task 5 does not describe the V3.1 and lint changes beyond one clause
  in the intro; if Tasks 0-1 want more user-facing text, they should ask Task 5 (the README is Task 5's).

### Risks / for the executor
- Final verification (`CI=1 pnpm release-check`) must run on the full stack 0 -> 5; my run could only cover master + 5.
- Task 5 touches `packages/cli/src/*` and `README.md`/main spec only; Tasks 0-4 do not edit those. The test count in
  "Verify" (2020) is for master + Task 5; the executor's total will be higher.
- `backlog8-version.test.ts` runs `node bundle.mjs` (writes the git-ignored `packages/cli/dist/`); ~1 s.
- Windows: the FIFO test is skipped there; link tests need symlink rights (as the existing safety tests).
- Files other tasks may touch: none of mine.

