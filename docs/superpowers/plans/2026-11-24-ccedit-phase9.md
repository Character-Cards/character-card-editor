# Character Card Editor — Phase 9 (macro tidy and layout lint) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tidy `{{User}}`-style and broken `{{char}}`/`{{user}}` spellings at upgrade, at export and through a lint
quick fix, and add five lint rules for badly laid out cards.

**Architecture:** One pure core module, `packages/core/src/macro-tidy.ts`, finds macro fixes in a text
(`macroFixes`), applies them (`tidyMacros`), lists every text a document replaces macros in (`macroTextsOf`, shared
with `legacy-placeholder`) and tidies a whole document while recording changes (`tidyDocMacros`). The lift calls it
for non-V4 inputs; `layout()` in `write/write.ts` calls it when `WriteOptions.tidyMacros` is set; the workspace, the
web export dialog and CLI `export` pass that option. Six new lint rules are one file each under `validate/rules/`.

**Tech Stack:** unchanged from phase 8 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, React 19.3.1,
Vite 8.3.6, @playwright/test 1.65.0). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-24-ccedit-phase9-design.md` ("§" below), building on the main and phase
2–8 specs.

## Global Constraints

- **Originals are never overwritten.** Export tidy changes the written output only: the workspace copy (`layout()`
  clones it) and the input file are unchanged. Every CLI test runs through `cliKeeping`.
- **Nothing lost silently.** Every rewrite records a change: `macro-tidy.case` (mechanical) and `macro-tidy.broken`
  (judgement, with a "Keep them as written" alternative) at upgrade; `write.tidy-macros` (mechanical) at export.
- **Existing behaviour unchanged except where the spec changes it.** V4 inputs are not rewritten at upgrade.
  `writeCard`/`writeV4` without `tidyMacros` write exactly what they write today (core default off); the golden
  outputs are unchanged (no golden input holds a variant spelling). `legacy-placeholder` reports exactly what it
  reports today.
- **SillyTavern facts** (§2.1, SillyTavern 06bde939f): macro names are matched case-insensitively and whitespace inside
  the braces is skipped, so `{{User}}`/`{{ user }}` are `case` fixes; the registry's names and aliases (the
  `SILLYTAVERN_MACROS` constant, Task 0) are never read as misspellings.
- **No lint rule added here reports `error`**, so none runs on the autosave path (phase 8 §3); the existing
  `max-severity.test.ts` list of error rules is unchanged.
- **Purity.** `packages/core/src` has no `node:`, `process`, `Buffer` or DOM.
- **Test-first.** Each behaviour change starts with a failing test (record the red run).
- **Tooling:** ESM, TypeScript 7.0.2 strict, `.ts`/`.tsx` relative imports, exact pins. Web tasks run both builds and
  `CI=1` Playwright. README lines ≤ 120 characters.
- **Never write into `/home/ramccor/repos/chatbot`, `/home/ramccor/repos/SillyTavern` or `~/Downloads/Chub`.** The
  corpus check (Task 5) reads them only, with a temporary test that is deleted before committing.
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Case variants are tidied at upgrade and at export, with a lint quick fix in the workspace (2026-11-24).
- Broken spellings are a judgement at upgrade, never touched by export (2026-11-24).
- Near-misses of `char`/`user` (`{{char_name}}`, `{{har}}`) count as broken; no general "unknown macro" rule.
- The five layout rules of §3, with the severities there; `greeting-holds-definitions` stays as merged (6,000).

**Plan rulings on the spec (recorded in §8 of the spec by Task 5):**
- `creator_notes` is not a macro text in V4 (§10.2; `MACRO_TEXTS`), so no class checks it; §2.5's mention goes.
- `LintRule.fix` returns one fix per diagnostic, so `entry-never-triggers` offers one quick fix: "use its name as a key"
  (`name`, else `comment`); entries with neither get no fix. "Make it constant" is not offered.
- Export `--format folder` (an editing form) is not tidied; the help says so.
- Messages are fixed in the tasks below; the spec's wording is illustrative.

---

## File map

| File | Task | Responsibility |
|---|---|---|
| `packages/core/src/macro-tidy.ts` (new) | 0, 1 | `SILLYTAVERN_MACROS`, `macroFixes`, `applyMacroFixes`, `tidyMacros`, `describeFixes`, `macroTextsOf`, `cardNameOf`, `tidyDocMacros` |
| `packages/core/src/index.ts` | 0 | export `macro-tidy.ts` |
| `packages/core/src/validate/rules/legacy-placeholder.ts` | 0 | use `macroTextsOf` |
| `packages/core/src/lift/lift.ts` | 1 | call `tidyDocMacros(…, "lift")` for non-V4 forms |
| `fixtures/golden/DIFFERENCES.md` | 1 | the macro tidy as a deliberate difference from the reference converter |
| `packages/core/src/write/write.ts` | 2 | `WriteOptions.tidyMacros`; `layout()` calls `tidyDocMacros(…, "write")` |
| `packages/workspace/src/export.ts`, `workspace.ts` | 2 | `tidyMacros` option through `exportCards`/`previewExport` |
| `apps/web/src/export/ExportDialog.tsx` | 2 | **Tidy macros** checkbox |
| `packages/cli/src/args.ts`, `commands/convert.ts`, `commands/export.ts` | 2 | `--tidy-macros yes\|no` |
| `packages/core/src/validate/rules/macro-spelling.ts` (new) | 3 | lint + quick fix |
| `packages/core/src/validate/rules/{entry-never-triggers,entry-key-too-common,examples-without-start,greeting-empty,entry-empty}.ts` (new) | 4 | layout rules |
| `packages/core/src/validate/lint.ts` | 3, 4 | register |
| README, main spec, phase 9 spec | 5 | docs |

---

### Task 0: `macro-tidy.ts`: finding and applying macro fixes

**Goal:** A pure core module that finds `case` and `broken` spellings of `{{char}}`/`{{user}}` in a text, applies
them, and lists every macro text of a document.

**Files:**
- Create: `packages/core/src/macro-tidy.ts`
- Modify: `packages/core/src/index.ts` (add `export * from "./macro-tidy.ts";`)
- Modify: `packages/core/src/validate/rules/legacy-placeholder.ts` (use `macroTextsOf`)
- Test: `packages/core/test/macro-tidy.test.ts` (new)

**Acceptance Criteria:**
- [ ] Every row of the spelling table in Step 1 gives the fixes shown; SillyTavern macro names, code spans and fences,
      and `{{{char}}}` are left alone.
- [ ] `tidyMacros(text, name, ["case"])` applies case fixes only; `applyMacroFixes` keeps all other text byte for byte.
- [ ] A 200,000-character adversarial text is scanned in under 500 ms.
- [ ] `macroTextsOf` lists the same places `legacy-placeholder` checked; `legacy-placeholder`'s existing tests pass
      unchanged.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/macro-tidy.test.ts test/lint-legacy* test/lint*.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing test** `packages/core/test/macro-tidy.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { applyMacroFixes, describeFixes, macroFixes, macroTextsOf, SILLYTAVERN_MACROS, tidyMacros } from "../src/macro-tidy.ts";
import { card, entry, withEntries } from "./helpers/lint.ts";

const fixes = (text: string, name?: string) => macroFixes(text, name).map((f) => [f.before, f.after, f.kind]);

describe("macroFixes", () => {
  test.each([
    ["{{User}} waves", [["{{User}}", "{{user}}", "case"]]],
    ["{{CHAR}}", [["{{CHAR}}", "{{char}}", "case"]]],
    ["{{ user }}", [["{{ user }}", "{{user}}", "case"]]],
    ["{{user}} and {{char}}", []],
    ["{user}", [["{user}", "{{user}}", "broken"]]],
    ["{{user}", [["{{user}", "{{user}}", "broken"]]],
    ["{user}}", [["{user}}", "{{user}}", "broken"]]],
    ["{{char]", [["{{char]", "{{char}}", "broken"]]],
    ["{{char}]", [["{{char}]", "{{char}}", "broken"]]],
    ["[[Char]]", [["[[Char]]", "{{char}}", "broken"]]],
    ["[char] stays", []],
    ["{{char_name}}", [["{{char_name}}", "{{char}}", "broken"]]],
    ["{{charName}}", [["{{charName}}", "{{char}}", "broken"]]],
    ["{{character}}", [["{{character}}", "{{char}}", "broken"]]],
    ["{{users}}", [["{{users}}", "{{user}}", "broken"]]],
    ["{{username}}", [["{{username}}", "{{user}}", "broken"]]],
    ["{{har}}", [["{{har}}", "{{char}}", "broken"]]],
    ["{{cahr}}", [["{{cahr}}", "{{char}}", "broken"]]],
    ["{{chat}}", [["{{chat}}", "{{char}}", "broken"]]],
    ["{{use}}", [["{{use}}", "{{user}}", "broken"]]],
    ["{{time}} {{date}} {{random}} {{charPrompt}} {{char_version}} {{persona}}", []],
    ["{{weather}}", []],
    ["{{{char}}}", []],
    ["`{{User}}` and ```\n{user}\n``` stay", []],
    ["`unclosed {{User}}", [["{{User}}", "{{user}}", "case"]]],
  ] as const)("%s", (text, expected) => {
    expect(fixes(text)).toEqual(expected);
  });

  test("the card's own name written as a macro is {{char}}, unless it is a SillyTavern macro", () => {
    expect(fixes("{{Brenda}} smiles", "Brenda")).toEqual([["{{Brenda}}", "{{char}}", "broken"]]);
    expect(fixes("{{brenda}}", " brenda ")).toEqual([["{{brenda}}", "{{char}}", "broken"]]);
    expect(fixes("{{Brenda}}")).toEqual([]);
    expect(fixes("{{time}}", "Time")).toEqual([]);
  });

  test("offsets point at the spelling; fixes are in order and never overlap", () => {
    const text = "a {{User}} b {char} c";
    const f = macroFixes(text);
    expect(f.map((x) => x.at)).toEqual([2, 13]);
    for (const x of f) expect(text.slice(x.at, x.at + x.before.length)).toBe(x.before);
  });

  test("SILLYTAVERN_MACROS is lower case and holds char and user", () => {
    for (const n of SILLYTAVERN_MACROS) expect(n).toBe(n.toLowerCase());
    expect(SILLYTAVERN_MACROS.has("char") && SILLYTAVERN_MACROS.has("user") && SILLYTAVERN_MACROS.has("charprompt")).toBe(true);
    expect(SILLYTAVERN_MACROS.has("chat")).toBe(false);
  });

  test("a 200,000-character adversarial text is scanned quickly", () => {
    const nasty = "{{".repeat(30_000) + "`".repeat(30_000) + "[[a".repeat(20_000) + "{u".repeat(20_000);
    const start = performance.now();
    macroFixes(nasty);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("tidyMacros and applyMacroFixes", () => {
  test("kinds filter what is applied; other text is kept byte for byte", () => {
    const text = "Hi {{User}}, I'm {char}. ✨ {{user}}";
    expect(tidyMacros(text, undefined, ["case"]).text).toBe("Hi {{user}}, I'm {char}. ✨ {{user}}");
    expect(tidyMacros(text, undefined, ["broken"]).text).toBe("Hi {{User}}, I'm {{char}}. ✨ {{user}}");
    expect(tidyMacros(text).text).toBe("Hi {{user}}, I'm {{char}}. ✨ {{user}}");
    expect(tidyMacros("plain").fixes).toEqual([]);
    expect(applyMacroFixes(text, [])).toBe(text);
  });

  test("describeFixes lists distinct spellings, at most three, then a count", () => {
    expect(describeFixes(macroFixes("{{User}} {{User}} {{CHAR}}"))).toBe("{{User}} → {{user}}, {{CHAR}} → {{char}}");
    expect(describeFixes(macroFixes("{{User}} {{USER}} {{Char}} {{CHAR}} {{ user }}"))).toBe("{{User}} → {{user}}, {{USER}} → {{user}}, {{Char}} → {{char}}, and 2 more");
  });
});

describe("macroTextsOf", () => {
  test("card fields, greetings, depth prompt, localisations, entry content and entry localisations", () => {
    const doc = withEntries(entry({ id: "a", content: "x", localizations: { fr: { content: "y" } } }));
    Object.assign(doc.data as Record<string, unknown>, {
      description: "d", first_mes: "f", alternate_greetings: ["g0", 5], creator_notes: "not a macro text",
      depth_prompt: { prompt: "p", depth: 4 }, localizations: { de: { description: "dd" } },
    });
    // The lift gives empty-string defaults to some fields; only the texts set here are non-empty.
    expect(macroTextsOf(doc, "card").filter((t) => t.text !== "").map((t) => [t.path, t.key])).toEqual([
      ["/data/description", "description"], ["/data/first_mes", "first_mes"],
      ["/data/alternate_greetings/0", "alternate_greetings"], ["/data/depth_prompt/prompt", "depth_prompt"],
      ["/data/localizations/de/description", "description"],
      ["/data/character_book/entries/0/content", "content"],
      ["/data/character_book/entries/0/localizations/fr/content", "content"],
    ]);
    expect(macroTextsOf(card({ description: 3 }), "card").some((t) => t.path === "/data/description")).toBe(false);
  });
});
```

(The order in the `macroTextsOf` expectation follows `MACRO_TEXTS` then `INDEXED_LISTS` then `depth_prompt`, per
holder, as `legacy-placeholder` walks today.)

- [ ] **Step 2: Run it and record the failure**

Run: `pnpm --filter @ccedit/core exec vitest run test/macro-tidy.test.ts`
Expected: FAIL (cannot resolve `../src/macro-tidy.ts`).

- [ ] **Step 3: Write `packages/core/src/macro-tidy.ts`**

```ts
import { dictOf, INDEXED_LISTS, isObject, type JsonObject } from "./json.ts";
import { MACRO_TEXTS } from "./lift/card.ts";
import type { Recorder } from "./recorder.ts";
import { getAt, parsePointer, pointer } from "./patch.ts";
import { cardData, entriesOf } from "./validate/walk.ts";

/** Every macro name and alias SillyTavern registers (public/scripts/macros/, SillyTavern 06bde939f), lower case. A
 * name here is never read as a misspelling of char or user (phase 9 §2.1). */
export const SILLYTAVERN_MACROS: ReadonlySet<string> = new Set([
  "addglobalvar", "addvar", "allchatrange", "banned", "char", "charcreatornotes", "chardepthprompt", "chardescription",
  "charfirstmessage", "charifnotgroup", "charinstruction", "charpersonality", "charprompt", "charscenario",
  "char_version", "charversion", "comment", "creatornotes", "currentswipeid", "date", "datetimeformat", "decglobalvar",
  "decvar", "deleteglobalvar", "deletevar", "description", "else", "firstdisplayedmessageid", "firstincludedmessageid",
  "flushglobalvar", "flushvar", "getglobalvar", "getglobalvarindex", "getglobalvarkey", "getvar", "getvarindex",
  "getvarkey", "globalvarexists", "greeting", "group", "groupnotmuted", "hasextension", "hasglobalvar", "hasvar",
  "idle_duration", "idleduration", "if", "incglobalvar", "incvar", "input", "ismobile", "isodate", "isotime",
  "lastcharmessage", "lastgenerationtype", "lastmessage", "lastmessageid", "lastswipeid", "lastusermessage",
  "maxcontext", "maxcontexttokens", "maxprompt", "maxprompttokens", "maxresponse", "maxresponsetokens", "mesexamples",
  "mesexamplesraw", "model", "newline", "noop", "notchar", "original", "outlet", "persona", "personality", "pick",
  "random", "reverse", "roll", "scenario", "setglobalvar", "setglobalvarindex", "setglobalvarkey", "setvar",
  "setvarindex", "setvarkey", "space", "systemprompt", "time", "timediff", "trim", "user", "varexists", "version",
  "weekday",
]);

export type MacroFixKind = "case" | "broken";

/** One spelling to rewrite: `before` at UTF-16 offset `at` becomes `after` ({{char}} or {{user}}). */
export interface MacroFix {
  at: number;
  before: string;
  after: string;
  kind: MacroFixKind;
}

/** Names that are clearly meant as char or user (phase 9 §2.2). */
const NEAR: ReadonlyMap<string, "char" | "user"> = new Map([
  ["char_name", "char"], ["charname", "char"], ["character", "char"], ["chars", "char"],
  ["user_name", "user"], ["username", "user"], ["users", "user"], ["persona_name", "user"],
]);

/** Code (fenced, then inline) is matched first and skipped; then an opening (`{{`, `{`, `[[`) not preceded by `{`, a
 * name, and a closing. One left-to-right pass; no nested quantifiers. */
const SCAN = /```[\s\S]*?(?:```|$)|`[^`\n]*`|(?<!\{)(\{\{|\{|\[\[)[ \t]*([A-Za-z_][A-Za-z0-9_]*)[ \t]*(\}\}|\}\]|\]\]|\]|\})/g;

/** True when a and b differ by one insertion, deletion, substitution or swap of neighbours. */
function oneEdit(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
    if (diff.length === 1) return true;
    const [i, j] = diff;
    return diff.length === 2 && j === i! + 1 && a[i!] === b[j] && a[j] === b[i!];
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < long.length; i++) if (short === long.slice(0, i) + long.slice(i + 1)) return true;
  return false;
}

/** The macro a name stands for, or undefined. */
function targetOf(name: string, cardName: string | undefined): "char" | "user" | undefined {
  const n = name.toLowerCase();
  if (n === "char" || n === "user") return n;
  if (SILLYTAVERN_MACROS.has(n)) return undefined;
  const near = NEAR.get(n);
  if (near) return near;
  if (oneEdit(n, "char")) return "char";
  if (oneEdit(n, "user")) return "user";
  if (cardName !== undefined && n === cardName.trim().toLowerCase()) return "char";
  return undefined;
}

/** The case and broken spellings of {{char}} and {{user}} in `text`, in order (phase 9 §2.2). `cardName`: the card's
 * name, whose `{{Name}}` form is read as {{char}}. */
export function macroFixes(text: string, cardName?: string): MacroFix[] {
  const out: MacroFix[] = [];
  for (const m of text.matchAll(SCAN)) {
    const [whole, open, name, close] = m;
    if (open === undefined || name === undefined) continue;
    const target = targetOf(name, cardName);
    if (!target) continue;
    const after = `{{${target}}}`;
    const word = name.toLowerCase() === target;
    let kind: MacroFixKind | undefined;
    if (open === "{{" && close === "}}") kind = word ? (whole === after ? undefined : "case") : "broken";
    else if (word && (open === "{{" || (open === "{" && (close === "}" || close === "}}")) || (open === "[[" && close === "]]"))) kind = "broken";
    if (kind) out.push({ at: m.index, before: whole, after, kind });
  }
  return out;
}

/** `text` with each fix's `before` replaced by its `after`; everything else unchanged. */
export function applyMacroFixes(text: string, fixes: readonly MacroFix[]): string {
  let out = "";
  let last = 0;
  for (const f of [...fixes].sort((a, b) => a.at - b.at)) {
    out += text.slice(last, f.at) + f.after;
    last = f.at + f.before.length;
  }
  return out + text.slice(last);
}

/** `text` with its fixes of `kinds` applied, and those fixes. */
export function tidyMacros(text: string, cardName?: string, kinds: readonly MacroFixKind[] = ["case", "broken"]): { text: string; fixes: MacroFix[] } {
  const fixes = macroFixes(text, cardName).filter((f) => kinds.includes(f.kind));
  return { text: fixes.length ? applyMacroFixes(text, fixes) : text, fixes };
}

/** "{{User}} → {{user}}, {user} → {{user}}": the distinct spellings, at most three, then ", and N more". */
export function describeFixes(fixes: readonly MacroFix[]): string {
  const pairs = [...new Set(fixes.map((f) => `${f.before} → ${f.after}`))];
  return pairs.length > 3 ? `${pairs.slice(0, 3).join(", ")}, and ${pairs.length - 3} more` : pairs.join(", ");
}

/** A text V4 replaces macros in (main §10.2): its pointer, the key that holds it, and the text. */
export interface MacroText {
  path: string;
  key: string;
  text: string;
}

/** Every string a document replaces macros in: per holder (data, then each localisation) MACRO_TEXTS, the greeting
 * lists' items and depth_prompt.prompt; then each lorebook entry's content and its localisations' content. */
export function macroTextsOf(doc: JsonObject, kind: "card" | "lorebook"): MacroText[] {
  const out: MacroText[] = [];
  const take = (path: string, key: string, v: unknown) => {
    if (typeof v === "string") out.push({ path, key, text: v });
  };
  const data = cardData(doc, kind);
  if (data) {
    const holders: [string[], JsonObject][] = [[["data"], data]];
    for (const [tag, loc] of Object.entries(dictOf(data.localizations))) if (isObject(loc)) holders.push([["data", "localizations", tag], loc]);
    for (const [at, holder] of holders) {
      for (const key of MACRO_TEXTS) take(pointer(...at, key), key, holder[key]);
      for (const key of INDEXED_LISTS) {
        const list = holder[key];
        if (Array.isArray(list)) list.forEach((g, i) => take(pointer(...at, key, i), key, g));
      }
      if (isObject(holder.depth_prompt)) take(pointer(...at, "depth_prompt", "prompt"), "depth_prompt", holder.depth_prompt.prompt);
    }
  }
  for (const { entry, path } of entriesOf(doc, kind)) {
    take(`${path}/content`, "content", entry.content);
    for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
      if (isObject(loc)) take(`${path}${pointer("localizations", tag, "content")}`, "content", loc.content);
    }
  }
  return out;
}

/** The card's name (for `{{Name}}` → {{char}}), or undefined for a lorebook or a card without one. */
export const cardNameOf = (doc: JsonObject, kind: "card" | "lorebook"): string | undefined => {
  const name = cardData(doc, kind)?.name;
  return typeof name === "string" && name.trim() !== "" ? name : undefined;
};

/** Writes `value` at `path` (an existing string in `doc`). */
function put(doc: JsonObject, path: string, value: string): void {
  const segs = parsePointer(path);
  const parent = getAt(doc, pointer(...segs.slice(0, -1))) as JsonObject | string[];
  (parent as Record<string, unknown>)[segs.at(-1)!] = value;
}

/**
 * Tidies the macros of every macro text of `doc` in place and records it (phase 9 §2.3, §2.4).
 * "lift": case fixes as one mechanical change per text (step macro-tidy.case), then broken fixes as one judgement
 * per text (step macro-tidy.broken) whose alternative restores the text. "write": case fixes only (step
 * write.tidy-macros).
 */
export function tidyDocMacros(doc: JsonObject, kind: "card" | "lorebook", rec: Recorder, mode: "lift" | "write"): void {
  const name = cardNameOf(doc, kind);
  for (const { path, text } of macroTextsOf(doc, kind)) {
    const cased = tidyMacros(text, name, ["case"]);
    if (cased.fixes.length) {
      put(doc, path, cased.text);
      rec.add({ step: mode === "lift" ? "macro-tidy.case" : "write.tidy-macros", kind: "mechanical", path, before: text,
        after: cased.text, specRef: mode === "lift" ? "phase 9 §2.3" : "phase 9 §2.4",
        message: `Macros were written in their usual form: ${describeFixes(cased.fixes)}.` });
    }
    if (mode === "write") continue;
    const broken = tidyMacros(cased.text, name, ["broken"]);
    if (broken.fixes.length) {
      put(doc, path, broken.text);
      rec.add({ step: "macro-tidy.broken", kind: "judgement", path, before: cased.text, after: broken.text,
        specRef: "phase 9 §2.3", message: `These look like misspelt macros and were changed: ${describeFixes(broken.fixes)}.`,
        alternatives: [{ label: "Keep them as written", apply: [{ op: "replace", path, value: cased.text }] }] });
    }
  }
}
```

If importing `MACRO_TEXTS` from `lift/card.ts` creates an import cycle (`tsc` or Vitest reports one, or a value is
`undefined` at load), move `MACRO_TEXTS` into `macro-tidy.ts`, re-export it from `lift/card.ts`
(`export { MACRO_TEXTS } from "../macro-tidy.ts";`) and note it in the report.

- [ ] **Step 4: Point `legacy-placeholder` at `macroTextsOf`**

In `packages/core/src/validate/rules/legacy-placeholder.ts`, replace the body of `texts()` with:

```ts
function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, string][] {
  return macroTextsOf(doc, kind).filter((t) => LEGACY.test(t.text)).map((t) => [t.path, t.text]);
}
```

and its imports with what it still uses (`macroTextsOf` from `../../macro-tidy.ts`, `getAt`, `macros`, `Diagnostic`,
`LintRule`, `JsonObject`).

- [ ] **Step 5: Export from core.** Add `export * from "./macro-tidy.ts";` to `packages/core/src/index.ts`.

- [ ] **Step 6: Run the tests green**

Run: `pnpm --filter @ccedit/core exec vitest run test/macro-tidy.test.ts test/lint-*.test.ts` → all pass.
Then `pnpm typecheck` and `pnpm test` once.

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/macro-tidy.ts packages/core/src/index.ts packages/core/src/validate/rules/legacy-placeholder.ts packages/core/test/macro-tidy.test.ts
git commit -m "core: macro-tidy finds and applies {{char}}/{{user}} spelling fixes"
```

---

### Task 1: Upgrade tidies macros (§2.3)

**Goal:** Lifting a non-V4 card or lorebook tidies its macros: case fixes as mechanical changes, broken ones as
judgements that can be rejected.

**Files:**
- Modify: `packages/core/src/lift/lift.ts` (before `restoreKeptV4`)
- Modify: `fixtures/golden/DIFFERENCES.md` (one entry)
- Test: `packages/core/test/lift-macro-tidy.test.ts` (new)

**Acceptance Criteria:**
- [ ] A V2/V3 card with `{{User}}` in `first_mes` and `{char}` in `description` gives one `macro-tidy.case`
      mechanical change and one `macro-tidy.broken` judgement with the messages below; the lifted text is tidied.
- [ ] `applyGuesses(doc, report, "reject")` restores the broken spelling and keeps the case fix.
- [ ] Entry content of a V3 lorebook and of a card's book is tidied; `{{Brenda}}` on a card named Brenda becomes
      `{{char}}`.
- [ ] A V4 card and a V4 lorebook are not rewritten and record no `macro-tidy.*` change.
- [ ] The golden tests pass unchanged.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/lift-macro-tidy.test.ts test/golden*.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing test** `packages/core/test/lift-macro-tidy.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { applyGuesses } from "../src/lift/file.ts";
import { liftJson } from "../src/lift/lift.ts";
import type { JsonObject } from "../src/json.ts";

const v3 = (data: JsonObject) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Brenda", ...data } });
const steps = (changes: { step: string }[]) => changes.filter((c) => c.step.startsWith("macro-tidy"));

describe("upgrade tidies macros", () => {
  test("case fixes are mechanical, broken ones a judgement; the text is tidied", () => {
    const { doc, report } = liftJson(v3({ first_mes: "Hi {{User}}!", description: "{char} and {{Brenda}} and {{USER}}" }));
    const data = doc.data as JsonObject;
    expect(data.first_mes).toBe("Hi {{user}}!");
    expect(data.description).toBe("{{char}} and {{char}} and {{user}}");
    expect(steps(report.changes).map((c) => [c.step, c.kind, c.path, c.message])).toEqual([
      ["macro-tidy.case", "mechanical", "/data/description", "Macros were written in their usual form: {{USER}} → {{user}}."],
      ["macro-tidy.broken", "judgement", "/data/description", "These look like misspelt macros and were changed: {char} → {{char}}, {{Brenda}} → {{char}}."],
      ["macro-tidy.case", "mechanical", "/data/first_mes", "Macros were written in their usual form: {{User}} → {{user}}."],
    ]);
  });

  test("rejecting the judgement restores the broken spelling and keeps the case fix", () => {
    const { doc, report } = liftJson(v3({ description: "{char} {{USER}}" }));
    const rejected = applyGuesses(doc, report, "reject");
    expect((rejected.data as JsonObject).description).toBe("{char} {{user}}");
  });

  test("lorebook entries are tidied, in a card's book and in a standalone V3 lorebook", () => {
    const entry = { keys: ["k"], content: "{{User}} meets {user}", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };
    const card = liftJson(v3({ character_book: { entries: [entry], extensions: {} } }));
    expect(((((card.doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!).content).toBe("{{user}} meets {{user}}");
    const book = liftJson({ spec: "lorebook_v3", data: { name: "B", entries: [entry], extensions: {} } });
    expect((((book.doc.data as JsonObject).entries as JsonObject[])[0]!).content).toBe("{{user}} meets {{user}}");
    expect(steps(book.report.changes).map((c) => c.path)).toEqual(["/data/entries/0/content", "/data/entries/0/content"]);
  });

  test("V4 inputs are not rewritten", () => {
    const four = liftJson(v3({ first_mes: "x" })).doc;
    (four.data as JsonObject).first_mes = "Hi {{User}} {user}";
    const again = liftJson(four);
    expect((again.doc.data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
    expect(steps(again.report.changes)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it and record the failure** (`first_mes` is still `"Hi {{User}}!"`).

Run: `pnpm --filter @ccedit/core exec vitest run test/lift-macro-tidy.test.ts` → FAIL.

- [ ] **Step 3: Call the tidy in `liftJson`.** In `packages/core/src/lift/lift.ts` add
`import { tidyDocMacros } from "../macro-tidy.ts";` and, immediately before the line
`// Last, so kept scripts go back between the ones Appendix F read from SillyTavern's form.`, insert:

```ts
  if (form !== "v4" && form !== "lorebook-v4") tidyDocMacros(doc, detected.kind, rec, "lift");
```

- [ ] **Step 4: Record the difference** — append to `fixtures/golden/DIFFERENCES.md` (same style as its other
entries):

```markdown
- **Macro tidy (phase 9 §2.3).** ccedit writes `{{User}}`, `{{ CHAR }}` and the like as `{{user}}`/`{{char}}`
  (mechanical, `macro-tidy.case`) and rewrites broken spellings such as `{user}` or `{{char_name}}` as a judgement
  (`macro-tidy.broken`). The reference converter does neither; no golden input holds such a spelling.
```

- [ ] **Step 5: Run green.** The new test, the golden tests, then `pnpm typecheck` and `pnpm test` once. If any
existing test now sees an extra `macro-tidy.*` change, it held a variant spelling: update that test's expectation
only when the new change is exactly what §2.3 asks for, and list each such test in the report.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/lift/lift.ts packages/core/test/lift-macro-tidy.test.ts fixtures/golden/DIFFERENCES.md
git commit -m "upgrade: tidy {{char}}/{{user}} spellings (case mechanical, broken as a judgement)"
```

---

### Task 2: Export option "Tidy macros" (core, workspace, web, CLI) (§2.4)

**Goal:** Export can tidy case spellings in what it writes, on by default in the web dialog and CLI `export`, never
changing the workspace copy or the input.

**Files:**
- Modify: `packages/core/src/write/write.ts` (`WriteOptions`, `layout()`)
- Modify: `packages/workspace/src/export.ts` (`ExportOptions`, `cardOptions`), `packages/workspace/src/workspace.ts`
  (`exportCards`, `previewExport` option types)
- Modify: `apps/web/src/export/ExportDialog.tsx`
- Modify: `packages/cli/src/args.ts`, `packages/cli/src/commands/convert.ts`, `packages/cli/src/commands/export.ts`
- Test: `packages/core/test/write-tidy.test.ts` (new), `packages/workspace/test/export-tidy.test.ts` (new),
  `apps/web/test/ExportDialog.test.tsx` (two tests), `packages/cli/test/export.test.ts` (two tests)

**Acceptance Criteria:**
- [ ] `writeCard(…, { target, tidyMacros: true })` writes `{{user}}` for `{{User}}`, records a `write.tidy-macros`
      mechanical change per text, leaves broken spellings and the passed document unchanged; without the option the
      bytes equal today's.
- [ ] With `target: "v4+v31"` the V3.1 card is tidied too.
- [ ] The workspace export with `tidyMacros: true` tidies the file and its preview lists the change; the stored card
      still holds `{{User}}`.
- [ ] The web dialog shows **Tidy macros** checked; unchecking it exports `{{User}}` unchanged.
- [ ] `ccedit export` tidies by default, `--tidy-macros no` doesn't, `--tidy-macros maybe` is refused with
      "--tidy-macros maybe is not one of yes, no"; `upgrade` and `unpack` don't take the option.

**Verify:** `pnpm test` and `pnpm build:web && pnpm build:offline && CI=1 npx playwright test` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests.**

`packages/core/test/write-tidy.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { writeCard } from "../src/write/write.ts";
import type { JsonObject } from "../src/json.ts";

const four = () => {
  const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "M" } }).doc;
  Object.assign(doc.data as JsonObject, { first_mes: "Hi {{User}} {user}", description: "{{CHAR}}" });
  return doc;
};
const decode = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as JsonObject;
const empty = { assets: {} };

describe("export tidy", () => {
  test("case fixes only, recorded; the passed document is unchanged", () => {
    const doc = four();
    const w = writeCard(doc, empty, "json", { target: "v4", tidyMacros: true });
    const data = decode(w.bytes).data as JsonObject;
    expect(data.first_mes).toBe("Hi {{user}} {user}");
    expect(data.description).toBe("{{char}}");
    expect(w.changes.filter((c) => c.step === "write.tidy-macros").map((c) => [c.kind, c.path, c.message])).toEqual([
      ["mechanical", "/data/description", "Macros were written in their usual form: {{CHAR}} → {{char}}."],
      ["mechanical", "/data/first_mes", "Macros were written in their usual form: {{User}} → {{user}}."],
    ]);
    expect((doc.data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
  });

  test("off by default: the bytes are today's", () => {
    const doc = four();
    expect(writeCard(doc, empty, "json", { target: "v4" }).bytes).toEqual(writeCard(doc, empty, "json", { target: "v4", tidyMacros: false }).bytes);
    expect((decode(writeCard(doc, empty, "json", { target: "v4" }).bytes).data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
  });

  test("the V3.1 card is tidied too", () => {
    const w = writeCard(four(), empty, "json", { target: "v31", tidyMacros: true });
    expect((decode(w.bytes).data as JsonObject).first_mes).toBe("Hi {{user}} {user}");
  });
});
```

(`Binaries` may require more fields than `assets`; build `empty` the way `packages/core/test/write-targets.test.ts`
builds an empty one and note it.)

`packages/workspace/test/export-tidy.test.ts` — follow the setup of the existing export tests in
`packages/workspace/test/items.test.ts` (open a memory workspace, import a V4 JSON card whose `first_mes` is
`"Hi {{User}}"`):

```ts
test("tidyMacros: the file is tidied, the preview lists it, the stored card is not", async () => {
  // ws, id: a memory workspace and an imported V4 card with first_mes "Hi {{User}}" (as items.test.ts sets one up)
  const preview = await ws.previewExport(id, { format: "json", target: "v4", tidyMacros: true });
  expect(preview.some((c) => c.step === "write.tidy-macros" && c.path === "/data/first_mes")).toBe(true);
  const r = await ws.exportCards([id], { format: "json", target: "v4", provenance: false, tidyMacros: true });
  expect(JSON.parse(new TextDecoder().decode(r.files[0]!.bytes)).data.first_mes).toBe("Hi {{user}}");
  expect(((await ws.getCard(id))!.card.data as Record<string, unknown>).first_mes).toBe("Hi {{User}}");
  const off = await ws.exportCards([id], { format: "json", target: "v4", provenance: false });
  expect(JSON.parse(new TextDecoder().decode(off.files[0]!.bytes)).data.first_mes).toBe("Hi {{User}}");
});
```

(Use the workspace's real accessor for a stored card and the real shape of `ExportResult.files` as the existing
export tests do; keep the four assertions.)

`apps/web/test/ExportDialog.test.tsx` — add inside `describe("ExportDialog", …)`, with
`const UNTIDY = { spec: "chara_card_v4", spec_version: "4.0", data: … }` built by lifting MINIMAL and setting
`first_mes: "Hi {{User}}"` (`liftJson` from `@ccedit/core`, then `JSON.stringify`-able object):

```ts
  test("Tidy macros is on by default and tidies the download", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["untidy.json", UNTIDY]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    expect(within(dialog).getByLabelText(/Tidy macros/)).toHaveProperty("checked", true);
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1])).data.first_mes).toBe("Hi {{user}}");
  });

  test("Tidy macros off leaves the spelling as written", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["untidy.json", UNTIDY]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText(/Tidy macros/));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1])).data.first_mes).toBe("Hi {{User}}");
  });
```

`packages/cli/test/export.test.ts` — add inside `describe("export", …)`:

```ts
  test("--tidy-macros: yes by default, no leaves the text, other values are refused", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.first_mes = "Hi {{User}} {user}"));
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v4")).code).toBe(0);
    const tidied = JSON.parse(await readFile(join(w.outDir, "four.v4.json"), "utf8")) as JsonObject;
    expect((tidied.data as JsonObject).first_mes).toBe("Hi {{user}} {user}");
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v4", "--tidy-macros", "no", "--force")).code).toBe(0);
    const kept = JSON.parse(await readFile(join(w.outDir, "four.v4.json"), "utf8")) as JsonObject;
    expect((kept.data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
    const bad = await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--tidy-macros", "maybe");
    expect(bad.code).toBe(2);
    expect(bad.out + bad.err).toMatch(/--tidy-macros maybe is not one of yes, no/);
  });

  test("upgrade and unpack don't take --tidy-macros", async () => {
    const w = await workspace();
    for (const command of ["upgrade", "unpack"]) {
      const r = await cliKeeping(all(w), command, w.files.plain, "-o", w.outDir, "--tidy-macros", "no");
      expect(r.code, command).toBe(2);
    }
  });
```

(Use the exit code and output field names `cliKeeping` really returns for a refused option, as other refusal tests in
`packages/cli/test` do; if the output file name for `--target v4` differs, use the one the first export test uses.)

- [ ] **Step 2: Run them and record the failures.**

- [ ] **Step 3: Core.** In `packages/core/src/write/write.ts`:

```ts
export interface WriteOptions {
  provenance?: Provenance;
  /** Write {{User}}, {{ CHAR }} and the like as {{user}} and {{char}} (case fixes only; phase 9 §2.4). Default off. */
  tidyMacros?: boolean;
}
```

and in `layout()`, right after `if (options.provenance) withProvenance(doc, options.provenance);`:

```ts
  if (options.tidyMacros) tidyDocMacros(doc, doc.spec === "lorebook_v4" ? "lorebook" : "card", rec, "write");
```

with `import { tidyDocMacros } from "../macro-tidy.ts";`.

- [ ] **Step 4: Workspace.** In `packages/workspace/src/export.ts` add to `ExportOptions`:

```ts
  /** Tidy {{User}}-style macro spellings in the written files (core WriteOptions.tidyMacros). Default off. */
  tidyMacros?: boolean;
```

and to `cardOptions`'s returned object: `...(options.tidyMacros ? { tidyMacros: true } : {}),`. In
`packages/workspace/src/workspace.ts` add `tidyMacros?: boolean` to the inline option types of `exportCards` and
`previewExport` (they pass `options` through unchanged).

- [ ] **Step 5: Web.** In `apps/web/src/export/ExportDialog.tsx`:
  - `const [tidyMacros, setTidyMacros] = useState(true);` beside `provenance`;
  - pass `tidyMacros` in both the `previewExport` and the `exportCards` option objects, and add it to the preview
    effect's dependency list;
  - after the provenance `<label>`:

```tsx
          <label>
            <input type="checkbox" checked={tidyMacros} onChange={(e) => setTidyMacros(e.target.checked)} />
            Tidy macros (write {"{{User}}"} as {"{{user}}"})
          </label>
```

- [ ] **Step 6: CLI.**
  - `packages/cli/src/args.ts`: add `tidyMacros: string;` to `ConvertArgs` (doc: "export only: yes or no"); in the
    options object add `...(command === "export" ? { "tidy-macros": { type: "string", default: "yes" } } as const : {}),`;
    widen the cast of `values` with `"tidy-macros"?: string`; return `tidyMacros: v["tidy-macros"] ?? "yes"`.
  - `packages/cli/src/commands/convert.ts`, `checkOptions`: after the `--v4-only` check,
    `if (command === "export" && !["yes", "no"].includes(opts.tidyMacros)) return \`--tidy-macros ${opts.tidyMacros} is not one of yes, no\`;`.
    In the `writeCard(...)` call add `...(command.name === "export" && opts.tidyMacros === "yes" ? { tidyMacros: true } : {})`
    (use the variable that holds the command at that point).
  - `packages/cli/src/commands/export.ts` HELP, after the `--no-provenance` line:

```
  --tidy-macros yes|no             write {{User}}, {{ CHAR }} and the like as {{user}} and {{char}} (default yes;
                                   not for --format folder); the inputs are never changed
```

- [ ] **Step 7: Run green:** `pnpm typecheck`, `pnpm test`, `pnpm build:web && pnpm build:offline`,
`CI=1 npx playwright test`. If the CLI's `readme.test.ts` checks help text against README, also add the option to the
README usage line for `ccedit export` (README line 53) and keep lines ≤ 120 characters.

- [ ] **Step 8: Commit**

```bash
git add packages/core/src/write/write.ts packages/core/test/write-tidy.test.ts packages/workspace/src/export.ts packages/workspace/src/workspace.ts packages/workspace/test/export-tidy.test.ts apps/web/src/export/ExportDialog.tsx apps/web/test/ExportDialog.test.tsx packages/cli/src/args.ts packages/cli/src/commands/convert.ts packages/cli/src/commands/export.ts packages/cli/test/export.test.ts README.md
git commit -m "export: Tidy macros option (web checkbox, ccedit export --tidy-macros), on by default"
```

---

### Task 3: Lint `macro-spelling` (§2.5)

**Goal:** Problems reports case spellings (info) and broken ones (warning) per text, each with a quick fix.

**Files:**
- Create: `packages/core/src/validate/rules/macro-spelling.ts`
- Modify: `packages/core/src/validate/lint.ts` (register after `greetingHoldsDefinitions`)
- Test: `packages/core/test/lint-macro-spelling.test.ts` (new)

**Acceptance Criteria:**
- [ ] `{{User}}` gives info "{{User}} works, but is usually written {{user}}."; `{user}` gives warning "{user} isn't a
      macro; frontends show it as written. Did you mean {{user}}?"; more of a kind add " (and N more)".
- [ ] Each quick fix rewrites only its kind in that text; after both, the rule reports nothing.
- [ ] In `system_prompt` and `post_history_instructions` broken spellings are not reported; case ones are.
- [ ] Entry content and localisations are checked; a lorebook document is checked.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/lint-macro-spelling.test.ts test/max-severity.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing test** `packages/core/test/lint-macro-spelling.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { quickFix, RULES } from "../src/validate/index.ts";
import { book, card, entry, fixAll, found, withEntries } from "./helpers/lint.ts";

const ID = "macro-spelling";

describe("macro-spelling", () => {
  test("declares warning", () => expect(RULES.find((r) => r.id === ID)!.maxSeverity).toBe("warning"));

  test("broken is a warning, case an info, one each per text, counting the rest", () => {
    expect(found(card({ first_mes: "{user} {{User}} {{CHAR}} {char}" }), ID)).toEqual([
      { rule: ID, severity: "warning", path: "/data/first_mes", message: "{user} isn't a macro; frontends show it as written. Did you mean {{user}}? (and 1 more)" },
      { rule: ID, severity: "info", path: "/data/first_mes", message: "{{User}} works, but is usually written {{user}}. (and 1 more)" },
    ]);
    expect(found(card({ first_mes: "{{user}} and {{char}}" }), ID)).toEqual([]);
  });

  test("each quick fix rewrites its own kind only; both together leave nothing", () => {
    const doc = card({ first_mes: "{user} {{User}}" });
    const [warning, info] = found(doc, ID);
    expect(quickFix(doc, "card", warning!)).toEqual([{ op: "replace", path: "/data/first_mes", value: "{{user}} {{User}}" }]);
    expect(quickFix(doc, "card", info!)).toEqual([{ op: "replace", path: "/data/first_mes", value: "{user} {{user}}" }]);
    expect(found(fixAll(doc, ID), ID)).toEqual([]);
  });

  test("system_prompt and post_history_instructions: case only", () => {
    const doc = card({ system_prompt: "Write {user} as {{User}}.", post_history_instructions: "{char}" });
    expect(found(doc, ID).map((d) => [d.path, d.severity])).toEqual([["/data/system_prompt", "info"]]);
  });

  test("entries and lorebooks; the card name form", () => {
    const doc = withEntries(entry({ id: "a", content: "{{M}} waves" }));
    expect(found(doc, ID).map((d) => [d.path, d.message])).toEqual([
      ["/data/character_book/entries/0/content", "{{M}} isn't a macro; frontends show it as written. Did you mean {{char}}?"],
    ]);
    expect(found(book(entry({ id: "b", content: "{{USER}}" })), ID, "lorebook").map((d) => d.severity)).toEqual(["info"]);
  });
});
```

(The `card()` helper's card is named "M", so `{{M}}` is its name form.)

- [ ] **Step 2: Run it and record the failure.**

- [ ] **Step 3: Write `packages/core/src/validate/rules/macro-spelling.ts`**

```ts
import { cardNameOf, macroFixes, macroTextsOf, tidyMacros, type MacroFix, type MacroFixKind } from "../../macro-tidy.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt } from "../../patch.ts";
import type { LintRule } from "../rule.ts";

const ID = "macro-spelling";
/** Creators write about macros here, so only case spellings are reported (phase 9 §2.5). */
const CASE_ONLY = new Set(["system_prompt", "post_history_instructions"]);

const more = (fixes: readonly MacroFix[]): string => (fixes.length > 1 ? ` (and ${fixes.length - 1} more)` : "");

/** The kinds this rule reports for a text held under `key`. */
const kindsFor = (key: string): MacroFixKind[] => (CASE_ONLY.has(key) ? ["case"] : ["case", "broken"]);

/** {{User}}-style spellings (info) and broken ones such as {user} or {{char_name}} (warning) in the texts V4 replaces
 * macros in (phase 9 §2.5). Each has a quick fix that rewrites that kind in that text. */
export const macroSpelling: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const name = cardNameOf(doc, kind);
    const out: Diagnostic[] = [];
    for (const { path, key, text } of macroTextsOf(doc, kind)) {
      const fixes = macroFixes(text, name).filter((f) => kindsFor(key).includes(f.kind));
      const broken = fixes.filter((f) => f.kind === "broken");
      const cased = fixes.filter((f) => f.kind === "case");
      if (broken.length) {
        out.push({ rule: ID, severity: "warning", path,
          message: `${broken[0]!.before} isn't a macro; frontends show it as written. Did you mean ${broken[0]!.after}?${more(broken)}` });
      }
      if (cased.length) {
        out.push({ rule: ID, severity: "info", path, message: `${cased[0]!.before} works, but is usually written ${cased[0]!.after}.${more(cased)}` });
      }
    }
    return out;
  },
  fix(doc, kind, d) {
    const place = macroTextsOf(doc, kind).find((t) => t.path === d.path);
    const text = getAt(doc, d.path);
    if (!place || typeof text !== "string") return undefined;
    const wanted: MacroFixKind = d.severity === "warning" ? "broken" : "case";
    if (!kindsFor(place.key).includes(wanted)) return undefined;
    const tidied = tidyMacros(text, cardNameOf(doc, kind), [wanted]);
    return tidied.fixes.length ? [{ op: "replace", path: d.path, value: tidied.text }] : undefined;
  },
};
```

- [ ] **Step 4: Register** — in `lint.ts` import `macroSpelling` and add it to `RULES` after `greetingHoldsDefinitions`.

- [ ] **Step 5: Run green**, then `pnpm typecheck` and `pnpm test` once. If a fixture-corpus test
(`max-severity.test.ts`, CLI `inspect-validate.test.ts`) now lists a `macro-spelling` diagnostic, check the fixture
really holds such a spelling; update only those expectations and list them in the report.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/validate/rules/macro-spelling.ts packages/core/src/validate/lint.ts packages/core/test/lint-macro-spelling.test.ts
git commit -m "lint: macro-spelling ({{User}} info, broken spellings warning) with quick fixes"
```

---

### Task 4: Five layout rules (§3)

**Goal:** `entry-never-triggers`, `entry-key-too-common`, `examples-without-start`, `greeting-empty` and `entry-empty`.

**Files:**
- Create: `packages/core/src/validate/rules/entry-never-triggers.ts`, `entry-key-too-common.ts`,
  `examples-without-start.ts`, `greeting-empty.ts`, `entry-empty.ts`
- Modify: `packages/core/src/validate/lint.ts` (register after `macroSpelling`, in that order)
- Test: `packages/core/test/lint-layout.test.ts` (new)

**Acceptance Criteria:**
- [ ] Each rule fires on its fixture with the exact message below and is quiet on the quiet fixtures.
- [ ] `entry-never-triggers` skips disabled, constant, `@@activate`, `@@additional_keys` and `extensions.vectorized`
      entries; its quick fix sets `keys` to `[name]` (else `[comment]`); no name or comment → no fix.
- [ ] `entry-key-too-common` reports `I`, `it`, `%`, `69`, `The` and not `城`, `성곽`, `Ann`, regex-entry keys, or
      keys of disabled/constant entries.
- [ ] `examples-without-start`'s fix prepends `<START>\n`; `<start>` in any case counts.
- [ ] All six phase 9 rules on a card with a 20,000-entry lorebook finish in under 1,500 ms.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/lint-layout.test.ts test/max-severity.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing test** `packages/core/test/lint-layout.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { quickFix, RULES } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";
import { book, card, entry, found, withEntries } from "./helpers/lint.ts";

const severity = (id: string) => RULES.find((r) => r.id === id)!.maxSeverity;

describe("entry-never-triggers (warning)", () => {
  const ID = "entry-never-triggers";
  test("an enabled entry with no keys and not constant", () => {
    expect(severity(ID)).toBe("warning");
    const doc = withEntries(entry({ id: "a", name: "The Keep", keys: [" ", ""], content: "A keep." }));
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/character_book/entries/0",
      message: "This entry has no keys and isn't constant, so it never comes into the chat." }]);
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toEqual([{ op: "replace", path: "/data/character_book/entries/0/keys", value: ["The Keep"] }]);
  });
  test("comment when there is no name; neither → no fix", () => {
    const withComment = withEntries(entry({ id: "a", comment: "Old mill", content: "x" }));
    expect(quickFix(withComment, "card", found(withComment, ID)[0]!)).toEqual([{ op: "replace", path: "/data/character_book/entries/0/keys", value: ["Old mill"] }]);
    const bare = withEntries(entry({ id: "a", content: "x" }));
    expect(quickFix(bare, "card", found(bare, ID)[0]!)).toBeUndefined();
  });
  test("quiet: keys, constant, disabled, @@activate, @@additional_keys, vectorized", () => {
    for (const e of [
      entry({ id: "a", keys: ["k"] }), entry({ id: "b", constant: true }), entry({ id: "c", enabled: false }),
      entry({ id: "d", content: "@@activate\nx" }), entry({ id: "e", content: "@@additional_keys mill\nx" }),
      entry({ id: "f", extensions: { vectorized: true } }),
    ]) expect(found(withEntries(e), ID), JSON.stringify(e)).toEqual([]);
    expect(found(book(entry({ id: "g" })), ID, "lorebook")).toHaveLength(1);
  });
});

describe("entry-key-too-common (warning)", () => {
  const ID = "entry-key-too-common";
  test("common words and one- or two-character Latin, digit or symbol keys; one diagnostic per key", () => {
    expect(severity(ID)).toBe("warning");
    const doc = withEntries(entry({ id: "a", keys: ["I", "it", "%", "69", "The", "Ann", "城", "성곽", "castle"] }));
    expect(found(doc, ID).map((d) => [d.path, d.message])).toEqual([
      ["/data/character_book/entries/0/keys/0", "The key \"I\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/1", "The key \"it\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/2", "The key \"%\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/3", "The key \"69\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/4", "The key \"The\" matches almost every message, so this entry comes in nearly all the time."],
    ]);
  });
  test("quiet: regex entries, disabled and constant entries", () => {
    for (const e of [entry({ id: "a", keys: ["it"], use_regex: true }), entry({ id: "b", keys: ["it"], enabled: false }), entry({ id: "c", keys: ["it"], constant: true })]) {
      expect(found(withEntries(e), ID)).toEqual([]);
    }
  });
});

describe("examples-without-start (info)", () => {
  const ID = "examples-without-start";
  test("text with no <START> line; the fix puts one on top", () => {
    expect(severity(ID)).toBe("info");
    const doc = card({ mes_example: "{{char}}: Hello." });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "info", path: "/data/mes_example",
      message: "SillyTavern reads example dialogue as blocks that each begin with <START>; this has none, so it's read as one block." }]);
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toEqual([{ op: "replace", path: "/data/mes_example", value: "<START>\n{{char}}: Hello." }]);
  });
  test("quiet: blank, <START> in any case, not a string", () => {
    for (const v of ["", "  \n", "<start>\n{{char}}: Hi", "intro\n  <START>  \nx", 7]) expect(found(card({ mes_example: v }), ID)).toEqual([]);
  });
});

describe("greeting-empty (info)", () => {
  const ID = "greeting-empty";
  test("no first message and no alternate greeting", () => {
    expect(severity(ID)).toBe("info");
    expect(found(card({ first_mes: "  ", alternate_greetings: ["", " "] }), ID)).toEqual([{ rule: ID, severity: "info",
      path: "/data/first_mes", message: "The chat starts with no message from the character." }]);
    expect(found(card({ first_mes: "", alternate_greetings: ["Hi."] }), ID)).toEqual([]);
    expect(found(card({ first_mes: "Hi." }), ID)).toEqual([]);
    expect(found(book(), ID, "lorebook")).toEqual([]);
  });
});

describe("entry-empty (info)", () => {
  const ID = "entry-empty";
  test("no text after the decorator run", () => {
    expect(severity(ID)).toBe("info");
    const doc = withEntries(entry({ id: "a", keys: ["k"], content: "@@depth 2\n\n  " }), entry({ id: "b", keys: ["k"], content: "x" }), entry({ id: "c", keys: ["k"], content: "", enabled: false }));
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "info", path: "/data/character_book/entries/0/content", message: "This entry adds no text when it fires." }]);
  });
});

test("the six phase 9 rules on a 20,000-entry lorebook finish under 1,500 ms", () => {
  const entries: JsonObject[] = Array.from({ length: 20_000 }, (_, i) => entry({ id: `e${i}`, keys: [`key ${i}`, "it"], content: `{{User}} meets {char} ${i}` }));
  const doc = withEntries(...entries);
  const ids = ["macro-spelling", "entry-never-triggers", "entry-key-too-common", "examples-without-start", "greeting-empty", "entry-empty"];
  const start = performance.now();
  for (const id of ids) RULES.find((r) => r.id === id)!.check(doc, "card", {});
  expect(performance.now() - start).toBeLessThan(1500);
});
```

- [ ] **Step 2: Run it and record the failure.**

- [ ] **Step 3: Write the rules.**

`entry-never-triggers.ts`:

```ts
import { decoratorName, splitV4 } from "../../decorators.ts";
import { isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "entry-never-triggers";

/** The decorators of an entry's leading run. */
const decoratorsOf = (content: unknown): string[] =>
  typeof content === "string" ? splitV4(content).run.map(decoratorName).filter((n): n is string => n !== null) : [];

/** An enabled entry with no non-blank key, no @@additional_keys, not constant, no @@activate and not vectorized can
 * never come into the chat (phase 9 §3.1). The fix makes its name (else its comment) its key. */
export const entryNeverTriggers: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.enabled === false || entry.constant === true) continue;
      if (listed(entry.keys).some((k) => typeof k === "string" && k.trim() !== "")) continue;
      const decorators = decoratorsOf(entry.content);
      if (decorators.includes("activate") || decorators.includes("additional_keys")) continue;
      if (isObject(entry.extensions) && entry.extensions.vectorized === true) continue;
      out.push({ rule: ID, severity: "warning", path, message: "This entry has no keys and isn't constant, so it never comes into the chat." });
    }
    return out;
  },
  fix(doc, _kind, d) {
    const entry = getAt(doc, d.path);
    if (!isObject(entry)) return undefined;
    const label = [entry.name, entry.comment].find((v): v is string => typeof v === "string" && v.trim() !== "");
    return label === undefined ? undefined : [{ op: "replace", path: `${d.path}/keys`, value: [label.trim()] }];
  },
};
```

(If `entry.keys` can be absent, use `op: "add"`; V4 entries always have `keys`, so `replace` is right — keep it unless a
test shows otherwise. If `decoratorName` takes a different argument or returns a different shape, adapt the
one-liner and say so.)

`entry-key-too-common.ts`:

```ts
import { listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "entry-key-too-common";
/** English words nearly every message holds (phase 9 §3.2). */
const COMMON = new Set([
  "i", "me", "my", "mine", "you", "your", "yours", "he", "him", "his", "she", "her", "hers", "it", "its", "we", "us",
  "our", "they", "them", "their", "a", "an", "the", "is", "are", "was", "were", "be", "been", "am", "do", "does", "did",
  "have", "has", "had", "and", "or", "but", "if", "so", "of", "to", "in", "on", "at", "for", "with", "as", "by",
  "from", "not", "no", "yes", "ok", "oh", "this", "that", "there", "here", "what", "who", "how", "why", "when", "where",
]);
/** One or two characters with no letter outside Latin, Greek and Cyrillic (so 城 or 성곽 are never short). */
const SHORT = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{S}]{1,2}$/u;

/** A key that matches almost every message (phase 9 §3.2): one diagnostic per key, no fix. */
export const entryKeyTooCommon: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.enabled === false || entry.constant === true || entry.use_regex === true) continue;
      listed(entry.keys).forEach((k, i) => {
        if (typeof k !== "string") return;
        const key = k.trim();
        if (key === "" || !(COMMON.has(key.toLowerCase()) || SHORT.test(key))) return;
        out.push({ rule: ID, severity: "warning", path: `${path}/keys/${i}`,
          message: `The key ${JSON.stringify(key)} matches almost every message, so this entry comes in nearly all the time.` });
      });
    }
    return out;
  },
};
```

`examples-without-start.ts`:

```ts
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "examples-without-start";
const START = /^[ \t]*<start>[ \t]*$/im;

/** Example dialogue with no <START> line is read as one block (phase 9 §3.3); the fix puts one on top. */
export const examplesWithoutStart: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const text = cardData(doc, kind)?.mes_example;
    if (typeof text !== "string" || text.trim() === "" || START.test(text)) return [];
    return [{ rule: ID, severity: "info", path: "/data/mes_example",
      message: "SillyTavern reads example dialogue as blocks that each begin with <START>; this has none, so it's read as one block." }];
  },
  fix(doc, kind, d) {
    const text = cardData(doc, kind)?.mes_example;
    if (d.path !== "/data/mes_example" || typeof text !== "string" || START.test(text)) return undefined;
    return [{ op: "replace", path: d.path, value: `<START>\n${text}` }];
  },
};
```

`greeting-empty.ts`:

```ts
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "greeting-empty";
const filled = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";

/** No first message and no alternate greeting: the chat starts empty (phase 9 §3.4). Advice: some cards mean it. */
export const greetingEmpty: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data || filled(data.first_mes)) return [];
    if (Array.isArray(data.alternate_greetings) && data.alternate_greetings.some(filled)) return [];
    return [{ rule: ID, severity: "info", path: "/data/first_mes", message: "The chat starts with no message from the character." }];
  },
};
```

`entry-empty.ts`:

```ts
import { splitV4 } from "../../decorators.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "entry-empty";

/** An enabled entry whose content after its decorator run is blank (phase 9 §3.5). */
export const entryEmpty: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.enabled === false || typeof entry.content !== "string") continue;
      if (splitV4(entry.content).body.trim() === "") out.push({ rule: ID, severity: "info", path: `${path}/content`, message: "This entry adds no text when it fires." });
    }
    return out;
  },
};
```

- [ ] **Step 4: Register** the five in `lint.ts`, after `macroSpelling`, in the order above.

- [ ] **Step 5: Run green**, then `pnpm typecheck` and `pnpm test` once. Existing fixtures may now show these rules
(an entry with `keys: []` in a test helper, a card with no greeting): update only expectations that list every
diagnostic of a fixture, only where the new diagnostic is what §3 asks for, and list each in the report. The `entry()`
helper's default has `keys: []`, so tests that filter by rule id are unaffected.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/validate/rules/entry-never-triggers.ts packages/core/src/validate/rules/entry-key-too-common.ts packages/core/src/validate/rules/examples-without-start.ts packages/core/src/validate/rules/greeting-empty.ts packages/core/src/validate/rules/entry-empty.ts packages/core/src/validate/lint.ts packages/core/test/lint-layout.test.ts
git commit -m "lint: entry-never-triggers, entry-key-too-common, examples-without-start, greeting-empty, entry-empty"
```

---

### Task 5: Docs, corpus check, final verification (§4, §5)

**Goal:** The docs describe the tidy and the six rules, the spec records the plan's rulings, and the corpus check shows
the warnings have no false positives in a sample.

**Files:**
- Modify: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (rule table: six rows; §13: a phase 9
  entry)
- Modify: `docs/superpowers/specs/2026-11-24-ccedit-phase9-design.md` (new §8 "Plan rulings", §2.5 `creator_notes`
  sentence removed)
- Modify: `README.md` (Problems list; the export dialog's **Tidy macros**; CLI export `--tidy-macros`; upgrade's macro
  tidy)
- Temporary, not committed: `packages/core/test/zz-corpus.test.ts`

**Acceptance Criteria:**
- [ ] The rule table has rows for `macro-spelling`, `entry-never-triggers`, `entry-key-too-common`,
      `examples-without-start`, `greeting-empty`, `entry-empty` with the severities and fixes above.
- [ ] README names the six rules in the Problems list, describes **Tidy macros** and `--tidy-macros`, and says the
      upgrade tidies macros; every README line ≤ 120 characters.
- [ ] The phase 9 spec has §8 with the four plan rulings from this plan's header.
- [ ] The corpus check ran over `/home/ramccor/repos/SillyTavern/data` and `/home/ramccor/Downloads/Chub` (read only):
      the report has, per new rule, the hit count and 10 sampled hits (or all, if fewer) with a true/false-positive
      verdict each; the temporary test file is deleted.
- [ ] `CI=1 pnpm release-check` passes.

**Verify:** `CI=1 pnpm release-check` → passes; `git status --short` shows no `zz-corpus` file

**Steps:**

- [ ] **Step 1: Main spec rule table** — after the `greeting-holds-definitions` row, add:

```markdown
| `macro-spelling`: "‹spelling› works, but is usually written {{user}}." (info) or "‹spelling› isn't a macro; frontends show it as written. Did you mean {{char}}?" (warning), " (and N more)" when a text holds more — case spellings (`{{User}}`, `{{ CHAR }}`) and broken ones (`{user}`, `{{user}`, `[[char]]`, `{{char_name}}`, a one-letter slip that isn't a SillyTavern macro, the card's own name as a macro) in the texts V4 replaces macros in; broken ones aren't reported in system_prompt or post_history_instructions | warning | phase 9 §2.5 | tidy that kind in that text |
| `entry-never-triggers`: "This entry has no keys and isn't constant, so it never comes into the chat." — enabled, no non-blank key, no `@@additional_keys`, not constant, no `@@activate`, not vectorized | warning | phase 9 §3 | use its name (else comment) as its key |
| `entry-key-too-common`: "The key "‹key›" matches almost every message, so this entry comes in nearly all the time." — a common English word, or one or two Latin, Greek, Cyrillic, digit or symbol characters; not for regex, disabled or constant entries | warning | phase 9 §3 | none |
| `examples-without-start`: "SillyTavern reads example dialogue as blocks that each begin with <START>; this has none, so it's read as one block." | info | phase 9 §3 | put `<START>` on top |
| `greeting-empty`: "The chat starts with no message from the character." — no first message and no alternate greeting | info | phase 9 §3 | none |
| `entry-empty`: "This entry adds no text when it fires." — an enabled entry with no text after its decorators | info | phase 9 §3 | none |
```

and in §13 a phase 9 entry in the style of the phase 8 one: macro tidy at upgrade (case mechanical, broken a
judgement), the export **Tidy macros** option (`--tidy-macros`), and the six lint rules.

- [ ] **Step 2: Phase 9 spec** — in §2.5 delete the sentence about `creator_notes`; replace with "Checked texts: as
§2.3; in `system_prompt` and `post_history_instructions` only case spellings are reported." Add before §7 (renumber
nothing else; call it §8 at the end of the file):

```markdown
## 8. Plan rulings

- `creator_notes` is not a macro text in V4 (main §10.2), so no class checks it.
- `LintRule.fix` gives one fix per diagnostic: `entry-never-triggers` offers "use its name (else comment) as its key"
  only; an entry with neither has no fix.
- Export with `--format folder` (an editing form) is not tidied.
- The plan fixes the exact messages; the wording in §2–3 is illustrative.
```

- [ ] **Step 3: README.** In the Problems paragraph (the one listing `repeated-text`, `remote-image-link`,
`greeting-holds-definitions`), add: misspelt or oddly written macros (`macro-spelling`), lorebook entries that never
fire (`entry-never-triggers`) or fire on nearly every message (`entry-key-too-common`), example dialogue without
`<START>` (`examples-without-start`), cards with no greeting (`greeting-empty`) and empty entries (`entry-empty`).
In the export dialog paragraph, add **Tidy macros** (on by default: `{{User}}` → `{{user}}` in the written file only).
In the CLI export usage (line 53) add `[--tidy-macros yes|no]` and one sentence in the export section. In the upgrade
section, one sentence: the upgrade writes `{{User}}`-style macros as `{{user}}`, and rewrites broken spellings such as
`{user}` as a judgement you can reject. Check `awk 'length>120' README.md` prints nothing and the CLI `readme.test.ts`
passes.

- [ ] **Step 4: Corpus check (read only, not committed).** Create `packages/core/test/zz-corpus.test.ts`:

```ts
import { appendFileSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";
import { liftFileItems } from "../src/lift/file.ts";
import { validate } from "../src/validate/index.ts";

const OUT = process.env.CORPUS_OUT!;
const RULES = ["macro-spelling", "entry-never-triggers", "entry-key-too-common", "examples-without-start", "greeting-empty", "entry-empty"];
test("corpus", () => {
  writeFileSync(OUT, "");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
    if (f === "node_modules" || f.startsWith(".")) return [];
    const p = join(d, f);
    const s = statSync(p);
    return s.isDirectory() ? walk(p) : /\.(png|json|charx)$/i.test(f) && s.size < 30e6 ? [p] : [];
  });
  const counts = Object.fromEntries(RULES.map((r) => [r, 0]));
  for (const root of ["/home/ramccor/repos/SillyTavern/data", "/home/ramccor/Downloads/Chub"]) for (const f of walk(root)) {
    try {
      for (const it of liftFileItems(readFileSync(f), f)) {
        for (const d of validate(it.doc, it.kind)) {
          if (!RULES.includes(d.rule)) continue;
          counts[d.rule]!++;
          appendFileSync(OUT, `${d.rule}\t${f}\t${d.path}\t${d.message}\n`);
        }
      }
    } catch { /* unreadable files are not this check's concern */ }
  }
  appendFileSync(OUT, `COUNTS ${JSON.stringify(counts)}\n`);
}, 900_000);
```

Run `CORPUS_OUT=<scratch path> pnpm --filter @ccedit/core exec vitest run test/zz-corpus.test.ts`, delete the file,
then sample 10 hits per rule (or all if fewer), open each hit's text (read only) and judge true/false positive. Note
that the lift already tidied macros, so `macro-spelling` hits on lifted cards are only V4 inputs' spellings and
broken ones in case-only fields — expect few. Put counts and verdicts in the report. A warning rule with a false
positive in the sample: stop and report it (the controller rules on it) rather than changing the rule.

- [ ] **Step 5: Final verification:** `CI=1 pnpm release-check`.

- [ ] **Step 6: Commit**

```bash
git add README.md docs/superpowers/specs/2026-11-22-character-card-editor-design.md docs/superpowers/specs/2026-11-24-ccedit-phase9-design.md
git commit -m "docs: phase 9 macro tidy and layout lint"
```

---

## Self-review

- Spec coverage: §2.1–2.2 → Task 0; §2.3 → Task 1; §2.4 → Task 2; §2.5 → Task 3; §3 → Task 4; §4 tests → Tasks 0–4
  (20,000-entry bound in Task 4, 200,000-character bound in Task 0), corpus check → Task 5; §5 docs → Task 5.
- Names used across tasks: `macroFixes`, `applyMacroFixes`, `tidyMacros`, `describeFixes`, `macroTextsOf`,
  `cardNameOf`, `tidyDocMacros`, `SILLYTAVERN_MACROS`, `MacroFix`, `MacroFixKind` (Task 0) — used unchanged in Tasks
  1–3. Steps `macro-tidy.case`, `macro-tidy.broken`, `write.tidy-macros`. Option `tidyMacros` (core, workspace, web);
  CLI `--tidy-macros yes|no` → `ConvertArgs.tidyMacros`.
