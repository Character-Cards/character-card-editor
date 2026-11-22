# Character Card Editor — Phase 1 (Core + CLI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pure TypeScript library (`@ccedit/core`) that reads every character card form in use (V1, V2, V3, V3 + 3.1, V4; JSON, PNG/APNG, CHARX), lifts it to Card V4 with a reviewable change report, validates it, and writes V4 JSON/PNG/CHARX. Plus a Node CLI (`ccedit`) with `inspect`, `validate` and `upgrade` that batch-upgrades a folder of cards without ever touching the originals.

**Architecture:** pnpm workspace with two packages. `packages/core` is DOM-free and Node-free (it will also run in the browser in phase 2): containers → detect → lift (ordered steps, each recording `Change`s) → validate → write. The lift's §13 behaviour is a line-for-line port of the spec-only layer of `../chatbot/companion/card_v4.py` (`v3_as_v4`, `v4_entry` and helpers), and a golden-fixture suite generated from that Python code pins parity. Appendix F readings (SillyTavern and RisuAI settings) are TS-only steps that are switched on by default and recorded as *judgement* changes. `packages/cli` is a thin Node shell over core.

**Tech Stack:** Node.js 26 (current LTS), TypeScript 7.0.2 (native compiler, `tsc -b`), pnpm 10, Vitest 5.1.1, fast-check 4.11.0, Ajv 8.20.0 (JSON Schema 2020-12), fflate 0.8.3 (zip), @noble/hashes 2.4.0 (SHA-256).

**Spec:** `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`. Card format: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md` ("§" refers to it), `CHANGES_V4.md` beside it. Python reference: `../chatbot/companion/card_v4.py` lines 39-357.

## Global Constraints

- **Runtime and language:** Node `>=26`, ESM only (`"type": "module"`), TypeScript 7.0.2 with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly` (so no `enum`, no `namespace`, no constructor parameter properties). Relative imports use the `.ts` extension; `rewriteRelativeImportExtensions` turns them into `.js` on emit.
- **Exact dependency versions** (no ranges): typescript 7.0.2, vitest 5.1.1, fast-check 4.11.0, @types/node 26.6.6, ajv 8.20.0, fflate 0.8.3, @noble/hashes 2.4.0.
- **Core purity:** `packages/core/src` imports no `node:` module and uses no `process`, `Buffer`, `document`, `window` or `localStorage`. Allowed globals: `TextEncoder`, `TextDecoder`, `structuredClone`, `Uint8Array.fromBase64` / `.toBase64`. A test enforces this (Task 0).
- **Originals are never overwritten** (spec goal 8). The CLI never writes to, replaces, renames or deletes an input file, and no flag turns this off. Every output is a new file named `<base>.<target>.<ext>`.
- **Unknown data survives.** Every key the converter does not define is carried through unchanged, and `extensions` content is never altered, except for (a) moving V3.1's standard keys out of a V3 card's `extensions` (§13.3) and (b) this editor's own namespace `extensions.ccedit`.
- **Nothing lost silently.** A value the conversion has to drop is recorded as a `loss` change and kept, keyed by its source JSON Pointer, under `extensions.ccedit.original` of the object it came from (card `data`, the lorebook, or the entry).
- **Golden parity:** `liftJson(input, { appendixF: false })` must deep-equal the Python `v3_as_v4(input)` for every corpus input, after removing `ccedit` keys from every `extensions` object.
- **Judgement changes never overlap:** no two judgements in one report patch the same path or a path inside another's. Each judgement's `alternatives[0]` is the plain §13 result (or the value before the step for §13's own readings).
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- "node current lts typescript v7+": Node 26 LTS and TypeScript 7.0.2.
- Browser app plus CLI on one shared TS core; phase 1 is core + CLI.
- Write targets are V4, V4 + V3.1 companion, and pure V3.1. Only V4 is in phase 1.
- Upgrade report with per-change review: mechanical changes are applied, judgements get accept/reject/edit, and the CLI's `--guesses accept|reject|fail` defaults to `fail`.
- Port the Python converter and pin parity with golden fixtures; the generator lives in this repo and changes nothing in chatbot.
- Cards rest as V4.
- The editor/conversion never overwrites the original cards.

## File Structure

```
package.json                       workspace root: scripts, pinned dev deps, engines
pnpm-workspace.yaml
tsconfig.base.json                 shared compiler options
vitest.config.ts                   one test run for all packages; aliases @ccedit/core to source
.gitignore
README.md                          usage of the CLI and how to regenerate fixtures (Task 15)
schemas/                           vendored V4 schemas + SOURCE.md (Task 11)
tools/
  vendor-schemas.mjs               copies schemas from chatbot, generates core/src/validate/schemas.generated.ts
  golden/gen_golden.py             runs chatbot's card_v4.py over fixtures/golden/inputs
fixtures/golden/
  inputs/*.json                    corpus (Task 7)
  fingerprint-texts.json
  expected/*.v4.json, *.v31.json, fingerprints.json   generated
  MANIFEST.json                    chatbot commit the expectations came from
  DIFFERENCES.md                   intentional TS/Python differences
packages/core/
  package.json, tsconfig.json, tsconfig.test.json
  src/index.ts                     public API re-exports
  src/version.ts                   CORE_VERSION
  src/json.ts                      Json types and the null/shape helpers the port needs
  src/patch.ts                     JSON Pointer + minimal JSON Patch
  src/model.ts                     Change, Candidate, UpgradeReport, SourceForm, Binaries, Diagnostic
  src/recorder.ts                  Recorder (collects changes) + keepOriginal
  src/errors.ts                    ReadError, WriteError
  src/text.ts                      fingerprint, languageTag, macros, parseNumber
  src/decorators.ts                gatherV3, splitV4, joinContent, withoutDecorators, line + list parsing
  src/container/png.ts             PNG chunk read/write, CRC32, tEXt
  src/container/unpack.ts          bytes → payloads + binaries (PNG/APNG/CHARX/JSON)
  src/detect.ts                    which form a JSON object is
  src/lift/pov.ts                  readPov, povTags, liftedNotes
  src/lift/entry.ts                v4Entry (port of v4_entry)
  src/lift/book.ts                 convertBook (shared by cards and lorebook files)
  src/lift/card.ts                 v1AsV3, tidy, v3AsV4 (port of v3_as_v4), readV4
  src/lift/appendix-f-entries.ts   SillyTavern entry settings (F.1)
  src/lift/appendix-f-card.ts      RisuAI licence and variables (F.2), scripts (F.3)
  src/lift/lift.ts                 liftJson, liftFile, applyGuesses
  src/validate/schemas.generated.ts  generated
  src/validate/schema.ts           Ajv validators → Diagnostic[]
  src/validate/lint.ts             lint registry + entry-id rule
  src/validate/index.ts            validate()
  src/write/write.ts               writeV4 (json/png/charx), embedded assets, provenance
  test/**                          one test file per module, plus helpers/png.ts
packages/cli/
  package.json, tsconfig.json, tsconfig.test.json
  src/main.ts                      bin entry: run(argv, io)
  src/io.ts                        Io interface (stdout/stderr writers)
  src/inputs.ts                    expand files/dirs into input list
  src/safety.ts                    planOutputs: output naming + never-overwrite checks
  src/report.ts                    JSON/Markdown upgrade reports
  src/commands/inspect.ts, validate.ts, upgrade.ts
  test/**
```

Each core module has one responsibility and is tested on its own. `lift/*` files mirror the Python functions they port, so reviewers can compare them side by side.

---

### Task 0: Workspace scaffold

**Goal:** A pnpm workspace with `@ccedit/core` and `@ccedit/cli` that builds with `tsc -b`, runs Vitest, and enforces core purity.

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, `.gitignore`
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/tsconfig.test.json`, `packages/core/src/index.ts`, `packages/core/src/version.ts`
- Create: `packages/cli/package.json`, `packages/cli/tsconfig.json`, `packages/cli/tsconfig.test.json`, `packages/cli/src/main.ts`, `packages/cli/src/io.ts`
- Test: `packages/core/test/purity.test.ts`, `packages/core/test/version.test.ts`, `packages/cli/test/main.test.ts`

**Acceptance Criteria:**
- [ ] `pnpm install` succeeds with exactly the pinned versions
- [ ] `pnpm build` emits `packages/core/dist/index.js` and `packages/cli/dist/main.js` (first line `#!/usr/bin/env node`)
- [ ] `pnpm typecheck` exits 0
- [ ] `pnpm test` runs the purity, version and CLI tests and they pass
- [ ] `node packages/cli/dist/main.js --version` prints `0.1.0`

**Verify:** `pnpm install && pnpm build && pnpm typecheck && pnpm test && node packages/cli/dist/main.js --version` → tests pass, prints `0.1.0`

**Steps:**

- [ ] **Step 1: Root files**

`package.json`:
```json
{
  "name": "ccedit-workspace",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@10.33.0",
  "engines": { "node": ">=26" },
  "scripts": {
    "build": "tsc -b packages/core packages/cli",
    "typecheck": "tsc -b packages/core packages/cli && tsc -p packages/core/tsconfig.test.json && tsc -p packages/cli/tsconfig.test.json",
    "test": "vitest run",
    "golden": "python3 -I tools/golden/gen_golden.py --chatbot ../chatbot",
    "vendor-schemas": "node tools/vendor-schemas.mjs ../chatbot"
  },
  "devDependencies": {
    "@types/node": "26.6.6",
    "fast-check": "4.11.0",
    "typescript": "7.0.2",
    "vitest": "5.1.1"
  }
}
```

`pnpm-workspace.yaml`:
```yaml
packages:
  - "packages/*"
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "es2024",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "rewriteRelativeImportExtensions": true,
    "resolveJsonModule": true,
    "declaration": true,
    "composite": true,
    "skipLibCheck": true
  }
}
```

`vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@ccedit/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)) },
  },
  test: { include: ["packages/*/test/**/*.test.ts"] },
});
```

`.gitignore`:
```
node_modules/
dist/
*.tsbuildinfo
coverage/
```

- [ ] **Step 2: Core package**

`packages/core/package.json`:
```json
{
  "name": "@ccedit/core",
  "version": "0.1.0",
  "type": "module",
  "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
  "files": ["dist"],
  "dependencies": {
    "@noble/hashes": "2.4.0",
    "ajv": "8.20.0",
    "fflate": "0.8.3"
  }
}
```

`packages/core/tsconfig.json` (the DOM lib provides `TextEncoder`, `TextDecoder` and `structuredClone`; `types: []` keeps Node's types out, and the purity test keeps DOM-only APIs out):
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist", "lib": ["esnext", "dom"], "types": [] },
  "include": ["src"]
}
```

`packages/core/tsconfig.test.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "noEmit": true, "composite": false, "declaration": false, "rootDir": ".",
    "lib": ["esnext", "dom"], "types": ["node"]
  },
  "include": ["src", "test"]
}
```

`packages/core/src/version.ts`:
```ts
/** The version of the converter. Recorded in every export's provenance (spec §4.2). Keep equal to package.json. */
export const CORE_VERSION = "0.1.0";
```

`packages/core/src/index.ts`:
```ts
export { CORE_VERSION } from "./version.ts";
```

- [ ] **Step 3: CLI package**

`packages/cli/package.json`:
```json
{
  "name": "@ccedit/cli",
  "version": "0.1.0",
  "type": "module",
  "bin": { "ccedit": "./dist/main.js" },
  "files": ["dist"],
  "dependencies": { "@ccedit/core": "workspace:*" }
}
```

`packages/cli/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist", "lib": ["esnext"], "types": ["node"] },
  "include": ["src"],
  "references": [{ "path": "../core" }]
}
```

`packages/cli/tsconfig.test.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "noEmit": true, "composite": false, "declaration": false, "rootDir": "..",
    "lib": ["esnext"], "types": ["node"],
    "paths": { "@ccedit/core": ["../core/src/index.ts"] }
  },
  "include": ["src", "test"]
}
```

`packages/cli/src/io.ts`:
```ts
/** Where a command writes. Tests pass collectors; main passes process streams. */
export interface Io {
  out(text: string): void;
  err(text: string): void;
}
```

`packages/cli/src/main.ts`:
```ts
#!/usr/bin/env node
import { CORE_VERSION } from "@ccedit/core";
import type { Io } from "./io.ts";

export const USAGE = `ccedit <command> [options]

Commands:
  inspect <file…>                 what a file holds
  validate <file…> [--json]       check V4 files against the schema and lint rules
  upgrade <in…> -o <dir>          convert cards to V4 (never touches the inputs)

Run "ccedit <command> --help" for a command's options.`;

export async function run(argv: readonly string[], io: Io): Promise<number> {
  const [command] = argv;
  if (command === "--version" || command === "-v") {
    io.out(`${CORE_VERSION}\n`);
    return 0;
  }
  if (command === undefined || command === "--help" || command === "-h") {
    io.out(`${USAGE}\n`);
    return command === undefined ? 1 : 0;
  }
  io.err(`Unknown command: ${command}\n${USAGE}\n`);
  return 1;
}

if (import.meta.main) {
  const code = await run(process.argv.slice(2), {
    out: (t) => process.stdout.write(t),
    err: (t) => process.stderr.write(t),
  });
  process.exitCode = code;
}
```

- [ ] **Step 4: Tests**

`packages/core/test/purity.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });

describe("core purity", () => {
  const FORBIDDEN = [/from\s+["']node:/, /\bprocess\./, /\bBuffer\b/, /\bdocument\./, /\bwindow\./, /\blocalStorage\b/];
  for (const file of files(src)) {
    test(file.slice(src.length), () => {
      const text = readFileSync(file, "utf8");
      for (const pattern of FORBIDDEN) expect(text, String(pattern)).not.toMatch(pattern);
    });
  }
});
```

`packages/core/test/version.test.ts`:
```ts
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { CORE_VERSION } from "../src/index.ts";

test("CORE_VERSION matches package.json", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  expect(CORE_VERSION).toBe(pkg.version);
});
```

`packages/cli/test/main.test.ts`:
```ts
import { expect, test } from "vitest";
import { run } from "../src/main.ts";

export function collect() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => void out.push(t), err: (t: string) => void err.push(t) }, out, err };
}

test("--version prints the core version", async () => {
  const c = collect();
  expect(await run(["--version"], c.io)).toBe(0);
  expect(c.out.join("")).toBe("0.1.0\n");
});

test("unknown command fails with usage", async () => {
  const c = collect();
  expect(await run(["frobnicate"], c.io)).toBe(1);
  expect(c.err.join("")).toContain("Unknown command: frobnicate");
});
```

- [ ] **Step 5: Install, build, test**

Run: `pnpm install && pnpm build && pnpm typecheck && pnpm test && node packages/cli/dist/main.js --version`
Expected: all tests pass; last line `0.1.0`.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "Scaffold pnpm workspace with core and cli packages"
```

---

### Task 1: JSON helpers, JSON Patch, change model and recorder

**Goal:** The shared data layer every later module uses: JSON types and the Python-equivalent shape helpers, a JSON Pointer/Patch implementation, the `Change`/`UpgradeReport` model, and a `Recorder` that collects changes and keeps originals.

**Files:**
- Create: `packages/core/src/json.ts`, `packages/core/src/patch.ts`, `packages/core/src/model.ts`, `packages/core/src/recorder.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/json.test.ts`, `packages/core/test/patch.test.ts`, `packages/core/test/recorder.test.ts`

**Acceptance Criteria:**
- [ ] `withoutNulls` matches Python `without_nulls` (card_v4.py:143-151): drops `null` values and `null` list items at any depth, but leaves any `extensions` value untouched
- [ ] `indexedNulls` matches `indexed_nulls` (card_v4.py:157-178)
- [ ] `pyTruthy` follows Python truthiness for JSON values
- [ ] `applyPatch` supports `add`, `replace` and `remove` on objects and arrays, never mutates its input, and treats `remove` of a missing key as a no-op
- [ ] `Recorder` assigns ids `step:path`, then `step:path#2` and so on for repeats
- [ ] `keepOriginal(holder, "/x", v)` writes `holder.extensions.ccedit.original["/x"] = v` and creates the missing objects

**Verify:** `pnpm vitest run packages/core/test/json.test.ts packages/core/test/patch.test.ts packages/core/test/recorder.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/json.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { deepEqual, indexedNulls, pyTruthy, withoutNulls } from "../src/json.ts";

describe("withoutNulls", () => {
  test("drops nulls at any depth but not inside extensions", () => {
    expect(withoutNulls({ a: null, b: [1, null, { c: null, d: 2 }], extensions: { x: null } })).toEqual({
      b: [1, { d: 2 }],
      extensions: { x: null },
    });
  });
  test("keeps a null extensions key itself", () => {
    expect(withoutNulls({ extensions: null })).toEqual({ extensions: null });
  });
});

describe("indexedNulls", () => {
  test("greetings and their hashes keep their indexes", () => {
    expect(
      indexedNulls({
        fr: { alternate_greetings: [null, "b"], meta: { base_hashes: { alternate_greetings: [null, "h"], name: null } } },
        de: "not an object",
      }),
    ).toEqual({
      fr: { alternate_greetings: ["", "b"], meta: { base_hashes: { alternate_greetings: ["", "h"], name: null } } },
      de: "not an object",
    });
  });
  test("non-objects pass through", () => {
    expect(indexedNulls(undefined)).toBeUndefined();
    expect(indexedNulls("x")).toBe("x");
  });
});

test("pyTruthy", () => {
  for (const v of [null, undefined, false, 0, "", [], {}]) expect(pyTruthy(v)).toBe(false);
  for (const v of [true, 1, "a", [0], { a: 1 }]) expect(pyTruthy(v)).toBe(true);
});

test("deepEqual ignores key order", () => {
  expect(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
  expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(true);
  expect(deepEqual([1], [1, 2])).toBe(false);
});
```

`packages/core/test/patch.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { applyPatch, getAt, pointer, setOrRemove } from "../src/patch.ts";

describe("pointer", () => {
  test("escapes ~ and /", () => expect(pointer("data", "a/b", "c~d", 3)).toBe("/data/a~1b/c~0d/3"));
});

describe("applyPatch", () => {
  const doc = { data: { name: "A", tags: ["x", "y"], ext: { "a/b": 1 } } };
  test("add, replace, remove without mutating", () => {
    const out = applyPatch(doc, [
      { op: "add", path: "/data/rating", value: "adult" },
      { op: "replace", path: "/data/name", value: "B" },
      { op: "remove", path: "/data/tags/0" },
      { op: "add", path: "/data/tags/-", value: "z" },
      { op: "remove", path: "/data/ext/a~1b" },
      { op: "remove", path: "/data/missing" },
    ]);
    expect(out).toEqual({ data: { name: "B", tags: ["y", "z"], ext: {}, rating: "adult" } });
    expect(doc.data.name).toBe("A");
  });
  test("replace of a missing key throws", () => {
    expect(() => applyPatch(doc, [{ op: "replace", path: "/data/nope", value: 1 }])).toThrow(/does not exist/);
  });
  test("getAt and setOrRemove", () => {
    expect(getAt(doc, "/data/tags/1")).toBe("y");
    expect(getAt(doc, "/data/none")).toBeUndefined();
    expect(setOrRemove("/data/x", undefined)).toEqual({ op: "remove", path: "/data/x" });
    expect(setOrRemove("/data/x", 2)).toEqual({ op: "add", path: "/data/x", value: 2 });
  });
});
```

`packages/core/test/recorder.test.ts`:
```ts
import { expect, test } from "vitest";
import { Recorder, keepOriginal } from "../src/recorder.ts";
import type { JsonObject } from "../src/json.ts";

test("ids are step:path, numbered on repeats", () => {
  const rec = new Recorder();
  const base = { kind: "info", before: undefined, after: undefined, specRef: "§2.3", message: "m" } as const;
  expect(rec.add({ ...base, step: "nulls", path: "/data" }).id).toBe("nulls:/data");
  expect(rec.add({ ...base, step: "nulls", path: "/data" }).id).toBe("nulls:/data#2");
  expect(rec.add({ ...base, step: "nulls", path: "/data/x" }).id).toBe("nulls:/data/x");
  expect(rec.changes).toHaveLength(3);
});

test("keepOriginal creates extensions.ccedit.original", () => {
  const holder: JsonObject = { name: "x" };
  keepOriginal(holder, "/secondary_keys", ["a"]);
  keepOriginal(holder, "/selective", false);
  expect(holder).toEqual({
    name: "x",
    extensions: { ccedit: { original: { "/secondary_keys": ["a"], "/selective": false } } },
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run packages/core/test/json.test.ts packages/core/test/patch.test.ts packages/core/test/recorder.test.ts`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement `json.ts`**

```ts
/** JSON values and the shape helpers the V4 converter needs. Each helper mirrors one in card_v4.py. */
export type Json = null | boolean | number | string | Json[] | JsonObject;
export type JsonObject = { [key: string]: Json };

export const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
/** dict_of: the value if it is an object, else a new empty one. */
export const dictOf = (v: unknown): JsonObject => (isObject(v) ? v : {});
/** listed: the value if it is an array, else a new empty one. */
export const listed = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
/** string(): a string trimmed; anything else "". */
export const string = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
export const clone = <T>(v: T): T => structuredClone(v);
/** An id V3 and V4 accept: a string, or a whole number (Python's int, not bool). */
export const isIdLike = (v: unknown): v is string | number =>
  typeof v === "string" || (typeof v === "number" && Number.isInteger(v));

/** Python truthiness of a JSON value (for `a or b`). */
export function pyTruthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === 0 || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (isObject(v)) return Object.keys(v).length > 0;
  return true;
}

/** without_nulls (§2.3): nulls dropped at any depth; an `extensions` value is another application's, left as is. */
export function withoutNulls(value: Json): Json {
  if (Array.isArray(value)) return value.filter((v) => v !== null).map(withoutNulls);
  if (isObject(value)) {
    const out: JsonObject = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "extensions") out[k] = v;
      else if (v !== null) out[k] = withoutNulls(v);
    }
    return out;
  }
  return value;
}

export const INDEXED_LISTS = ["alternate_greetings", "group_only_greetings"] as const;
const isIndexed = (k: string): boolean => (INDEXED_LISTS as readonly string[]).includes(k);
const nullsToEmpty = (v: Json[]): Json[] => v.map((x) => (x === null ? "" : x));

/** indexed_nulls: in each locale, a null item of a list that follows the card's by index becomes "" (§2.3). */
export function indexedNulls(locales: Json | undefined): Json | undefined {
  if (!isObject(locales)) return locales;
  const out: JsonObject = {};
  for (const [tag, found] of Object.entries(locales)) {
    if (!isObject(found)) {
      out[tag] = found;
      continue;
    }
    const loc: JsonObject = { ...found };
    for (const key of INDEXED_LISTS) {
      const v = loc[key];
      if (Array.isArray(v)) loc[key] = nullsToEmpty(v);
    }
    const meta = loc.meta;
    if (isObject(meta) && isObject(meta.base_hashes)) {
      const hashes: JsonObject = {};
      for (const [k, v] of Object.entries(meta.base_hashes)) hashes[k] = isIndexed(k) && Array.isArray(v) ? nullsToEmpty(v) : v;
      loc.meta = { ...meta, base_hashes: hashes };
    }
    out[tag] = loc;
  }
  return out;
}

/** Structural equality of JSON values; object key order and undefined-valued keys are ignored. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!deepEqual(a[k], b[k])) return false;
    return true;
  }
  return false;
}
```

- [ ] **Step 4: Implement `patch.ts`**

```ts
import { clone, isObject, type Json } from "./json.ts";

/** RFC 6902 subset. `remove` of a missing key is a no-op (a deviation, so candidates can restore "absent"). */
export type PatchOp = { op: "add" | "replace"; path: string; value: Json } | { op: "remove"; path: string };

export class PatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PatchError";
  }
}

/** RFC 6901: build a pointer from segments. */
export const pointer = (...segments: (string | number)[]): string =>
  segments.map((s) => "/" + String(s).replace(/~/g, "~0").replace(/\//g, "~1")).join("");

export function parsePointer(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) throw new PatchError(`Not a JSON Pointer: ${path}`);
  return path.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function getAt(doc: Json, path: string): Json | undefined {
  let cur: Json | undefined = doc;
  for (const seg of parsePointer(path)) {
    if (Array.isArray(cur)) cur = cur[Number(seg)];
    else if (isObject(cur)) cur = Object.hasOwn(cur, seg) ? cur[seg] : undefined;
    else return undefined;
  }
  return cur;
}

/** A patch op that makes `path` hold `value`, or removes it when `value` is undefined. */
export const setOrRemove = (path: string, value: Json | undefined): PatchOp =>
  value === undefined ? { op: "remove", path } : { op: "add", path, value };

export function applyPatch<T extends Json>(doc: T, ops: readonly PatchOp[]): T {
  const out = clone(doc);
  for (const op of ops) {
    const segs = parsePointer(op.path);
    const last = segs.pop();
    if (last === undefined) throw new PatchError("A patch cannot replace the whole document");
    let parent: Json | undefined = out;
    for (const seg of segs) parent = Array.isArray(parent) ? parent[Number(seg)] : isObject(parent) ? parent[seg] : undefined;
    if (Array.isArray(parent)) {
      const index = last === "-" ? parent.length : Number(last);
      if (!Number.isInteger(index) || index < 0 || index > parent.length) throw new PatchError(`Bad index in ${op.path}`);
      if (op.op === "add") parent.splice(index, 0, op.value);
      else if (op.op === "replace") {
        if (index >= parent.length) throw new PatchError(`${op.path} does not exist`);
        parent[index] = op.value;
      } else if (index < parent.length) parent.splice(index, 1);
    } else if (isObject(parent)) {
      if (op.op === "replace" && !Object.hasOwn(parent, last)) throw new PatchError(`${op.path} does not exist`);
      if (op.op === "remove") delete parent[last];
      else parent[last] = op.value;
    } else {
      throw new PatchError(`The parent of ${op.path} does not exist`);
    }
  }
  return out;
}
```

- [ ] **Step 5: Implement `model.ts`**

```ts
import type { Json } from "./json.ts";
import type { PatchOp } from "./patch.ts";

export type SourceForm = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4";
export type ChangeKind = "mechanical" | "judgement" | "loss" | "info";

/** Another value a judgement can take. `alternatives[0]` is what "reject" applies. */
export interface Candidate {
  label: string;
  apply: PatchOp[];
}

export interface Change {
  id: string;
  step: string;
  kind: ChangeKind;
  /** JSON Pointer into the V4 document. */
  path: string;
  before: Json | undefined;
  after: Json | undefined;
  specRef: string;
  message: string;
  alternatives?: Candidate[];
}

export interface UpgradeReport {
  form: SourceForm;
  specVersion: [number, number] | null;
  changes: Change[];
}

/** What a card object can't hold but PNG/CHARX output needs (spec §4.2). */
export interface Binaries {
  /** The source PNG/APNG with every card and legacy asset chunk removed; image data untouched. */
  image?: Uint8Array;
  /** Asset files by URI: `embeded://path` from CHARX, `__asset:path` from legacy PNG chunks. */
  assets: Record<string, Uint8Array>;
}

export type Severity = "error" | "warning" | "info";
export interface Diagnostic {
  rule: string;
  severity: Severity;
  path: string;
  message: string;
  specRef?: string;
}
```

- [ ] **Step 6: Implement `recorder.ts`**

```ts
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { Change } from "./model.ts";

/** Collects the changes a lift makes. Ids are stable within a report: `step:path`, then `#2`, `#3`. */
export class Recorder {
  readonly changes: Change[] = [];
  #seen = new Map<string, number>();

  add(change: Omit<Change, "id">): Change {
    const base = `${change.step}:${change.path}`;
    const n = (this.#seen.get(base) ?? 0) + 1;
    this.#seen.set(base, n);
    const full: Change = { id: n === 1 ? base : `${base}#${n}`, ...change };
    this.changes.push(full);
    return full;
  }
}

/** Keep a value the conversion drops, under the holder's own `extensions.ccedit.original`, keyed by its pointer
 * relative to the holder in the source (spec §4.3, "loss"). */
export function keepOriginal(holder: JsonObject, sourcePointer: string, value: Json): void {
  if (!isObject(holder.extensions)) holder.extensions = {};
  const ext = holder.extensions as JsonObject;
  if (!isObject(ext.ccedit)) ext.ccedit = {};
  const own = ext.ccedit as JsonObject;
  if (!isObject(own.original)) own.original = {};
  (own.original as JsonObject)[sourcePointer] = value;
}
```

- [ ] **Step 7: Export from `index.ts`**

```ts
export { CORE_VERSION } from "./version.ts";
export * from "./json.ts";
export * from "./patch.ts";
export * from "./model.ts";
export { Recorder, keepOriginal } from "./recorder.ts";
```

- [ ] **Step 8: Run tests, typecheck, commit**

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Add core JSON helpers, JSON Patch and change recorder"
```

---

### Task 2: Text helpers and decorator lines

**Goal:** `fingerprint`, `languageTag`, `macros`, `parseNumber`, and the decorator utilities: V3 gathering (§13.4 step 6), V4 run splitting (§9.1), joining in the Python converter's exact format, and line and list parsing with the `\,` / `\\` escapes.

**Files:**
- Create: `packages/core/src/text.ts`, `packages/core/src/decorators.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/text.test.ts`, `packages/core/test/decorators.test.ts`

**Acceptance Criteria:**
- [ ] `fingerprint` gives the Python values: `""` → `e3b0c44298fc1c14`, `"x"` → `2d711642b726b044`, and both `"Café \t\r\nline2  "` and `"Café\nline2"` → `0621821214e87ef7`
- [ ] `languageTag`: `EN`→`en`, `zh-hant-tw`→`zh-Hant-TW`, `de-CH-1996`→`de-CH-1996`, `en_US`→`null`, `x`→`null`
- [ ] `macros` rewrites `<BOT>`, `<CHAR>` (any case) to `{{char}}` and `<USER>` to `{{user}}`, and nothing else
- [ ] `gatherV3`, `joinContent` and `withoutDecorators` reproduce card_v4.py's results (cases below)
- [ ] `splitList("a, b\\, c ,d\\\\")` → `["a", "b, c", "d\\"]`, and `joinList` round-trips any list of trimmed items

**Verify:** `pnpm vitest run packages/core/test/text.test.ts packages/core/test/decorators.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/text.test.ts`:
```ts
import { expect, test } from "vitest";
import { fingerprint, languageTag, macros, parseNumber } from "../src/text.ts";

test("fingerprint matches card_v4.py", () => {
  expect(fingerprint("")).toBe("e3b0c44298fc1c14");
  expect(fingerprint("x")).toBe("2d711642b726b044");
  expect(fingerprint("Café \t\r\nline2  ")).toBe("0621821214e87ef7");
  expect(fingerprint("Café\nline2")).toBe("0621821214e87ef7");
  expect(fingerprint(42)).toBe("e3b0c44298fc1c14");
});

test("languageTag", () => {
  expect(languageTag("EN")).toBe("en");
  expect(languageTag("zh-hant-tw")).toBe("zh-Hant-TW");
  expect(languageTag(" de-CH-1996 ")).toBe("de-CH-1996");
  expect(languageTag("en_US")).toBeNull();
  expect(languageTag("x")).toBeNull();
});

test("macros", () => {
  expect(macros("<BOT> and <Char> meet <user> by the <door> at <START>")).toBe(
    "{{char}} and {{char}} meet {{user}} by the <door> at <START>",
  );
});

test("parseNumber accepts what Python float() accepts for plain decimals", () => {
  expect(parseNumber(" 0.7 ")).toBe(0.7);
  expect(parseNumber("1e3")).toBe(1000);
  expect(parseNumber(".5")).toBe(0.5);
  expect(parseNumber("lots")).toBeUndefined();
  expect(parseNumber("")).toBeUndefined();
  expect(parseNumber("0x10")).toBeUndefined();
});
```

`packages/core/test/decorators.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import {
  decoratorName, decoratorValue, gatherV3, joinContent, joinList, splitList, splitV4, withoutDecorators,
} from "../src/decorators.ts";

describe("gatherV3 + joinContent (card_v4.py v4_entry)", () => {
  const roundTrip = (content: string) => {
    const { run, body } = gatherV3(content);
    return joinContent(run, body);
  };
  test.each([
    ["@@depth 2\n\n@@role system\nText\n@@scan_depth 3", "@@depth 2\n@@role system\n\nText\n@@scan_depth 3"],
    ["\n\n@@activate\n@@@dont_activate\n  \nbody  ", "@@activate\n@@@dont_activate\n\nbody  "],
    ["@@depth 1   \r\nbody", "@@depth 1\n\nbody"],
    ["@@depth 3", "@@depth 3"],
    ["plain text", "plain text"],
    ["x\n@@depth 2", "x\n@@depth 2"],
  ])("%j", (input, expected) => expect(roundTrip(input)).toBe(expected));
});

describe("splitV4 (§9.1)", () => {
  test("only the unbroken run at the very start", () => {
    expect(splitV4("@@depth 2\n\n@@role system\nText")).toEqual({ run: ["@@depth 2"], body: "@@role system\nText" });
    expect(splitV4("Text\n@@depth 2")).toEqual({ run: [], body: "Text\n@@depth 2" });
  });
});

test("withoutDecorators", () => {
  expect(withoutDecorators("@@depth 1\n\n<BOT> voit")).toBe("<BOT> voit");
  expect(withoutDecorators("no run\n@@depth 1")).toBe("no run\n@@depth 1");
});

test("decorator lines", () => {
  expect(decoratorName("@@additional_keys a,b")).toBe("additional_keys");
  expect(decoratorValue("@@additional_keys a,b")).toBe("a,b");
  expect(decoratorName("@@activate")).toBe("activate");
  expect(decoratorValue("@@activate")).toBeUndefined();
  expect(decoratorName("@@@dont_activate")).toBeNull();
  expect(decoratorName("@@Bad")).toBeNull();
});

describe("lists", () => {
  test("escapes", () => {
    expect(splitList("a, b\\, c ,d\\\\")).toEqual(["a", "b, c", "d\\"]);
    expect(joinList(["tower, old", "back\\slash"])).toBe("tower\\, old,back\\\\slash");
  });
  test("round trip", () => {
    fc.assert(
      fc.property(fc.array(fc.string().map((s) => s.trim()).filter((s) => s !== "")), (items) => {
        expect(splitList(joinList(items))).toEqual(items);
      }),
    );
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/text.test.ts packages/core/test/decorators.test.ts`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement `text.ts`**

```ts
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

/** §6.5: NFC, line feeds only, spaces and tabs at line ends removed; first 16 hex chars of SHA-256. */
export function fingerprint(text: unknown): string {
  let t = typeof text === "string" ? text : "";
  t = t.normalize("NFC").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  t = t.split("\n").map((line) => line.replace(/[ \t]+$/, "")).join("\n");
  return bytesToHex(sha256(new TextEncoder().encode(t))).slice(0, 16);
}

const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?(?:-(?:[a-z\d]{5,8}|\d[a-z\d]{3}))*$/i;

/** language_tag: a BCP 47 tag in its usual case, or null. */
export function languageTag(tag: string): string | null {
  const t = tag.trim();
  if (!LANGUAGE_TAG.test(t)) return null;
  const [first = "", ...rest] = t.split("-");
  const fixed = rest.map((p) =>
    p.length === 4 && /^[a-z]+$/i.test(p) ? p[0]!.toUpperCase() + p.slice(1).toLowerCase()
    : p.length === 2 ? p.toUpperCase()
    : p.toLowerCase(),
  );
  return [first.toLowerCase(), ...fixed].join("-");
}

const OLD_CHAR = /<(?:bot|char)>/gi;
const OLD_USER = /<user>/gi;
/** macros_for (§13.2 step 7): V3's placeholders as V4 macros; nothing else in angle brackets. */
export const macros = (text: string): string => text.replace(OLD_CHAR, "{{char}}").replace(OLD_USER, "{{user}}");

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/** A number written as plain decimal text (Python float() for the forms cards use), or undefined. */
export function parseNumber(text: string): number | undefined {
  const t = text.trim();
  return DECIMAL.test(t) ? Number(t) : undefined;
}
```

- [ ] **Step 4: Implement `decorators.ts`**

```ts
/** Decorator lines of a lorebook entry's content (§9). */
export interface ContentParts {
  run: string[];
  body: string;
}

const DECORATOR = /^@@([a-z0-9_]+)(?: ([^\n]*))?$/;

/** The name of a decorator line, or null for a fallback (`@@@`) or a line that isn't one. */
export function decoratorName(line: string): string | null {
  return DECORATOR.exec(line)?.[1] ?? null;
}
export function decoratorValue(line: string): string | undefined {
  return DECORATOR.exec(line)?.[2];
}

/** §13.4 step 6 (V3 reading, as card_v4.py v4_entry): the `@@` lines before the first other non-empty line,
 * each with trailing whitespace removed; the body is everything from that line on. */
export function gatherV3(content: string): ContentParts {
  const lines = content.split("\n");
  let first = lines.findIndex((l) => l.trim() !== "" && !l.startsWith("@@"));
  if (first < 0) first = lines.length;
  const run = lines.slice(0, first).filter((l) => l.startsWith("@@")).map((l) => l.replace(/\s+$/u, ""));
  return { run, body: lines.slice(first).join("\n") };
}

/** §9.1 (V4 reading): the unbroken run of `@@` lines at the very start, then any empty lines after it. */
export function splitV4(content: string): ContentParts {
  const lines = content.split("\n");
  let i = 0;
  while (i < lines.length && lines[i]!.startsWith("@@")) i++;
  let j = i;
  if (i > 0) while (j < lines.length && lines[j]!.trim() === "") j++;
  return { run: lines.slice(0, i), body: lines.slice(j).join("\n") };
}

/** The content card_v4.py writes: the run, a blank line when there is body text, then the body. */
export function joinContent(run: readonly string[], body: string): string {
  if (run.length === 0) return body;
  return run.join("\n") + (body.trim() !== "" ? "\n\n" : "") + body.replace(/^\n+/, "");
}

/** without_decorators: a translated content without its leading run and the empty lines after it (§8.6). */
export function withoutDecorators(text: string): string {
  const lines = text.split("\n");
  if (!lines[0]?.startsWith("@@")) return text;
  while (lines.length && lines[0]!.startsWith("@@")) lines.shift();
  while (lines.length && lines[0]!.trim() === "") lines.shift();
  return lines.join("\n");
}

/** A list value (§9.1): `\,` is a comma inside an item, `\\` a backslash; spaces around items are not part of them. */
export function splitList(value: string): string[] {
  const items: string[] = [];
  let cur = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    const next = value[i + 1];
    if (c === "\\" && (next === "," || next === "\\")) {
      cur += next;
      i++;
    } else if (c === ",") {
      items.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  items.push(cur.trim());
  return items.filter((s) => s !== "");
}

export const escapeItem = (item: string): string => item.replace(/\\/g, "\\\\").replace(/,/g, "\\,");
export const joinList = (items: readonly string[]): string => items.map(escapeItem).join(",");
```

Note: `splitList` drops empty items; `joinList` is only ever given non-empty trimmed keys, and the round-trip property test covers exactly that domain.

- [ ] **Step 5: Export, test, commit**

Add to `packages/core/src/index.ts`:
```ts
export * from "./text.ts";
export * from "./decorators.ts";
```

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Add fingerprint, language tags, macros and decorator line utilities"
```

---

### Task 3: PNG chunks and read/write errors

**Goal:** Read and write PNG/APNG chunk streams with CRC checks and `tEXt` helpers, plus the typed `ReadError`/`WriteError` used everywhere a file can't be read or written.

**Files:**
- Create: `packages/core/src/errors.ts`, `packages/core/src/container/png.ts`
- Create: `packages/core/test/helpers/png.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/png.test.ts`

**Acceptance Criteria:**
- [ ] `readChunks(writeChunks(chunks))` returns the same chunks; the IEND CRC is `0xAE426082`
- [ ] A wrong signature gives `ReadError` code `bad-png`; truncated data gives `bad-png`; a wrong CRC gives `bad-crc`
- [ ] `textChunk("ccv4", s)` / `readText(chunk)` round-trip ASCII text; `readText` returns `null` for non-`tEXt` chunks
- [ ] The test helper `makePng(extra)` builds a valid 1×1 PNG (IHDR, IDAT, IEND) with extra chunks before IEND, and `makePng(extra, { apng: true })` adds an `acTL` chunk

**Verify:** `pnpm vitest run packages/core/test/png.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the test helper and failing tests**

`packages/core/test/helpers/png.ts`:
```ts
import { zlibSync } from "fflate";
import { textChunk, writeChunks, type PngChunk } from "../../src/container/png.ts";

const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** A valid 1×1 RGBA PNG with `extra` chunks inserted before IEND. */
export function makePng(extra: PngChunk[] = [], opts: { apng?: boolean } = {}): Uint8Array {
  const ihdr = new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]);
  const idat = zlibSync(new Uint8Array([0, 255, 0, 0, 255]));
  const actl = new Uint8Array([...u32(1), ...u32(0)]);
  return writeChunks([
    { type: "IHDR", data: ihdr },
    ...(opts.apng ? [{ type: "acTL", data: actl }] : []),
    { type: "IDAT", data: idat },
    ...extra,
    { type: "IEND", data: new Uint8Array() },
  ]);
}

/** A tEXt chunk whose text is `json` as base64 UTF-8, the way cards are stored. */
export const cardChunk = (keyword: string, json: unknown): PngChunk =>
  textChunk(keyword, new TextEncoder().encode(JSON.stringify(json)).toBase64());
```

`packages/core/test/png.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { crc32, readChunks, readText, textChunk, writeChunks } from "../src/container/png.ts";
import { ReadError } from "../src/errors.ts";
import { makePng } from "./helpers/png.ts";

describe("png chunks", () => {
  test("IEND crc", () => {
    expect(crc32(new TextEncoder().encode("IEND"))).toBe(0xae426082);
  });
  test("round trip", () => {
    const png = makePng([textChunk("ccv4", "eyJhIjoxfQ==")]);
    const chunks = readChunks(png);
    expect(chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    expect(writeChunks(chunks)).toEqual(png);
    expect(readText(chunks[2]!)).toEqual({ keyword: "ccv4", text: "eyJhIjoxfQ==" });
    expect(readText(chunks[0]!)).toBeNull();
  });
  test("errors", () => {
    const png = makePng();
    const code = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e instanceof ReadError ? e.code : "other";
      }
      return "none";
    };
    expect(code(() => readChunks(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])))).toBe("bad-png");
    expect(code(() => readChunks(png.slice(0, png.length - 6)))).toBe("bad-png");
    const broken = png.slice();
    broken[broken.length - 1] ^= 0xff;
    expect(code(() => readChunks(broken))).toBe("bad-crc");
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/png.test.ts`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement `errors.ts`**

```ts
export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large";

/** A file that can't be read as a card. The bytes are always kept by the caller. */
export class ReadError extends Error {
  readonly code: ReadErrorCode;
  constructor(code: ReadErrorCode, message: string) {
    super(message);
    this.name = "ReadError";
    this.code = code;
  }
}

export type WriteErrorCode = "no-image" | "bad-format";

export class WriteError extends Error {
  readonly code: WriteErrorCode;
  constructor(code: WriteErrorCode, message: string) {
    super(message);
    this.name = "WriteError";
    this.code = code;
  }
}
```

- [ ] **Step 4: Implement `container/png.ts`**

```ts
import { ReadError } from "../errors.ts";

export interface PngChunk {
  type: string;
  data: Uint8Array;
}

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(...parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const part of parts) for (const b of part) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);
/** Latin-1 text from bytes, in 32 KiB slices so large chunks don't overflow the call stack. */
const fromLatin1 = (b: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

export function readChunks(bytes: Uint8Array): PngChunk[] {
  if (!isPng(bytes)) throw new ReadError("bad-png", "The file is not a PNG picture.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunk[] = [];
  let at = 8;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const typeBytes = bytes.subarray(at + 4, at + 8);
    const data = bytes.slice(at + 8, at + 8 + length);
    if (crc32(typeBytes, data) !== view.getUint32(at + 8 + length)) {
      throw new ReadError("bad-crc", `The PNG chunk at byte ${at} is damaged (bad checksum).`);
    }
    const type = fromLatin1(typeBytes);
    chunks.push({ type, data });
    at = end;
    if (type === "IEND") break;
  }
  if (chunks.at(-1)?.type !== "IEND") throw new ReadError("bad-png", "The PNG picture has no end chunk.");
  return chunks;
}

export function writeChunks(chunks: readonly PngChunk[]): Uint8Array {
  const size = 8 + chunks.reduce((n, c) => n + 12 + c.data.length, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(PNG_SIGNATURE, 0);
  let at = 8;
  for (const c of chunks) {
    const type = latin1(c.type);
    view.setUint32(at, c.data.length);
    out.set(type, at + 4);
    out.set(c.data, at + 8);
    view.setUint32(at + 8 + c.data.length, crc32(type, c.data));
    at += 12 + c.data.length;
  }
  return out;
}

export function textChunk(keyword: string, text: string): PngChunk {
  const k = latin1(keyword);
  const t = latin1(text);
  const data = new Uint8Array(k.length + 1 + t.length);
  data.set(k, 0);
  data.set(t, k.length + 1);
  return { type: "tEXt", data };
}

export function readText(chunk: PngChunk): { keyword: string; text: string } | null {
  if (chunk.type !== "tEXt") return null;
  const zero = chunk.data.indexOf(0);
  if (zero < 0) return null;
  return { keyword: fromLatin1(chunk.data.subarray(0, zero)), text: fromLatin1(chunk.data.subarray(zero + 1)) };
}
```

- [ ] **Step 5: Export, test, commit**

Add to `index.ts`:
```ts
export * from "./errors.ts";
export * from "./container/png.ts";
```

Run: `pnpm vitest run packages/core/test/png.test.ts && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Add PNG chunk reader/writer and typed read/write errors"
```

---

### Task 4: Unpack containers and detect the card form

**Goal:** `unpack(bytes)` finds every card payload in a JSON, PNG/APNG or CHARX file, chooses the one to read (§4.2/§4.3), and returns the binaries. `detect(json)` says which form the chosen JSON is (§13.1, Appendix D).

**Files:**
- Create: `packages/core/src/container/unpack.ts`, `packages/core/src/detect.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/unpack.test.ts`, `packages/core/test/detect.test.ts`

**Acceptance Criteria:**
- [ ] JSON files: UTF-8, BOM accepted; invalid JSON gives `ReadError` `bad-json`
- [ ] PNG: `ccv4` wins over `ccv3`, which wins over `chara`. The losing payloads stay in `payloads`. A payload that isn't valid base64 but is raw JSON text is accepted. No card chunk gives `no-card`
- [ ] PNG: `binaries.image` is the PNG with every `chara`/`ccv3`/`ccv4`/`chara-ext-asset_:*` chunk removed and all other chunks byte-identical; `chara-ext-asset_:{path}` chunks become `binaries.assets["__asset:{path}"]`; `container` is `apng` when an `acTL` chunk is present
- [ ] CHARX: `card_v4.json` wins over `card.json`; every other file becomes `binaries.assets["embeded://{path}"]`; an archive that is not a zip gives `bad-zip`; one expanding beyond `maxExpanded` gives `too-large`
- [ ] `detect` returns the forms of the table in Step 1 and throws `no-card` for anything else

**Verify:** `pnpm vitest run packages/core/test/unpack.test.ts packages/core/test/detect.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/detect.test.ts`:
```ts
import { expect, test } from "vitest";
import { detect } from "../src/detect.ts";

test.each([
  [{ spec: "chara_card_v4", spec_version: "4.10", data: {} }, "card", "v4", [4, 10]],
  [{ spec: "chara_card_v4", spec_version: "four", data: {} }, "card", "v4", [4, 0]],
  [{ spec: "chara_card_v3", spec_version: "3.0", data: {} }, "card", "v3", [3, 0]],
  [{ spec: "chara_card_v3", spec_version: "3.0", data: { extensions: { rating: "adult" } } }, "card", "v3+3.1", [3, 0]],
  [{ spec: "chara_card_v2", spec_version: "2.0", data: {} }, "card", "v2", [2, 0]],
  [{ spec: "chara_card_v2", data: { extensions: { narration: {} } } }, "card", "v2-labelled+3.1", null],
  [{ spec: "chara_card_v3", data: { extensions: { depth_prompt: {}, talkativeness: "0.5" } } }, "card", "v3", null],
  [{ name: "Old", description: "d" }, "card", "v1", null],
  [{ name: "Old", data: { name: "New" } }, "card", "v2", null],
  [{ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [] } }, "lorebook", "lorebook-v4", [4, 0]],
  [{ spec: "lorebook_v3", data: { entries: [] } }, "lorebook", "lorebook-v3", null],
  [{ entries: [] }, "lorebook", "lorebook-v2", null],
  [{ entries: [], name: "Book" }, "lorebook", "lorebook-v2", null],
])("%j", (json, kind, form, version) => {
  expect(detect(json)).toEqual({ kind, form, specVersion: version });
});

test("not a card", () => {
  expect(() => detect([1])).toThrow(/not a character card/);
  expect(() => detect({ spec: "something_else" })).toThrow(/not a character card/);
});
```

`packages/core/test/unpack.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { unpack } from "../src/container/unpack.ts";
import { readChunks, textChunk } from "../src/container/png.ts";
import { ReadError } from "../src/errors.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const codeOf = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof ReadError ? e.code : String(e);
  }
  return "none";
};

describe("json", () => {
  test("bom accepted", () => {
    const u = unpack(enc('﻿{"spec":"chara_card_v3","data":{}}'));
    expect(u.container).toBe("json");
    expect(u.chosen.json).toEqual({ spec: "chara_card_v3", data: {} });
  });
  test("bad json", () => expect(codeOf(() => unpack(enc("{nope")))).toBe("bad-json"));
});

describe("png", () => {
  const v4 = { spec: "chara_card_v4", spec_version: "4.0", data: { name: "Four" } };
  const v3 = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Three" } };
  const v2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "Two" } };

  test("ccv4 wins and the rest are recorded", () => {
    const u = unpack(makePng([cardChunk("chara", v2), cardChunk("ccv3", v3), cardChunk("ccv4", v4)]));
    expect(u.container).toBe("png");
    expect(u.chosen.location).toEqual({ kind: "png-chunk", keyword: "ccv4" });
    expect(u.payloads.map((p) => p.location)).toHaveLength(3);
  });
  test("ccv3 wins over chara", () => {
    const u = unpack(makePng([cardChunk("chara", v2), cardChunk("ccv3", v3)]));
    expect(u.chosen.json).toEqual(v3);
  });
  test("raw JSON in a chunk is accepted", () => {
    const u = unpack(makePng([textChunk("chara", JSON.stringify(v2))]));
    expect(u.chosen.json).toEqual(v2);
  });
  test("image keeps everything but card chunks; legacy assets are collected", () => {
    const png = makePng([cardChunk("ccv3", v3), textChunk("chara-ext-asset_:smile.png", btoa("PIX")), textChunk("Software", "x")]);
    const u = unpack(png);
    expect(readChunks(u.binaries.image!).map((c) => c.type)).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    expect(new TextDecoder().decode(u.binaries.assets["__asset:smile.png"])).toBe("PIX");
  });
  test("apng", () => {
    expect(unpack(makePng([cardChunk("ccv3", v3)], { apng: true })).container).toBe("apng");
  });
  test("no card", () => expect(codeOf(() => unpack(makePng()))).toBe("no-card"));
});

describe("charx", () => {
  const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
  test("card_v4.json wins; files become embeded assets", () => {
    const u = unpack(
      zip({
        "card.json": JSON.stringify({ spec: "chara_card_v3", data: {} }),
        "card_v4.json": JSON.stringify({ spec: "chara_card_v4", spec_version: "4.0", data: {} }),
        "assets/icon/images/main.png": "PNGDATA",
      }),
    );
    expect(u.container).toBe("charx");
    expect(u.chosen.location).toEqual({ kind: "charx-file", path: "card_v4.json" });
    expect(Object.keys(u.binaries.assets)).toEqual(["embeded://assets/icon/images/main.png"]);
  });
  test("card.json alone", () => {
    const u = unpack(zip({ "card.json": JSON.stringify({ spec: "chara_card_v3", data: {} }) }));
    expect(u.chosen.location).toEqual({ kind: "charx-file", path: "card.json" });
  });
  test("bad zip", () => expect(codeOf(() => unpack(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])))).toBe("bad-zip"));
  test("too large", () => {
    const big = zip({ "card.json": JSON.stringify({ spec: "chara_card_v3", data: { x: "a".repeat(5000) } }) });
    expect(codeOf(() => unpack(big, { maxExpanded: 1000 }))).toBe("too-large");
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/unpack.test.ts packages/core/test/detect.test.ts`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement `detect.ts`**

```ts
import { dictOf, isObject } from "./json.ts";
import { ReadError } from "./errors.ts";
import type { SourceForm } from "./model.ts";

export interface Detected {
  kind: "card" | "lorebook";
  form: SourceForm;
  specVersion: [number, number] | null;
}

/** 3.1's keys, recognised by presence (§13.1). depth_prompt and talkativeness don't count: applications write
 * them on V2 and V3 cards too (CHANGES_V4 §12). */
const V31_KEYS = ["localizations", "asset_info", "narration", "user_pov", "rating", "license"];

/** spec_version as two whole numbers (§3.2), or null when it can't be split. */
export function parseVersion(value: unknown): [number, number] | null {
  const m = typeof value === "string" ? /^\s*(\d{1,4})\.(\d{1,4})\s*$/.exec(value) : null;
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export function detect(json: unknown): Detected {
  const notCard = () => new ReadError("no-card", "The file's JSON is not a character card or a lorebook.");
  if (!isObject(json)) throw notCard();
  const spec = json.spec;
  const version = parseVersion(json.spec_version);
  const has31 = () => V31_KEYS.some((k) => k in dictOf(dictOf(json.data).extensions));
  switch (spec) {
    case "chara_card_v4":
      return { kind: "card", form: "v4", specVersion: version ?? [4, 0] };
    case "lorebook_v4":
      return { kind: "lorebook", form: "lorebook-v4", specVersion: version ?? [4, 0] };
    case "lorebook_v3":
      return { kind: "lorebook", form: "lorebook-v3", specVersion: version };
    case "chara_card_v3":
      return { kind: "card", form: has31() ? "v3+3.1" : "v3", specVersion: version };
    case "chara_card_v2":
      return { kind: "card", form: has31() ? "v2-labelled+3.1" : "v2", specVersion: version };
    case undefined:
      // Appendix D: V1 fields at the top level and a data object as well: a reader uses data.
      if (isObject(json.data)) return { kind: "card", form: "v2", specVersion: null };
      // A bare lorebook may have a name; a V1 card never has an entries list.
      if (Array.isArray(json.entries)) return { kind: "lorebook", form: "lorebook-v2", specVersion: null };
      if (typeof json.name === "string") return { kind: "card", form: "v1", specVersion: null };
      throw notCard();
    default:
      throw notCard();
  }
}
```

- [ ] **Step 4: Implement `container/unpack.ts`**

```ts
import { unzipSync } from "fflate";
import { ReadError } from "../errors.ts";
import type { Binaries } from "../model.ts";
import { isPng, readChunks, readText, writeChunks, type PngChunk } from "./png.ts";

export type PayloadLocation =
  | { kind: "json-file" }
  | { kind: "png-chunk"; keyword: "ccv4" | "ccv3" | "chara" }
  | { kind: "charx-file"; path: "card_v4.json" | "card.json" };

export interface Payload {
  location: PayloadLocation;
  /** The parsed JSON, or undefined when it couldn't be parsed (then `error` says why). */
  json: unknown;
  error?: string;
}

export interface Unpacked {
  container: "json" | "png" | "apng" | "charx";
  payloads: Payload[];
  chosen: Payload;
  binaries: Binaries;
}

export interface UnpackOptions {
  /** §4.4: refuse an archive that expands beyond this many bytes. Default 512 MiB. */
  maxExpanded?: number;
}

const CARD_KEYWORDS = ["ccv4", "ccv3", "chara"] as const;
const ASSET_PREFIX = "chara-ext-asset_:";
const decoder = new TextDecoder("utf-8");

function parseJsonText(text: string): unknown {
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

function decodeChunkPayload(text: string): { json: unknown; error?: string } {
  try {
    return { json: parseJsonText(decoder.decode(Uint8Array.fromBase64(text.trim()))) };
  } catch {
    try {
      if (text.trimStart().startsWith("{")) return { json: parseJsonText(text) };
    } catch {
      /* fall through */
    }
    return { json: undefined, error: "not base64 JSON" };
  }
}

function choose(payloads: Payload[]): Payload {
  const chosen = payloads.find((p) => p.json !== undefined);
  if (!chosen) {
    const why = payloads.length ? payloads.map((p) => p.error).join("; ") : "no card data found";
    throw new ReadError(payloads.length ? "bad-json" : "no-card", `The file holds no readable card (${why}).`);
  }
  return chosen;
}

function unpackPng(bytes: Uint8Array): Unpacked {
  const chunks = readChunks(bytes);
  const found = new Map<string, string>();
  const assets: Record<string, Uint8Array> = {};
  const image: PngChunk[] = [];
  for (const chunk of chunks) {
    const t = readText(chunk);
    if (t && (CARD_KEYWORDS as readonly string[]).includes(t.keyword)) {
      if (!found.has(t.keyword)) found.set(t.keyword, t.text); // §4.2: a reader that finds several uses the first
      continue;
    }
    if (t && t.keyword.startsWith(ASSET_PREFIX)) {
      try {
        assets[`__asset:${t.keyword.slice(ASSET_PREFIX.length)}`] = Uint8Array.fromBase64(t.text.trim());
      } catch {
        /* a damaged legacy asset is left out; the original file still has it */
      }
      continue;
    }
    image.push(chunk);
  }
  const payloads: Payload[] = CARD_KEYWORDS.filter((k) => found.has(k)).map((keyword) => ({
    location: { kind: "png-chunk", keyword },
    ...decodeChunkPayload(found.get(keyword)!),
  }));
  if (!payloads.length) throw new ReadError("no-card", "The picture holds no card.");
  return {
    container: chunks.some((c) => c.type === "acTL") ? "apng" : "png",
    payloads,
    chosen: choose(payloads),
    binaries: { image: writeChunks(image), assets },
  };
}

function unpackCharx(bytes: Uint8Array, maxExpanded: number): Unpacked {
  let files: Record<string, Uint8Array>;
  let expanded = 0;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        expanded += f.originalSize;
        if (expanded > maxExpanded) throw new ReadError("too-large", "The CHARX archive expands to more than the limit.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ReadError) throw e;
    throw new ReadError("bad-zip", "The file is not a readable CHARX (zip) archive.");
  }
  const payloads: Payload[] = [];
  for (const path of ["card_v4.json", "card.json"] as const) {
    const data = files[path];
    if (!data) continue;
    try {
      payloads.push({ location: { kind: "charx-file", path }, json: parseJsonText(decoder.decode(data)) });
    } catch {
      payloads.push({ location: { kind: "charx-file", path }, json: undefined, error: `${path} is not JSON` });
    }
  }
  if (!payloads.length) throw new ReadError("no-card", "The CHARX archive has no card_v4.json or card.json.");
  const assets: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(files)) {
    if (path === "card_v4.json" || path === "card.json" || path.endsWith("/")) continue;
    assets[`embeded://${path}`] = data;
  }
  return { container: "charx", payloads, chosen: choose(payloads), binaries: { assets } };
}

export function unpack(bytes: Uint8Array, options: UnpackOptions = {}): Unpacked {
  if (isPng(bytes)) return unpackPng(bytes);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return unpackCharx(bytes, options.maxExpanded ?? 512 * 1024 * 1024);
  let json: unknown;
  try {
    json = parseJsonText(decoder.decode(bytes));
  } catch {
    throw new ReadError("bad-json", "The file is not JSON, a PNG picture or a CHARX archive.");
  }
  const payload: Payload = { location: { kind: "json-file" }, json };
  return { container: "json", payloads: [payload], chosen: payload, binaries: { assets: {} } };
}
```

- [ ] **Step 5: Export, test, commit**

Add to `index.ts`:
```ts
export * from "./container/unpack.ts";
export * from "./detect.ts";
```

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Add container unpacking (JSON, PNG/APNG, CHARX) and form detection"
```

---

### Task 5: Lorebook entry and book conversion (port of `v4_entry`)

**Goal:** `v4Entry` converts one lorebook entry exactly as card_v4.py:201-260 does, recording each change. `convertBook` converts a whole book (card_v4.py:333-347), and is shared by cards and standalone lorebook files. A `fromV4` mode does only a V4 reader's duties.

**Files:**
- Create: `packages/core/src/lift/entry.ts`, `packages/core/src/lift/book.ts`
- Test: `packages/core/test/entry.test.ts`

**Acceptance Criteria:**
- [ ] The six Python-derived cases in Step 1 give exactly the Python output once `extensions.ccedit` is removed
- [ ] Dropped values are kept: `secondary_keys` with `selective: false`, a numeric `position`, an unparseable `@@priority`, and non-string keys each give a `loss` change and an entry in the entry's `extensions.ccedit.original`
- [ ] Each mechanical step records one change with path `{entryPath}` or `{entryPath}/content` (`lorebook.defaults`, `lorebook.decorators-gather`, `lorebook.secondary-keys`, `lorebook.position`, `lorebook.risu-decorators`, `lorebook.entry-locales`, `lorebook.ids`, `placeholders`)
- [ ] With `fromV4: true`, the content is left byte-for-byte as written unless a removed field adds a line; it is split by §9.1 (no gathering), `@@end`/`@@priority` are left alone, `<BOT>` is not rewritten, and `extensions.localizations` is not moved. Removed V3 fields (`position`, `secondary_keys`, `selective`) are still converted
- [ ] `convertBook` drops non-object entries (a `loss`), assigns ids that avoid every id the book came with (`spoken`), null-strips the book fields, and defaults `extensions` to `{}`
- [ ] The input entry object is never mutated

**Verify:** `pnpm vitest run packages/core/test/entry.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

The expected values were produced by running `v4_entry` from `../chatbot/companion/card_v4.py`.

`packages/core/test/entry.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { v4Entry, type EntryContext } from "../src/lift/entry.ts";
import { convertBook } from "../src/lift/book.ts";
import { Recorder } from "../src/recorder.ts";
import { clone, isObject, type Json, type JsonObject } from "../src/json.ts";

/** Remove ccedit from every extensions object, as the golden comparison does. */
export function withoutOwn(v: Json): Json {
  if (Array.isArray(v)) return v.map(withoutOwn);
  if (!isObject(v)) return v;
  const out: JsonObject = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "extensions" && isObject(x)) {
      const { ccedit: _own, ...rest } = x;
      out[k] = withoutOwn(rest);
    } else out[k] = withoutOwn(x);
  }
  return out;
}

const ctx = (over: Partial<EntryContext> = {}): EntryContext => ({
  taken: new Set(), spoken: new Set(), n: 1, path: "/data/character_book/entries/0", rec: new Recorder(), fromV4: false, ...over,
});

describe("v4Entry matches card_v4.py", () => {
  test("gathering, second keys with escapes, position", () => {
    const e = { keys: ["a", 1], content: "@@depth 3\n\n@@role system\nText", secondary_keys: ["x, y", "b\\c"], selective: true, position: "after_char" };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      content: "@@depth 3\n@@role system\n@@additional_keys x\\, y,b\\\\c\n@@position after_char\n\nText",
      enabled: true, extensions: {}, id: "entry-1", insertion_order: 0, keys: ["a"], use_regex: false,
    });
  });
  test("@@end after @@depth, slug id, @@priority after body stays text", () => {
    const e = { content: "@@depth 2\n@@end\nhi\n@@priority 4", comment: "Old Keep!" };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      comment: "Old Keep!", content: "@@depth 0\n\nhi\n@@priority 4", enabled: true, extensions: {}, id: "old-keep",
      insertion_order: 0, keys: [], use_regex: false,
    });
  });
  test("@@end before @@depth, first @@priority wins, regex entry drops second keys", () => {
    const e = { content: "@@end\n@@depth 2\n@@priority 2.5\n@@priority 9\nbody", name: "N", secondary_keys: "a, b", selective: false, use_regex: true };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      content: "@@depth 2\n\nbody", enabled: true, extensions: {}, id: "n", insertion_order: 0, keys: [], name: "N",
      priority: 2.5, use_regex: true,
    });
  });
  test("new second keys go before existing ones; entry locales move out of extensions", () => {
    const e = {
      content: "@@additional_keys z\nbody", secondary_keys: ["q"], selective: true, id: 5,
      extensions: { localizations: { fr: { content: "@@depth 1\n\n<BOT> fr", secondary_keys: ["fq"] } }, other: null },
    };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      content: "@@additional_keys q\n@@additional_keys z\n\nbody", enabled: true, extensions: { other: null }, id: 5,
      insertion_order: 0, keys: [], localizations: { fr: { additional_keys: ["fq"], content: "{{char}} fr" } }, use_regex: false,
    });
  });
  test("taken id gets a new one; placeholders", () => {
    const e = { content: "plain <USER>", id: "a" };
    expect(withoutOwn(v4Entry(e, ctx({ taken: new Set(["a"]), n: 7 })))).toEqual({
      content: "plain {{user}}", enabled: true, extensions: {}, id: "entry-7", insertion_order: 0, keys: [], use_regex: false,
    });
  });
  test("existing @@position wins; null and wrong-typed defaults", () => {
    const e = { content: "@@position before_char\nx", position: "before_char", enabled: null, insertion_order: true };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      content: "@@position before_char\n\nx", enabled: true, extensions: {}, id: "entry-1", insertion_order: 0, keys: [], use_regex: false,
    });
  });
});

describe("losses are kept and recorded", () => {
  test("dropped second keys, numeric position, bad priority, non-string keys", () => {
    const c = ctx();
    const out = v4Entry({ keys: ["k", 2], content: "@@priority high\nx", secondary_keys: ["q"], selective: false, position: 1 }, c);
    expect((out.extensions as JsonObject).ccedit).toEqual({
      original: {
        "/keys": ["k", 2],
        "/secondary_keys": ["q"],
        "/selective": false,
        "/position": 1,
        "/content@@priority": ["@@priority high"],
      },
    });
    const losses = c.rec.changes.filter((ch) => ch.kind === "loss").map((ch) => ch.step);
    expect(losses).toEqual(["lorebook.defaults", "lorebook.secondary-keys", "lorebook.position", "lorebook.risu-decorators"]);
  });
  test("input is not mutated", () => {
    const e = { keys: ["a"], content: "<BOT>", extensions: { localizations: { fr: { content: "x" } } } };
    const before = clone(e);
    v4Entry(e, ctx());
    expect(e).toEqual(before);
  });
});

describe("fromV4", () => {
  test("content untouched when nothing is added", () => {
    expect(v4Entry({ id: "x", keys: [], content: "@@end\n<BOT>" }, ctx({ fromV4: true })).content).toBe("@@end\n<BOT>");
  });
  test("only reader duties and removed fields", () => {
    const e = { id: "x", keys: [], content: "@@end\n\n@@depth 2\n<BOT>", position: "before_char", extensions: { localizations: { a: 1 } } };
    const out = withoutOwn(v4Entry(e, ctx({ fromV4: true })));
    expect(out).toEqual({
      id: "x", keys: [], content: "@@end\n@@position before_char\n\n@@depth 2\n<BOT>", use_regex: false, enabled: true,
      insertion_order: 0, extensions: { localizations: { a: 1 } },
    });
  });
});

describe("convertBook", () => {
  test("non-object entries, spoken ids, book fields", () => {
    const rec = new Recorder();
    const book: JsonObject = {
      name: null, scan_depth: null, token_budget: 500,
      entries: [{ keys: ["a"], content: "A", comment: "The Keep" }, { id: "the-keep", keys: ["b"], content: "B" }, "junk", { id: true, keys: [], content: "F", comment: "" }],
    };
    const out = convertBook(book, rec, "/data/character_book", false);
    expect((out.entries as JsonObject[]).map((e) => e.id)).toEqual(["the-keep-2", "the-keep", "entry-3"]);
    expect("name" in out).toBe(false);
    expect("scan_depth" in out).toBe(false);
    expect(out.token_budget).toBe(500);
    expect((withoutOwn(out) as JsonObject).extensions).toEqual({});
    expect(rec.changes.some((c) => c.kind === "loss" && c.path === "/data/character_book/entries")).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/entry.test.ts`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement `lift/entry.ts`**

```ts
import { clone, dictOf, isIdLike, isObject, pyTruthy, string, withoutNulls, type Json, type JsonObject } from "../json.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { macros } from "../text.ts";
import { decoratorName, decoratorValue, gatherV3, joinContent, joinList, splitV4, withoutDecorators } from "../decorators.ts";

export interface EntryContext {
  /** Ids given out so far in this book (as strings). */
  taken: Set<string>;
  /** Every id the book's entries came with: a new id never takes one of these. */
  spoken: ReadonlySet<string>;
  /** 1-based place of the entry among the book's object entries (for `entry-{n}`). */
  n: number;
  /** JSON Pointer of the entry in the V4 document. */
  path: string;
  rec: Recorder;
  /** The card is already V4: only a reader's duties (§2.3, §13.4 for removed fields). */
  fromV4: boolean;
}

export const ENTRY_FIELDS = new Set([
  "id", "name", "comment", "keys", "use_regex", "case_sensitive", "constant", "enabled", "content",
  "insertion_order", "priority", "localizations", "extensions",
]);

/** secondary_keys read as §13.4 step 4 says: an array of strings, or one string split at commas. */
export function readSecondary(value: Json | undefined): string[] {
  if (typeof value === "string") return value.split(",").map((k) => k.trim()).filter((k) => k !== "");
  if (Array.isArray(value)) return value.filter((k): k is string => typeof k === "string" && k.trim() !== "");
  return [];
}

/** v4_entry (card_v4.py:201-260), recording what it changes. */
export function v4Entry(entry: JsonObject, ctx: EntryContext): JsonObject {
  const { rec, path } = ctx;
  const source = clone(entry);
  const e: JsonObject = {};
  const nulls: string[] = [];
  for (const [k, v] of Object.entries(source)) {
    if (v === null && ENTRY_FIELDS.has(k)) {
      nulls.push(k);
      continue;
    }
    e[k] = ENTRY_FIELDS.has(k) && k !== "extensions" ? withoutNulls(v) : v;
  }
  if (nulls.length) {
    rec.add({ step: "nulls-and-types", kind: "info", path, before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields of this lorebook entry were read as absent: ${nulls.join(", ")}.` });
  }
  // One extensions object for the whole conversion, so every keepOriginal below lands in it.
  const ext0 = e.extensions;
  e.extensions = { ...dictOf(ext0) };
  if (ext0 !== undefined && !isObject(ext0)) {
    keepOriginal(e, "/extensions", ext0);
    rec.add({ step: "nulls-and-types", kind: "loss", path: `${path}/extensions`, before: ext0, after: {}, specRef: "§2.3",
      message: "This entry's extensions weren't an object and were read as empty." });
  }

  // Defaults (§13.4 step 1, §8.2).
  const defaulted: string[] = [];
  if (e.use_regex !== true) {
    if (e.use_regex !== false) defaulted.push("use_regex");
    e.use_regex = false;
  }
  if (e.enabled !== false) {
    if (e.enabled !== true) defaulted.push("enabled");
    e.enabled = true;
  }
  if (typeof e.insertion_order !== "number") {
    defaulted.push("insertion_order");
    e.insertion_order = 0;
  }
  const keys0 = e.keys;
  if (Array.isArray(keys0)) {
    const keys = keys0.filter((k): k is string => typeof k === "string");
    if (keys.length !== keys0.length) {
      keepOriginal(e, "/keys", keys0);
      rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/keys`, before: keys0, after: keys, specRef: "§2.3",
        message: "Keys that aren't text were left out of this entry's keys." });
    }
    e.keys = keys;
  } else {
    if (keys0 === undefined) defaulted.push("keys");
    else {
      keepOriginal(e, "/keys", keys0);
      rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/keys`, before: keys0, after: [], specRef: "§2.3",
        message: "This entry's keys weren't a list and were read as none." });
    }
    e.keys = [];
  }
  if (defaulted.length) {
    rec.add({ step: "lorebook.defaults", kind: "mechanical", path, before: undefined,
      after: Object.fromEntries(defaulted.map((k) => [k, e[k]!])), specRef: "§13.4",
      message: `Missing fields of this entry were given their defaults: ${defaulted.join(", ")}.` });
  }

  // Content: the decorators as one run (§13.4 step 6), or §9.1's reading on a V4 card.
  const original = typeof e.content === "string" ? e.content : "";
  if (e.content !== undefined && typeof e.content !== "string") {
    keepOriginal(e, "/content", e.content);
    rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/content`, before: e.content, after: "", specRef: "§2.3",
      message: "This entry's content wasn't text and was read as empty." });
  }
  let { run, body } = ctx.fromV4 ? splitV4(original) : gatherV3(original);
  if (!ctx.fromV4 && joinContent(run, body) !== original && run.length) {
    rec.add({ step: "lorebook.decorators-gather", kind: "mechanical", path: `${path}/content`, before: original,
      after: joinContent(run, body), specRef: "§13.4 step 6", message: "The entry's decorators were gathered into one run at the start." });
  }
  const named = (name: string): number[] => run.flatMap((line, i) => (decoratorName(line) === name ? [i] : []));
  // On a V4 card the content is rewritten only when a removed field adds a line (§2.6: write what you changed).
  let touched = false;

  // secondary_keys and selective (§13.4 step 4).
  const hadSecondary = "secondary_keys" in e;
  const hadSelective = "selective" in e;
  const secondary0 = e.secondary_keys;
  const selective = e.selective;
  delete e.secondary_keys;
  delete e.selective;
  const secondary = readSecondary(secondary0);
  if (selective === true && secondary.length && e.use_regex !== true) {
    const line = `@@additional_keys ${joinList(secondary)}`;
    const at = named("additional_keys");
    run.splice(at.length ? at[0]! : run.length, 0, line);
    touched = true;
    rec.add({ step: "lorebook.secondary-keys", kind: "mechanical", path: `${path}/content`, before: secondary0 ?? null,
      after: line, specRef: "§13.4 step 4", message: "The entry's second keys became an @@additional_keys line." });
  } else if (secondary.length) {
    keepOriginal(e, "/secondary_keys", secondary0!);
    if (hadSelective && selective !== null) keepOriginal(e, "/selective", selective!);
    rec.add({ step: "lorebook.secondary-keys", kind: "loss", path, before: secondary0!, after: undefined, specRef: "§13.4 step 4",
      message: "The entry's second keys were dropped: V3 ignores them unless selective is true and use_regex is not." });
  } else if (hadSecondary || hadSelective) {
    rec.add({ step: "lorebook.secondary-keys", kind: "info", path, before: undefined, after: undefined, specRef: "§13.4 step 4",
      message: "The entry's empty secondary_keys and selective fields were removed." });
  }

  // position (§13.4 step 3).
  const hadPosition = "position" in e;
  const position = e.position;
  delete e.position;
  if (position === "before_char" || position === "after_char") {
    if (!named("position").length) {
      run.push(`@@position ${position}`);
      touched = true;
      rec.add({ step: "lorebook.position", kind: "mechanical", path: `${path}/content`, before: position,
        after: `@@position ${position}`, specRef: "§13.4 step 3", message: `The entry's position became @@position ${position}.` });
    } else {
      rec.add({ step: "lorebook.position", kind: "info", path, before: position, after: undefined, specRef: "§13.4 step 3",
        message: "The entry's position field was removed; its own @@position decorator stays." });
    }
  } else if (hadPosition && position !== "" && position !== null && position !== undefined) {
    keepOriginal(e, "/position", position);
    rec.add({ step: "lorebook.position", kind: "loss", path, before: position, after: undefined, specRef: "§13.4 step 3, App. F.1",
      message: `The entry's position ${JSON.stringify(position)} isn't before_char or after_char, and was dropped.` });
  }

  if (!ctx.fromV4) {
    // RisuAI's @@end and @@priority (§13.4 step 7).
    const ends = named("end");
    const depths = named("depth");
    if (ends.length && depths.length) {
      const drop = ends.at(-1)! > depths.at(-1)! ? new Set([...depths, ...ends.slice(0, -1)]) : new Set(ends);
      run = run.filter((_, i) => !drop.has(i));
    }
    if (ends.length) {
      run = run.map((line) => (decoratorName(line) === "end" ? "@@depth 0" : line));
      rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/content`, before: "@@end", after: "@@depth 0",
        specRef: "§13.4 step 7", message: "RisuAI's @@end became @@depth 0 (the later of @@end and @@depth decides)." });
    }
    const priorities = named("priority");
    if (priorities.length) {
      const lines = priorities.map((i) => run[i]!);
      const value = (decoratorValue(lines[0]!) ?? "").trim();
      if (/^-?\d+(?:\.\d+)?$/.test(value)) {
        e.priority = Number(value);
        rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/priority`, before: lines[0]!,
          after: e.priority, specRef: "§13.4 step 7", message: "RisuAI's @@priority became the entry's priority." });
      } else {
        keepOriginal(e, "/content@@priority", lines);
        rec.add({ step: "lorebook.risu-decorators", kind: "loss", path: `${path}/content`, before: lines, after: undefined,
          specRef: "§13.4 step 7", message: "An @@priority line without a number was removed." });
      }
      run = run.filter((_, i) => !priorities.includes(i));
    }
  }

  let content = ctx.fromV4 && !touched ? original : joinContent(run, body);
  if (!ctx.fromV4) {
    const rewritten = macros(content);
    if (rewritten !== content) {
      rec.add({ step: "placeholders", kind: "mechanical", path: `${path}/content`, before: content, after: rewritten,
        specRef: "§13.2 step 7", message: "<BOT>, <CHAR> and <USER> became {{char}} and {{user}}." });
    }
    content = rewritten;
  }
  e.content = content;

  // The entry's translations (§13.4 step 5).
  const ext = e.extensions as JsonObject;
  if (!ctx.fromV4 && "localizations" in ext) {
    const locales = ext.localizations;
    delete ext.localizations;
    if (isObject(locales) && Object.keys(locales).length) {
      let held: JsonObject = { ...dictOf(e.localizations) };
      const skipped: string[] = [];
      for (const [tag, found] of Object.entries(locales)) {
        if (!isObject(found)) {
          skipped.push(tag);
          continue;
        }
        const loc: JsonObject = {};
        for (const [k, v] of Object.entries(found)) loc[k === "secondary_keys" ? "additional_keys" : k] = v;
        if (typeof loc.content === "string") loc.content = macros(withoutDecorators(loc.content));
        held = { ...held, [tag]: loc };
      }
      e.localizations = withoutNulls(held);
      rec.add({ step: "lorebook.entry-locales", kind: "mechanical", path: `${path}/localizations`, before: locales,
        after: e.localizations, specRef: "§13.4 step 5", message: "The entry's translations moved out of its extensions." });
      if (skipped.length) {
        const orig = Object.fromEntries(skipped.map((t) => [t, locales[t]!]));
        keepOriginal(e, "/extensions/localizations", orig);
        rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}/localizations`, before: orig, after: undefined,
          specRef: "§13.4 step 5", message: `Translations that weren't objects were dropped: ${skipped.join(", ")}.` });
      }
    } else if (!isObject(locales) && locales !== null) {
      keepOriginal(e, "/extensions/localizations", locales!);
      rec.add({ step: "lorebook.entry-locales", kind: "loss", path, before: locales!, after: undefined, specRef: "§13.4 step 5",
        message: "The entry's extensions.localizations wasn't an object and was dropped." });
    }
  }

  // id (§13.4 step 2).
  const id = e.id;
  if (!(isIdLike(id) && !ctx.taken.has(String(id)))) {
    const title = string(pyTruthy(e.comment) ? e.comment : e.name);
    const stem = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `entry-${ctx.n}`;
    let candidate = stem;
    let count = 2;
    while (ctx.taken.has(candidate) || ctx.spoken.has(candidate)) candidate = `${stem}-${count++}`;
    e.id = candidate;
    rec.add({ step: "lorebook.ids", kind: "mechanical", path: `${path}/id`, before: id as Json | undefined, after: candidate,
      specRef: "§13.4 step 2", message: id === undefined ? "The entry was given an id." : "The entry's id was missing or taken, and it was given a new one." });
  }
  ctx.taken.add(String(e.id));
  return e;
}
```

- [ ] **Step 4: Implement `lift/book.ts`**

```ts
import { dictOf, isIdLike, isObject, listed, withoutNulls, type JsonObject } from "../json.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { v4Entry } from "./entry.ts";

const BOOK_FIELDS = ["name", "description", "scan_depth", "token_budget", "recursive_scanning", "localizations"];

/** A V3 (or V4) lorebook converted entry by entry (card_v4.py:333-345). `path` points at the book. Returns a new
 * object. */
export function convertBook(source: JsonObject, rec: Recorder, path: string, fromV4: boolean): JsonObject {
  const book: JsonObject = { ...source };
  const raw = listed(book.entries);
  const rows = raw.filter(isObject);
  if (rows.length !== raw.length) {
    const dropped = raw.filter((e) => !isObject(e));
    keepOriginal(book, "/entries (not objects)", dropped);
    rec.add({ step: "lorebook.ids", kind: "loss", path: `${path}/entries`, before: dropped, after: undefined, specRef: "§8.2",
      message: `${dropped.length} lorebook entries weren't objects and were left out.` });
  }
  const spoken = new Set(rows.flatMap((e) => (isIdLike(e.id) ? [String(e.id)] : [])));
  const taken = new Set<string>();
  book.entries = rows.map((e, i) => v4Entry(e, { taken, spoken, n: i + 1, path: `${path}/entries/${i}`, rec, fromV4 }));
  for (const key of BOOK_FIELDS) {
    if (!(key in book)) continue;
    const v = book[key]!;
    if (v === null) delete book[key];
    else book[key] = withoutNulls(v);
  }
  book.extensions = dictOf(book.extensions);
  return book;
}
```

`keepOriginal(book, ...)` runs before `book.extensions = dictOf(book.extensions)`. When the book had no `extensions`, `keepOriginal` creates it, and `dictOf` returns the same object, so the kept value stays.

- [ ] **Step 5: Test, typecheck, commit**

Run: `pnpm vitest run packages/core/test/entry.test.ts && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Port lorebook entry conversion (v4_entry) with change records"
```

---

### Task 6: Card conversion (port of `v3_as_v4`), V1/V2 lift, V4 reading, `liftJson`

**Goal:** `liftJson(json)` turns any card or lorebook JSON into a V4 document plus an `UpgradeReport`. V3 conversion is a line-for-line port of card_v4.py:278-357 with every change recorded. V1 and V2 are first made into V3 (Appendix D). V4 input gets only a reader's duties (§2.3, CHANGES_V4 §14).

**Files:**
- Create: `packages/core/src/lift/pov.ts`, `packages/core/src/lift/card.ts`, `packages/core/src/lift/lift.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/pov.test.ts`, `packages/core/test/card.test.ts`

**Acceptance Criteria:**
- [ ] `readPov` and `liftedNotes` give the Python results in `pov.test.ts`
- [ ] The V3 sample card in `card.test.ts` lifts to exactly the Python output (ccedit removed). Its report holds `label`, `defaults`, `tags-rating` (judgement), `tags-pov` (judgement), `placeholders` and lorebook changes
- [ ] Each judgement's `alternatives[0]` restores the value from before the step, and applying it with `applyPatch` gives the card without that reading
- [ ] An unparseable string `talkativeness` is a `loss`, kept at `extensions.ccedit.original["/extensions/talkativeness"]`
- [ ] `creator_notes_multilingual` on a card that has locales is a `loss` and kept; on a card with none it becomes locales (§13.2 step 4)
- [ ] A V1 card becomes V4 with defaults, and its non-V1 top-level keys are kept under `extensions.ccedit.original`
- [ ] A V4 card keeps `extensions` untouched (including keys named like 3.1's), keeps decorators and `<BOT>` as they are, turns null greeting items into `""` (card and locales), converts removed forms, writes `spec_version` `"4.0"`, and records an info change for a newer minor version
- [ ] `lorebook_v3`, `lorebook_v4` and bare `{ entries }` files become `{ spec: "lorebook_v4", spec_version: "4.0", data }`

**Verify:** `pnpm vitest run packages/core/test/pov.test.ts packages/core/test/card.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/pov.test.ts` (expected values from card_v4.py):
```ts
import { expect, test } from "vitest";
import { liftedNotes, povTags, readPov } from "../src/lift/pov.ts";

test("readPov", () => {
  expect(readPov(["Male POV", "x"], undefined)).toEqual({ genders: ["male"] });
  expect(readPov(["any pov"], { genders: ["male"] })).toEqual({ genders: [] });
  expect(readPov(["female pov", "any pov"], { genders: ["nonbinary"], role: "r" })).toEqual({ genders: ["female", "nonbinary"], role: "r" });
  expect(readPov(["male pov"], { genders: ["male"] })).toEqual({ genders: ["male"] });
  expect(readPov(["fantasy"], undefined)).toBeUndefined();
});

test("povTags", () => {
  expect(povTags({ genders: [] })).toEqual(["any pov"]);
  expect(povTags({ genders: ["male", "female"] })).toEqual(["female pov", "male pov"]);
  expect(povTags({ role: "x" })).toEqual([]);
});

test("liftedNotes", () => {
  expect(liftedNotes({ en: "Hi", de: " Hallo ", "bad_tag!": "x", fr: "" }, "de")).toEqual({
    locales: { en: { creator_notes: "Hi" } },
    shown: "Hallo",
  });
});
```

`packages/core/test/card.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { applyPatch } from "../src/patch.ts";
import type { JsonObject } from "../src/json.ts";
import { withoutOwn } from "./entry.test.ts";

const sample = {
  spec: "chara_card_v3", spec_version: "3.0",
  data: {
    name: "A", tags: ["NSFW", "male pov"], description: "<BOT> meets <user>",
    character_book: {
      entries: [
        { keys: ["k"], content: "x\n@@depth 2", secondary_keys: "a,b\\\\,c", selective: true, position: "before_char", comment: "The Keep" },
        { id: "the-keep", keys: [], content: "@@end\nhi" },
      ],
    },
  },
};

describe("v3 → v4 (card_v4.py parity)", () => {
  const { doc, report } = liftJson(sample, { appendixF: false });
  test("document", () => {
    expect(withoutOwn(doc)).toEqual({
      spec: "chara_card_v4", spec_version: "4.0",
      data: {
        name: "A", tags: ["NSFW", "male pov"], description: "{{char}} meets {{user}}",
        character_book: {
          entries: [
            { keys: ["k"], content: "@@additional_keys a,b\\\\,c\n@@position before_char\n\nx\n@@depth 2", comment: "The Keep",
              use_regex: false, enabled: true, insertion_order: 0, extensions: {}, id: "the-keep-2" },
            { id: "the-keep", keys: [], content: "@@depth 0\n\nhi", use_regex: false, enabled: true, insertion_order: 0, extensions: {} },
          ],
          extensions: {},
        },
        extensions: {}, creator: "", character_version: "", personality: "", scenario: "", mes_example: "",
        system_prompt: "", post_history_instructions: "", first_mes: "", creator_notes: "",
        alternate_greetings: [], group_only_greetings: [], rating: "adult", user_pov: { genders: ["male"] },
      },
    });
  });
  test("report", () => {
    expect(report.form).toBe("v3");
    const steps = report.changes.map((c) => `${c.kind}:${c.step}`);
    for (const s of ["mechanical:label", "mechanical:defaults", "judgement:tags-rating", "judgement:tags-pov", "mechanical:placeholders", "mechanical:lorebook.secondary-keys", "mechanical:lorebook.risu-decorators"]) {
      expect(steps).toContain(s);
    }
  });
  test("rejecting the judgements restores the earlier values", () => {
    let rejected = doc;
    for (const c of report.changes.filter((c) => c.kind === "judgement")) rejected = applyPatch(rejected, c.alternatives![0]!.apply);
    const data = rejected.data as JsonObject;
    expect("rating" in data).toBe(false);
    expect("user_pov" in data).toBe(false);
  });
});

describe("losses", () => {
  test("bad talkativeness", () => {
    const { doc, report } = liftJson({ spec: "chara_card_v3", data: { name: "Q", extensions: { talkativeness: "lots" } } });
    const data = doc.data as JsonObject;
    expect("talkativeness" in data).toBe(false);
    expect((data.extensions as JsonObject).ccedit).toEqual({ original: { "/extensions/talkativeness": "lots" } });
    expect(report.changes.some((c) => c.kind === "loss" && c.step === "v31-keys")).toBe(true);
  });
  test("notes map on a card with locales", () => {
    const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "N", creator_notes_multilingual: { en: "Hi" }, extensions: { localizations: { locales: { es: { name: "Hola" } } } } } });
    const data = doc.data as JsonObject;
    expect(data.localizations).toEqual({ es: { name: "Hola" } });
    expect((data.extensions as JsonObject).ccedit).toEqual({ original: { "/creator_notes_multilingual": { en: "Hi" } } });
  });
  test("notes map on a card without locales", () => {
    const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "N", creator_notes: "Hallo (alt)", creator_notes_multilingual: { en: "Hi", de: "Hallo" }, extensions: { localizations: { language: "de-AT" } } } });
    const data = doc.data as JsonObject;
    expect(data.creator_notes).toBe("Hallo");
    expect(data.language).toBe("de-AT");
    expect(data.localizations).toEqual({ en: { creator_notes: "Hi" } });
  });
});

describe("v1", () => {
  test("six fields, defaults, the rest kept", () => {
    const { doc, report } = liftJson({ name: "Old", description: "<BOT>", first_mes: "Hi <USER>", avatar: "none" });
    const data = doc.data as JsonObject;
    expect(report.form).toBe("v1");
    expect(data.description).toBe("{{char}}");
    expect(data.first_mes).toBe("Hi {{user}}");
    expect(data.group_only_greetings).toEqual([]);
    expect((data.extensions as JsonObject).ccedit).toEqual({ original: { "/avatar": "none" } });
  });
});

describe("v4 reader duties", () => {
  const { doc, report } = liftJson({
    spec: "chara_card_v4", spec_version: "4.1",
    data: {
      name: "N", tags: null, alternate_greetings: ["a", null],
      localizations: { fr: { alternate_greetings: [null, "b"] } },
      creator_notes_multilingual: { fr: "Salut" },
      assets: [{ type: "x-risu-asset", uri: "embeded://a.png", name: "a", ext: "png" }],
      extensions: { rating: "adult", myapp: { v: null } },
      character_book: { entries: [{ keys: [], content: "@@end\n<BOT>" }] },
    },
  });
  const data = doc.data as JsonObject;
  test("extensions untouched, greetings keep their indexes", () => {
    expect(doc.spec_version).toBe("4.0");
    expect((data.extensions as JsonObject).rating).toBe("adult");
    expect((data.extensions as JsonObject).myapp).toEqual({ v: null });
    expect(data.alternate_greetings).toEqual(["a", ""]);
    expect(data.localizations).toEqual({ fr: { alternate_greetings: ["", "b"] } });
    expect(data.tags).toEqual([]);
    expect("rating" in data).toBe(false);
  });
  test("decorators and placeholders left as written; removed forms converted", () => {
    const entry = ((data.character_book as JsonObject).entries as JsonObject[])[0]!;
    expect(entry.content).toBe("@@end\n<BOT>");
    expect(entry.id).toBe("entry-1");
    expect((data.assets as JsonObject[])[0]!.type).toBe("inline");
    expect("creator_notes_multilingual" in data).toBe(false);
    expect(report.changes.some((c) => c.kind === "info" && c.step === "version")).toBe(true);
  });
});

describe("lorebook files", () => {
  const entry = { keys: ["a"], content: "<BOT>", secondary_keys: ["b"], selective: true };
  const expected = { keys: ["a"], content: "@@additional_keys b\n\n{{char}}", use_regex: false, enabled: true, insertion_order: 0, extensions: {}, id: "entry-1" };
  test.each([
    [{ spec: "lorebook_v3", data: { entries: [entry] } }, {}],
    [{ entries: [entry], name: "Book" }, { name: "Book" }],
  ])("%j", (input, extra) => {
    const { doc, kind } = liftJson(input);
    expect(kind).toBe("lorebook");
    expect(withoutOwn(doc)).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [expected], extensions: {}, ...extra } });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/pov.test.ts packages/core/test/card.test.ts`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement `lift/pov.ts`**

```ts
import { isObject, string, type Json, type JsonObject } from "../json.ts";
import { languageTag } from "../text.ts";

const POV_TAGS: readonly (readonly [string, string])[] = [["female pov", "female"], ["male pov", "male"]];
const POV_ANY = "any pov";
const ALL_POV = [...POV_TAGS.map(([t]) => t), POV_ANY];

/** pov_tags: the tags a user_pov's genders gives. */
export function povTags(pov: Json | undefined): string[] {
  const genders = isObject(pov) ? pov.genders : undefined;
  if (!Array.isArray(genders)) return [];
  const tags = POV_TAGS.filter(([, g]) => genders.includes(g)).map(([t]) => t);
  return tags.length ? tags : genders.length ? [] : [POV_ANY];
}

/** read_pov (§13.3): user_pov with the point-of-view tags compared as 3.1 says; undefined when there is none. */
export function readPov(tags: readonly string[], pov: Json | undefined): JsonObject | undefined {
  const low = tags.map((t) => t.trim().toLowerCase());
  const own = isObject(pov) ? { ...pov } : undefined;
  const held = new Set(ALL_POV.filter((t) => low.includes(t)));
  const given = new Set(povTags(own));
  if (!held.size || (held.size === given.size && [...held].every((t) => given.has(t)))) return own;
  const named = POV_TAGS.filter(([t]) => held.has(t)).map(([, g]) => g);
  const was = own && Array.isArray(own.genders) ? own.genders : [];
  const genders: Json[] = named.length ? [...named, ...(was.includes("nonbinary") ? ["nonbinary"] : [])] : [];
  return { ...(own ?? {}), genders };
}

/** lifted_notes (§13.2 step 4): locales from a creator_notes_multilingual map, and the text for the card's own
 * language (`own`, a primary subtag; "" for none). */
export function liftedNotes(notes: JsonObject, own: string): { locales: JsonObject; shown: string | undefined } {
  const locales: JsonObject = {};
  let shown: string | undefined;
  for (const [code, text] of Object.entries(notes)) {
    const tag = languageTag(code);
    if (!tag || !string(text)) continue;
    if (own && tag.toLowerCase() === own.toLowerCase()) shown = string(text);
    else locales[tag] = { creator_notes: text };
  }
  return { locales, shown };
}
```

- [ ] **Step 4: Implement `lift/card.ts`**

```ts
import {
  clone, deepEqual, dictOf, indexedNulls, INDEXED_LISTS, isObject, listed, withoutNulls, type Json, type JsonObject,
} from "../json.ts";
import { pointer, setOrRemove } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { macros, parseNumber } from "../text.ts";
import { convertBook } from "./book.ts";
import { liftedNotes, readPov } from "./pov.ts";

export const V4_STANDARD = ["narration", "user_pov", "depth_prompt", "rating", "license", "talkativeness"] as const;
const STANDARD_EXT = new Set<string>([...V4_STANDARD, "localizations", "asset_info"]);
export const V4_FIELDS = new Set([
  "name", "nickname", "creator", "character_version", "tags", "source", "creation_date", "modification_date",
  "description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions",
  "depth_prompt", "first_mes", "alternate_greetings", "group_only_greetings", "creator_notes", "rating", "license",
  "content_warnings", "characters_adult", "narration", "user_pov", "talkativeness", "appearance", "picture_prompt",
  "voice", "language", "localizations", "assets", "character_book", "scripts", "variables", "extensions",
]);
const STRING_DEFAULTS = [
  "name", "creator", "character_version", "description", "personality", "scenario", "mes_example", "system_prompt",
  "post_history_instructions", "first_mes", "creator_notes",
];
const LIST_DEFAULTS = ["tags", "alternate_greetings", "group_only_greetings"];
const MACRO_TEXTS = [
  "description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions", "first_mes", "appearance",
];
const V1_FIELDS = ["name", "description", "personality", "scenario", "first_mes", "mes_example"];

/** Appendix D: a V1 card's six fields into data; its other top-level keys kept. */
export function v1AsV3(card: JsonObject, rec: Recorder): JsonObject {
  const data: JsonObject = {};
  for (const [k, v] of Object.entries(card)) {
    if (V1_FIELDS.includes(k)) data[k] = clone(v);
    else keepOriginal(data, `/${k}`, clone(v));
  }
  rec.add({ step: "v1-to-v2", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "App. D",
    message: "A V1 card: its six fields were moved into data; any other top-level keys are kept in extensions.ccedit." });
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** The card's data copied, with nulls of fields V4 defines dropped (§2.3). */
function copyData(src: JsonObject, rec: Recorder): JsonObject {
  const data: JsonObject = {};
  const nulls: string[] = [];
  for (const [k, v] of Object.entries(src)) {
    if (v === null && V4_FIELDS.has(k)) nulls.push(k);
    else data[k] = clone(v);
  }
  if (nulls.length) {
    rec.add({ step: "nulls-and-types", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields were read as absent: ${nulls.join(", ")}.` });
  }
  return data;
}

/** data.extensions as an object; returns whether it was missing. */
function ensureExtensions(data: JsonObject, rec: Recorder): boolean {
  const ext0 = data.extensions;
  if (isObject(ext0)) return false;
  data.extensions = {};
  if (ext0 === undefined) return true;
  keepOriginal(data, "/extensions", ext0);
  rec.add({ step: "nulls-and-types", kind: "loss", path: "/data/extensions", before: ext0, after: {}, specRef: "§2.3",
    message: "The card's extensions weren't an object and were read as empty." });
  return false;
}

/** card_v4.py:291-302: greetings keep their indexes; nulls out of V4 fields; required fields defaulted. */
function tidy(data: JsonObject, rec: Recorder, defaulted: string[]): void {
  for (const key of INDEXED_LISTS) {
    const v = data[key];
    if (Array.isArray(v)) data[key] = v.map((x) => (x === null ? "" : x));
  }
  for (const key of V4_FIELDS) {
    if (key === "extensions" || key === "character_book" || !(key in data)) continue;
    data[key] = withoutNulls(data[key]!);
  }
  const wrong = (key: string, value: Json) => {
    keepOriginal(data, `/${key}`, value);
    rec.add({ step: "nulls-and-types", kind: "loss", path: `/data/${key}`, before: value, after: data[key]!, specRef: "§2.3",
      message: `${key} wasn't the right kind of value and was read as absent.` });
  };
  for (const key of STRING_DEFAULTS) {
    const v = data[key];
    if (typeof v === "string") continue;
    data[key] = "";
    if (v === undefined) defaulted.push(key);
    else wrong(key, v);
  }
  for (const key of LIST_DEFAULTS) {
    const v = data[key];
    if (Array.isArray(v)) {
      const kept = v.filter((x) => typeof x === "string");
      data[key] = kept;
      if (kept.length !== v.length) wrong(key, v);
      continue;
    }
    data[key] = [];
    if (v === undefined) defaulted.push(key);
    else wrong(key, v);
  }
  if (defaulted.length) {
    rec.add({ step: "defaults", kind: "mechanical", path: "/data", before: undefined,
      after: Object.fromEntries(defaulted.map((k) => [k, data[k]!])), specRef: "§2.3, §5",
      message: `Missing required fields were given their defaults: ${defaulted.join(", ")}.` });
  }
}

/** §13.2 step 4, shared by V3 conversion and V4 reading. */
function liftNotes(data: JsonObject, locales: JsonObject, rec: Recorder): void {
  if (!("creator_notes_multilingual" in data)) return;
  const notes = data.creator_notes_multilingual!;
  delete data.creator_notes_multilingual;
  if (isObject(notes) && Object.keys(locales).length === 0) {
    const own = (typeof data.language === "string" ? data.language : "").split("-")[0]!;
    const lifted = liftedNotes(notes, own);
    Object.assign(locales, lifted.locales);
    if (lifted.shown !== undefined && lifted.shown !== data.creator_notes) data.creator_notes = lifted.shown;
    rec.add({ step: "notes-multilingual", kind: "mechanical", path: "/data/localizations", before: notes, after: lifted.locales,
      specRef: "§13.2 step 4", message: "creator_notes_multilingual became locales holding creator_notes." });
  } else {
    keepOriginal(data, "/creator_notes_multilingual", notes);
    rec.add({ step: "notes-multilingual", kind: "loss", path: "/data", before: notes, after: undefined, specRef: "§13.2 step 4",
      message: "creator_notes_multilingual was removed: the card has locales, and a reader of such a card doesn't read the map." });
  }
}

function placeAssetInfo(data: JsonObject, info: Json | undefined, rec: Recorder): void {
  const assets = Array.isArray(data.assets) ? data.assets : [];
  assets.forEach((a, i) => {
    if (isObject(a) && a.type === "x-risu-asset") {
      a.type = "inline";
      rec.add({ step: "assets", kind: "mechanical", path: `/data/assets/${i}/type`, before: "x-risu-asset", after: "inline",
        specRef: "§7.3, §13.2 step 5", message: "The legacy asset type x-risu-asset is written inline." });
    }
  });
  if (info === undefined) return;
  const unplaced: Json[] = Array.isArray(info) ? [] : [info];
  for (const about of listed(info)) {
    if (!isObject(about)) {
      unplaced.push(about);
      continue;
    }
    const kind = about.type === "x-risu-asset" ? "inline" : about.type;
    const index = assets.findIndex((a) => isObject(a) && a.type === kind && a.name === about.name);
    if (index < 0) {
      unplaced.push(about);
      continue;
    }
    const asset = assets[index] as JsonObject;
    for (const k of ["lang", "variant_of"]) if (typeof about[k] === "string") asset[k] = about[k];
    rec.add({ step: "v31-keys", kind: "mechanical", path: `/data/assets/${index}`, before: about, after: asset, specRef: "§13.3",
      message: "An asset_info item became lang and variant_of on its asset." });
  }
  if (unplaced.length) {
    keepOriginal(data, "/extensions/asset_info", unplaced);
    rec.add({ step: "v31-keys", kind: "loss", path: "/data/assets", before: unplaced, after: undefined, specRef: "§13.3",
      message: "asset_info items that name no asset of the card were dropped." });
  }
}

function convertCardBook(data: JsonObject, rec: Recorder, fromV4: boolean): void {
  const book = data.character_book;
  if (isObject(book)) data.character_book = convertBook(book, rec, "/data/character_book", fromV4);
  else if (book !== undefined) {
    keepOriginal(data, "/character_book", book);
    delete data.character_book;
    rec.add({ step: "nulls-and-types", kind: "loss", path: "/data/character_book", before: book, after: undefined, specRef: "§2.3",
      message: "character_book wasn't an object and was dropped." });
  }
}

/** v3_as_v4 (card_v4.py:278-357): a V3 card (with 3.1's keys) as Card V4, recording each change. */
export function v3AsV4(card: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "label", kind: "mechanical", path: "/spec", before: card.spec ?? null, after: "chara_card_v4", specRef: "§13.2 step 1",
    message: "The card is labelled chara_card_v4, spec_version 4.0." });
  const data = copyData(dictOf(card.data), rec);
  const extensionsMissing = ensureExtensions(data, rec);

  // 3.1's keys (card_v4.py:286-290): their nulls removed; every other key copied as it is.
  const extIn = data.extensions as JsonObject;
  const ext: JsonObject = {};
  for (const [k, v] of Object.entries(extIn)) {
    if (!STANDARD_EXT.has(k)) {
      ext[k] = v;
      continue;
    }
    const val: Json = k === "localizations" && isObject(v) ? { ...v, locales: indexedNulls(v.locales) ?? null } : v;
    if (val !== null) ext[k] = withoutNulls(val);
  }
  data.extensions = ext;

  tidy(data, rec, extensionsMissing ? ["extensions"] : []);

  // §13.3: the keys move to their fields.
  const std = Object.fromEntries(Object.entries(ext).filter(([k]) => STANDARD_EXT.has(k)));
  const home = dictOf(ext.localizations);
  delete ext.localizations;
  if (typeof home.language === "string" && home.language.trim()) data.language = home.language.trim();
  const locales: JsonObject = {};
  for (const [tag, found] of Object.entries(dictOf(home.locales))) if (isObject(found)) locales[tag] = { ...found };
  for (const key of V4_STANDARD) {
    if (ext[key] !== undefined && ext[key] !== null) data[key] = ext[key]!;
    delete ext[key];
  }
  if (Object.keys(std).length) {
    rec.add({ step: "v31-keys", kind: "mechanical", path: "/data/extensions", before: std, after: undefined, specRef: "§13.3",
      message: `Version 3.1's keys moved from extensions to their fields: ${Object.keys(std).join(", ")}.` });
  }
  if (typeof data.talkativeness === "string") {
    const n = parseNumber(data.talkativeness);
    if (n === undefined) {
      keepOriginal(data, "/extensions/talkativeness", data.talkativeness);
      rec.add({ step: "v31-keys", kind: "loss", path: "/data/talkativeness", before: data.talkativeness, after: undefined,
        specRef: "§13.3", message: `talkativeness ${JSON.stringify(data.talkativeness)} isn't a number and was dropped.` });
      delete data.talkativeness;
    } else data.talkativeness = n;
  }

  // The older forms 3.1 keeps beside its keys (§13.3): read once; the tags stay tags.
  const tags = data.tags as string[];
  if (tags.some((t) => t.trim().toLowerCase() === "nsfw")) {
    const before = data.rating;
    data.rating = "adult";
    if (before !== "adult") {
      rec.add({ step: "tags-rating", kind: "judgement", path: "/data/rating", before, after: "adult", specRef: "§13.3",
        message: "The nsfw tag was read as rating: adult. The tag stays a tag.",
        alternatives: [{ label: before === undefined ? "Leave the rating unset" : `Keep the rating ${JSON.stringify(before)}`,
          apply: [setOrRemove("/data/rating", before)] }] });
    }
  }
  const povBefore = data.user_pov;
  const pov = readPov(tags, povBefore);
  if (pov !== undefined) {
    data.user_pov = pov;
    if (!deepEqual(pov, povBefore)) {
      rec.add({ step: "tags-pov", kind: "judgement", path: "/data/user_pov", before: povBefore, after: pov, specRef: "§13.3",
        message: "The point-of-view tags were read into user_pov.genders. The tags stay tags.",
        alternatives: [{ label: povBefore === undefined ? "Leave user_pov unset" : "Keep user_pov as the card had it",
          apply: [setOrRemove("/data/user_pov", povBefore)] }] });
    }
  }

  liftNotes(data, locales, rec);
  if (Object.keys(locales).length) data.localizations = locales;

  const info = ext.asset_info;
  delete ext.asset_info;
  placeAssetInfo(data, info, rec);
  convertCardBook(data, rec, false);

  // §13.2 step 7, in the card's texts and its locales' (card_v4.py:348-356).
  const holders: [string, JsonObject][] = [["/data", data]];
  for (const [tag, loc] of Object.entries(locales)) if (isObject(loc)) holders.push([pointer("data", "localizations", tag), loc]);
  for (const [at, holder] of holders) {
    const rewrite = (key: string, before: Json, after: Json) => {
      if (deepEqual(before, after)) return;
      rec.add({ step: "placeholders", kind: "mechanical", path: `${at}/${key}`, before, after, specRef: "§13.2 step 7",
        message: "<BOT>, <CHAR> and <USER> became {{char}} and {{user}}." });
    };
    for (const key of MACRO_TEXTS) {
      const v = holder[key];
      if (typeof v === "string") {
        holder[key] = macros(v);
        rewrite(key, v, holder[key]!);
      }
    }
    for (const key of INDEXED_LISTS) {
      const v = holder[key];
      if (Array.isArray(v)) {
        holder[key] = v.map((x) => (typeof x === "string" ? macros(x) : x));
        rewrite(key, v, holder[key]!);
      }
    }
    const dp = holder.depth_prompt;
    if (isObject(dp) && typeof dp.prompt === "string") {
      holder.depth_prompt = { ...dp, prompt: macros(dp.prompt) };
      rewrite("depth_prompt", dp, holder.depth_prompt);
    }
  }
  return { spec: "chara_card_v4", spec_version: "4.0", data };
}

/** A V4 card as a V4 reader takes it (§2.3, §3.2, CHANGES_V4 §14 "To read"). extensions is not touched. */
export function readV4(card: JsonObject, version: [number, number] | null, rec: Recorder): JsonObject {
  const data = copyData(dictOf(card.data), rec);
  if (data.localizations !== undefined) data.localizations = indexedNulls(data.localizations)!;
  const extensionsMissing = ensureExtensions(data, rec);
  tidy(data, rec, extensionsMissing ? ["extensions"] : []);
  if ("creator_notes_multilingual" in data) {
    rec.add({ step: "removed-forms", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§3.4",
      message: "The V4 card carried creator_notes_multilingual, a form V4 removed; it was converted as a V3 card's would be." });
    const locales = isObject(data.localizations) ? data.localizations : {};
    liftNotes(data, locales, rec);
    if (Object.keys(locales).length) data.localizations = locales;
  }
  placeAssetInfo(data, undefined, rec);
  convertCardBook(data, rec, true);
  if (version && (version[0] > 4 || version[1] > 0)) {
    rec.add({ step: "version", kind: "info", path: "/spec_version", before: card.spec_version ?? null, after: "4.0", specRef: "§3.2",
      message: `The card was made for V${version.join(".")}; this editor knows 4.0. What it doesn't know is kept as it is.` });
  }
  return { spec: "chara_card_v4", spec_version: "4.0", data };
}
```

- [ ] **Step 5: Implement `lift/lift.ts`**

```ts
import { clone, dictOf, type JsonObject } from "../json.ts";
import type { SourceForm, UpgradeReport } from "../model.ts";
import { Recorder } from "../recorder.ts";
import { detect } from "../detect.ts";
import { convertBook } from "./book.ts";
import { readV4, v1AsV3, v3AsV4 } from "./card.ts";

export interface LiftOptions {
  /** Apply the Appendix F readings (SillyTavern and RisuAI settings) as judgements. Default true. */
  appendixF?: boolean;
}

export interface LiftResult {
  kind: "card" | "lorebook";
  doc: JsonObject;
  report: UpgradeReport;
}

function liftLorebook(src: JsonObject, form: SourceForm, rec: Recorder): JsonObject {
  const book = form === "lorebook-v2" ? clone(src) : clone(dictOf(src.data));
  if (form !== "lorebook-v4") {
    rec.add({ step: "label", kind: "mechanical", path: "/spec", before: src.spec ?? null, after: "lorebook_v4", specRef: "§8, §13.4",
      message: "The lorebook is labelled lorebook_v4, spec_version 4.0." });
  }
  return { spec: "lorebook_v4", spec_version: "4.0", data: convertBook(book, rec, "/data", form === "lorebook-v4") };
}

/** Any card or lorebook JSON as a V4 document, with the changes that made it. */
export function liftJson(json: unknown, _options: LiftOptions = {}): LiftResult {
  const detected = detect(json);
  const src = json as JsonObject;
  const rec = new Recorder();
  let doc: JsonObject;
  if (detected.kind === "lorebook") doc = liftLorebook(src, detected.form, rec);
  else if (detected.form === "v4") doc = readV4(src, detected.specVersion, rec);
  else {
    if (detected.form === "v2") {
      rec.add({ step: "v2-to-v3", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "App. D",
        message: "A V2 card: read as V3 (group_only_greetings and use_regex get their defaults)." });
    }
    doc = v3AsV4(detected.form === "v1" ? v1AsV3(src, rec) : src, rec);
  }
  return { kind: detected.kind, doc, report: { form: detected.form, specVersion: detected.specVersion, changes: rec.changes } };
}
```

(`_options` is used from Task 8 on, which renames it to `options`.)

- [ ] **Step 6: Export, test, commit**

Add to `index.ts`:
```ts
export { liftJson, type LiftOptions, type LiftResult } from "./lift/lift.ts";
export { readPov, povTags, liftedNotes } from "./lift/pov.ts";
```

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Port V3-to-V4 card conversion, V1/V2 lift and V4 reading"
```

---

### Task 7: Golden fixtures from the Python converter

**Goal:** A corpus of V2/V3 cards, a generator that runs chatbot's `card_v4.py` over it (changing nothing in chatbot), and a Vitest suite asserting that the TS lift matches Python exactly with Appendix F off.

**Files:**
- Create: `fixtures/golden/inputs/*.json` (18 files, below), `fixtures/golden/fingerprint-texts.json`
- Create: `tools/golden/gen_golden.py`
- Create (generated, committed): `fixtures/golden/expected/*.v4.json`, `fixtures/golden/expected/*.v31.json`, `fixtures/golden/expected/fingerprints.json`, `fixtures/golden/MANIFEST.json`
- Create: `fixtures/golden/DIFFERENCES.md`
- Test: `packages/core/test/golden.test.ts`

**Acceptance Criteria:**
- [ ] `pnpm golden` writes one `.v4.json` and one `.v31.json` per input, plus `fingerprints.json` and `MANIFEST.json` (with the chatbot commit and whether `companion/card_v4.py` had local changes)
- [ ] Running `pnpm golden` twice produces no diff (no timestamps; sorted keys)
- [ ] `golden.test.ts` passes for all 18 inputs and every fingerprint text
- [ ] The generator runs with `python3 -I` and imports only from the chatbot path given

**Verify:** `pnpm golden && git diff --exit-code fixtures/golden/expected && pnpm vitest run packages/core/test/golden.test.ts` → no diff, all pass

**Steps:**

- [ ] **Step 1: Create the corpus**

Each input is one card. Together they cover every row of CHANGES_V4 §11 and every lift step in §13. Create each file with exactly this content:

`fixtures/golden/inputs/v2-card.json`:
```json
{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"Two","description":"An old card","first_mes":"Hello <USER>","character_book":{"entries":[{"keys":["x"],"content":"lore","position":"after_char","enabled":true,"insertion_order":10,"extensions":{}}]},"extensions":{"talkativeness":"0.5","depth_prompt":{"prompt":"","depth":4}}}}
```

`fixtures/golden/inputs/v2-labelled-31.json`:
```json
{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"Relabelled","tags":["nsfw"],"extensions":{"rating":"mature","narration":{"person":"third"}}}}
```

`fixtures/golden/inputs/v3-assets.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.1","data":{"name":"Assets","assets":[{"type":"x-risu-asset","uri":"embeded://assets/other/images/smile.png","name":"smile","ext":"png"},{"type":"icon","uri":"ccdefault:","name":"main","ext":"png"}],"extensions":{"asset_info":[{"type":"x-risu-asset","name":"smile","lang":"fr","variant_of":"grin"},{"type":"emotion","name":"nope","lang":"de"}]}}}
```

`fixtures/golden/inputs/v3-book-fields.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Book","character_book":{"name":null,"description":"Book","scan_depth":null,"token_budget":500,"recursive_scanning":false,"extensions":null,"entries":[{"keys":["a"],"content":"a","enabled":null,"insertion_order":"3","priority":null}]}}}
```

`fixtures/golden/inputs/v3-lorebook-decorators.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Deco","character_book":{"entries":[{"keys":[],"content":"@@depth 2\n\n@@role system\nText\n@@scan_depth 3"},{"keys":[],"content":"@@depth 2\n@@end\nhi"},{"keys":[],"content":"@@end\n@@depth 2\nhi"},{"keys":[],"content":"@@priority 5\n@@priority 9\nx"},{"keys":[],"content":"@@priority 2.5\nx"},{"keys":[],"content":"@@priority high\nx"},{"keys":[],"content":"\n\n@@activate\n@@@dont_activate\n  \nbody  "},{"keys":[],"content":"@@depth 1   \r\nbody"},{"keys":[],"content":"@@depth 3"}]}}}
```

`fixtures/golden/inputs/v3-lorebook-ids.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Ids","character_book":{"entries":[{"keys":["a"],"content":"A","comment":"The Keep"},{"id":"the-keep","keys":["b"],"content":"B"},{"id":7,"keys":[],"content":"C"},{"id":7,"keys":[],"content":"D","name":"Dup"},{"keys":[],"content":"E"},"not an entry",{"id":true,"keys":[],"content":"F","comment":""}]}}}
```

`fixtures/golden/inputs/v3-lorebook-locales.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.1","data":{"name":"EntryLoc","character_book":{"entries":[{"keys":["tower"],"content":"<BOT> sees a tower","extensions":{"localizations":{"fr":{"content":"@@depth 1\n\n<BOT> voit une tour","secondary_keys":["tour"],"keys":["clé"]},"de":"bad"},"other":null}}]}}}
```

`fixtures/golden/inputs/v3-lorebook-position.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Pos","character_book":{"entries":[{"keys":[],"content":"a","position":"before_char"},{"keys":[],"content":"@@position after_desc\nb","position":"before_char"},{"keys":[],"content":"c","position":"after_char"},{"keys":[],"content":"d","position":1},{"keys":[],"content":"e","position":""}]}}}
```

`fixtures/golden/inputs/v3-lorebook-secondary.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Second","character_book":{"entries":[{"keys":["k"],"content":"x","secondary_keys":["tower, old","back\\slash"],"selective":true},{"keys":["k"],"content":"y","secondary_keys":"a, b","selective":true},{"keys":["k"],"content":"z","secondary_keys":["q"],"selective":false},{"keys":["/k/"],"content":"r","secondary_keys":["q"],"selective":true,"use_regex":true},{"keys":["k"],"content":"@@additional_keys z\nbody","secondary_keys":["first"],"selective":true},{"keys":["k"],"content":"e","secondary_keys":[],"selective":true}]}}}
```

`fixtures/golden/inputs/v3-minimal.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Minimal"}}
```

`fixtures/golden/inputs/v3-notes-multilingual.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Notes","creator_notes":"Hallo (alt)","creator_notes_multilingual":{"en":"Hi","de":"Hallo","bad tag!":"x","fr":""},"extensions":{"localizations":{"language":"de-AT"}}}}
```

`fixtures/golden/inputs/v3-notes-with-locales.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Notes2","creator_notes_multilingual":{"en":"Hi"},"extensions":{"localizations":{"locales":{"es":{"name":"Hola"}}}}}}
```

`fixtures/golden/inputs/v3-nulls-and-types.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":null,"description":5,"tags":["a",null,3],"alternate_greetings":["one",null,"three"],"group_only_greetings":null,"creator_notes":null,"system_prompt":"","unknown_field":null,"extensions":{"myapp":{"x":null},"depth_prompt":null}}}
```

`fixtures/golden/inputs/v3-placeholders.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"P","description":"<BOT> and <Char> meet <USER> by the <door>","personality":"<bot>","first_mes":"<user>!","mes_example":"<START>\n{{char}}: hi","alternate_greetings":["<CHAR> waves",null],"creator_notes":"<BOT> unchanged in notes","appearance":"<char> is tall","extensions":{"depth_prompt":{"prompt":"<BOT> depth","depth":2}}}}
```

`fixtures/golden/inputs/v3-tags-no-key.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Anyone","tags":["Any POV"]}}
```

`fixtures/golden/inputs/v3-tags.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.1","data":{"name":"Tags","tags":["NSFW","Female POV","male pov","fantasy"],"extensions":{"user_pov":{"genders":["nonbinary"],"role":"traveller"},"rating":"general"}}}
```

`fixtures/golden/inputs/v3-talkativeness-bad.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"Quiet","extensions":{"talkativeness":"lots"}}}
```

`fixtures/golden/inputs/v31-keys.json`:
```json
{"spec":"chara_card_v3","spec_version":"3.1","data":{"name":"Locale","description":"<BOT> waves","tags":["female pov"],"alternate_greetings":["Hi","Hello"],"assets":[{"type":"icon","uri":"ccdefault:","name":"main","ext":"png"}],"extensions":{"localizations":{"language":"en-GB","locales":{"fr":{"description":"<BOT> salue","alternate_greetings":[null,"Salut"],"meta":{"origin":"author","base_hashes":{"alternate_greetings":[null,"0123456789abcdef"]}}}}},"narration":{"person":"second","tense":"present"},"user_pov":{"genders":["female"]},"depth_prompt":{"prompt":"Stay <char>.","depth":4},"rating":"mature","license":{"id":"CC-BY-4.0"},"talkativeness":"0.7","asset_info":[{"type":"icon","name":"main","lang":"en"}],"myapp":{"keep":true}}}}
```


`fixtures/golden/fingerprint-texts.json`:
```json
["", "x", "Café \t\r\nline2  ", "a\rb", "trailing tab\t\nnext", "émoji 🙂", "  leading kept\n"]
```

- [ ] **Step 2: Write the generator**

`tools/golden/gen_golden.py`:
```python
#!/usr/bin/env python3
"""Golden outputs for the TS converter, from chatbot's spec-only converter (companion/card_v4.py).

Run with: python3 -I tools/golden/gen_golden.py --chatbot ../chatbot
Nothing in the chatbot checkout is written. Output is stable: sorted keys, no timestamps."""
import argparse
import json
import pathlib
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve()
DEFAULT_FIXTURES = HERE.parents[2] / "fixtures" / "golden"


def dump(value) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True) + "\n"


def git(chatbot: pathlib.Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(chatbot), *args], capture_output=True, text=True, check=True).stdout.strip()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chatbot", required=True, help="path to a chatbot checkout")
    parser.add_argument("--fixtures", default=str(DEFAULT_FIXTURES))
    args = parser.parse_args()
    chatbot = pathlib.Path(args.chatbot).resolve()
    if not (chatbot / "companion" / "card_v4.py").is_file():
        print(f"no companion/card_v4.py under {chatbot}", file=sys.stderr)
        return 1
    sys.path.insert(0, str(chatbot))
    from companion.card_v4 import fingerprint, v3_as_v4, v4_as_v3  # noqa: E402

    root = pathlib.Path(args.fixtures)
    out = root / "expected"
    out.mkdir(exist_ok=True)
    inputs = sorted((root / "inputs").glob("*.json"))
    for path in inputs:
        card = json.loads(path.read_text(encoding="utf-8"))
        v4 = v3_as_v4(card)
        (out / f"{path.stem}.v4.json").write_text(dump(v4), encoding="utf-8")
        (out / f"{path.stem}.v31.json").write_text(dump(v4_as_v3(v4)), encoding="utf-8")
    texts = json.loads((root / "fingerprint-texts.json").read_text(encoding="utf-8"))
    (out / "fingerprints.json").write_text(dump([[t, fingerprint(t)] for t in texts]), encoding="utf-8")
    manifest = {
        "chatbot_commit": git(chatbot, "rev-parse", "--short", "HEAD"),
        "card_v4_locally_changed": bool(git(chatbot, "status", "--porcelain", "--", "companion/card_v4.py")),
        "inputs": [p.name for p in inputs],
    }
    (root / "MANIFEST.json").write_text(dump(manifest), encoding="utf-8")
    print(f"{len(inputs)} cards, {len(texts)} fingerprints -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

- [ ] **Step 3: Generate and inspect**

Run: `pnpm golden && pnpm golden && git status --short fixtures/golden`
Expected: `18 cards, 7 fingerprints -> …`. After the second run, `git status` shows the new files only (no modification between the runs). Open `expected/v3-lorebook-ids.v4.json` and check the ids are `the-keep-2`, `the-keep`, `7`, `dup`, `entry-5`, `entry-6`.

- [ ] **Step 4: Write `DIFFERENCES.md`**

`fixtures/golden/DIFFERENCES.md`:
```markdown
# Intentional differences between the TS converter and card_v4.py

The golden test compares the TS lift (with `appendixF: false`) to `v3_as_v4` after removing `ccedit` from every
`extensions` object. These are the only differences it allows:

1. **`extensions.ccedit`.** The TS converter keeps what it drops under `extensions.ccedit.original` of the object it
   came from (spec: "Nothing lost silently"). Python drops those values.
2. **Appendix F.** Python implements §13 only. The TS Appendix F steps are off in this suite and covered by their own
   unit tests.

Known edge cases, outside the corpus, where the two can't agree because of JSON number parsing: an entry `id`
written `5.0` is a float in Python (so not kept as an id) but the integer 5 in JavaScript (kept).
```

- [ ] **Step 5: Write the parity test**

`packages/core/test/golden.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/lift/lift.ts";
import { fingerprint } from "../src/text.ts";
import { withoutOwn } from "./entry.test.ts";

const root = new URL("../../../fixtures/golden/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const inputs = readdirSync(new URL("inputs/", root)).filter((f) => f.endsWith(".json")).sort();

describe("golden: TS lift equals card_v4.py v3_as_v4", () => {
  test("corpus is complete", () => expect(inputs).toHaveLength(18));
  for (const file of inputs) {
    test(file, () => {
      const { doc } = liftJson(read(`inputs/${file}`), { appendixF: false });
      expect(withoutOwn(doc)).toEqual(read(`expected/${file.replace(/\.json$/, ".v4.json")}`));
    });
  }
});

test("golden: fingerprints", () => {
  for (const [text, fp] of read("expected/fingerprints.json") as [string, string][]) expect(fingerprint(text)).toBe(fp);
});
```

- [ ] **Step 6: Run and fix until green**

Run: `pnpm vitest run packages/core/test/golden.test.ts`
Expected: PASS for all 18 inputs. If an input fails, the TS port differs from card_v4.py. Compare the failing function line by line with its Python original (cited in each function's doc comment) and fix the TS side. Never edit an expected file by hand.

- [ ] **Step 7: Commit**

```bash
git add fixtures/golden tools/golden packages/core/test/golden.test.ts
git commit -m "Add golden fixtures generated from chatbot's card_v4.py and a parity test"
```

---

### Task 8: Appendix F.1 — SillyTavern entry settings

**Goal:** When `appendixF` is on (the default), read SillyTavern's own entry settings (`extensions.selectiveLogic`, `extensions.position`/`depth`/`role`, a non-standard `position` field, and the settings table of F.1) into decorators. Each changed entry gets one judgement whose `alternatives[0]` restores the plain §13 result.

**Files:**
- Create: `packages/core/src/lift/appendix-f-entries.ts`
- Create: `packages/core/test/helpers/judgements.ts`
- Modify: `packages/core/src/lift/lift.ts` (call the step; rename `_options` to `options`)
- Test: `packages/core/test/appendix-f-entries.test.ts`

**Acceptance Criteria:**
- [ ] `selectiveLogic` 1, 2 and 3 replace §13's `@@additional_keys` line with `@@exclude_keys_all`, `@@exclude_keys`, or one `@@additional_keys` line per key. For 1 and 2, a locale's `additional_keys` move to the entry's `extensions.ccedit.original`
- [ ] `extensions.position` 0, 1 and 4 give `@@position before_char`, `@@position after_char`, or `@@depth N` + `@@role R` (depth defaults to 4, role to system), and replace any `@@position` line §13 added from the field. 2, 3, 5, 6 and 7 remove §13's line and say there is no V4 equivalent
- [ ] Without `extensions.position`, a `position` field that isn't `before_char`/`after_char` (a number, numeric string, `""` or other text) gives `@@position after_char`
- [ ] `useProbability`+`probability` < 100, `exclude_recursion`, `prevent_recursion`, `match_whole_words` true/false and `delay` > 0 add their decorators, never duplicating one the entry already has
- [ ] An entry whose author wrote a placement decorator (`@@position`, `@@depth`, `@@reverse_depth`, `@@instruct_depth`, `@@reverse_instruct_depth`) gets no placement from SillyTavern's settings
- [ ] Applying every judgement's `alternatives[0]` gives exactly the `appendixF: false` document
- [ ] No two judgements in a report patch the same path or nested paths (`expectDisjointJudgements`)

**Verify:** `pnpm vitest run packages/core/test/appendix-f-entries.test.ts packages/core/test/golden.test.ts` → all pass (golden still green, since it runs with `appendixF: false`)

**Steps:**

- [ ] **Step 1: Shared test helper**

`packages/core/test/helpers/judgements.ts`:
```ts
import { expect } from "vitest";
import { applyPatch } from "../../src/patch.ts";
import type { JsonObject } from "../../src/json.ts";
import type { UpgradeReport } from "../../src/model.ts";

/** No judgement patches a path equal to, or inside, a path another judgement patches. */
export function expectDisjointJudgements(report: UpgradeReport): void {
  const owned: [string, string][] = [];
  for (const c of report.changes.filter((c) => c.kind === "judgement")) {
    for (const op of c.alternatives?.[0]?.apply ?? []) owned.push([c.id, op.path]);
  }
  for (const [id, path] of owned) {
    for (const [other, p] of owned) {
      if (id === other) continue;
      expect(path === p || path.startsWith(`${p}/`) || p.startsWith(`${path}/`), `${id} and ${other} overlap at ${path}`).toBe(false);
    }
  }
}

/** The document with every judgement rejected. */
export function rejectAll(doc: JsonObject, report: UpgradeReport): JsonObject {
  return report.changes
    .filter((c) => c.kind === "judgement")
    .reduce((d, c) => applyPatch(d, c.alternatives![0]!.apply), doc);
}
```

- [ ] **Step 2: Write the failing tests**

`packages/core/test/appendix-f-entries.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import type { JsonObject } from "../src/json.ts";
import { expectDisjointJudgements, rejectAll } from "./helpers/judgements.ts";

const card = (...entries: JsonObject[]) => ({
  spec: "chara_card_v2", spec_version: "2.0",
  data: { name: "ST", character_book: { entries: entries.map((e) => ({ keys: ["x"], ...e })) } },
});
const contents = (doc: JsonObject) =>
  (((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[]).map((e) => e.content);

describe("selectiveLogic", () => {
  test.each([
    [0, "@@additional_keys a,b\n\nlore"],
    [1, "@@exclude_keys_all a,b\n\nlore"],
    [2, "@@exclude_keys a,b\n\nlore"],
    [3, "@@additional_keys a\n@@additional_keys b\n\nlore"],
  ])("logic %i", (logic, expected) => {
    const input = card({ content: "lore", secondary_keys: ["a", "b"], selective: true, extensions: { selectiveLogic: logic } });
    const { doc } = liftJson(input);
    expect(contents(doc)).toEqual([expected]);
  });
  test("logic 1 moves a locale's second keys out", () => {
    const input = card({
      content: "lore", secondary_keys: ["a"], selective: true,
      extensions: { selectiveLogic: 1, localizations: { fr: { secondary_keys: ["fa"], content: "fr lore" } } },
    });
    const entry = ((liftJson(input).doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[];
    expect(entry[0]!.localizations).toEqual({ fr: { content: "fr lore" } });
    expect(((entry[0]!.extensions as JsonObject).ccedit as JsonObject).original).toEqual({
      "/extensions/localizations/fr/secondary_keys": ["fa"],
    });
  });
});

describe("placement", () => {
  test("extensions.position 4 wins over the field", () => {
    const { doc } = liftJson(card({ content: "lore", position: "before_char", extensions: { position: 4, depth: 2, role: 1 } }));
    expect(contents(doc)).toEqual(["@@depth 2\n@@role user\n\nlore"]);
  });
  test("extensions.position 0 and defaults for 4", () => {
    const { doc } = liftJson(card({ content: "a", extensions: { position: 0 } }, { content: "b", extensions: { position: 4 } }));
    expect(contents(doc)).toEqual(["@@position before_char\n\na", "@@depth 4\n@@role system\n\nb"]);
  });
  test("no equivalent removes the field's line", () => {
    const { doc, report } = liftJson(card({ content: "a", position: "after_char", extensions: { position: 2 } }));
    expect(contents(doc)).toEqual(["a"]);
    expect(report.changes.find((c) => c.step === "appendix-f.sillytavern-entry")!.message).toMatch(/no V4 equivalent/);
  });
  test("a non-standard field reads as after_char", () => {
    const { doc } = liftJson(card({ content: "a", position: 1 }, { content: "b", position: "" }));
    expect(contents(doc)).toEqual(["@@position after_char\n\na", "@@position after_char\n\nb"]);
  });
  test("the author's own placement wins", () => {
    const { doc } = liftJson(card({ content: "@@depth 1\na", extensions: { position: 0 } }));
    expect(contents(doc)).toEqual(["@@depth 1\n\na"]);
  });
});

test("other settings", () => {
  const { doc } = liftJson(card({
    content: "lore",
    extensions: { useProbability: true, probability: 40, exclude_recursion: true, prevent_recursion: true, match_whole_words: false, delay: 3 },
  }));
  expect(contents(doc)).toEqual(["@@probability 40\n@@no_recursive_search\n@@unrecursive\n@@match_partial_word\n@@activate_only_after 3\n\nlore"]);
});

test("rejecting every judgement gives the §13 result; judgements are disjoint", () => {
  const input = card(
    { content: "lore", secondary_keys: ["a", "b"], selective: true, extensions: { selectiveLogic: 2, delay: 2 } },
    { content: "x", position: 3, extensions: { selectiveLogic: 1 } },
    { content: "y", extensions: { position: 4, role: 2, localizations: { fr: { secondary_keys: ["q"] } } }, secondary_keys: ["s"], selective: true },
  );
  const on = liftJson(input);
  const off = liftJson(input, { appendixF: false });
  expectDisjointJudgements(on.report);
  expect(rejectAll(on.doc, on.report)).toEqual(off.doc);
});
```

- [ ] **Step 3: Run to verify failure**

Run: `pnpm vitest run packages/core/test/appendix-f-entries.test.ts`
Expected: FAIL (the step doesn't exist yet, so the contents are the plain §13 ones)

- [ ] **Step 4: Implement `lift/appendix-f-entries.ts`**

```ts
import { clone, dictOf, isObject, type Json, type JsonObject } from "../json.ts";
import { setOrRemove } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { decoratorName, escapeItem, gatherV3, joinContent, joinList, splitV4 } from "../decorators.ts";
import { readSecondary } from "./entry.ts";

const PLACEMENT = new Set(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth"]);
const ROLES = ["system", "user", "assistant"];

/** A whole number from a number or a numeric string (SillyTavern writes both). */
export function wholeNumber(v: Json | undefined): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "string" && /^\s*-?\d+\s*$/.test(v)) return Number(v);
  return undefined;
}

/** Appendix F.1: SillyTavern's own settings of each entry, as decorators. `rows` are the source entries (objects
 * only, in the order convertBook kept them); `entries` the converted ones, changed in place. */
export function applySillyTavernEntries(rows: readonly JsonObject[], entries: JsonObject[], entriesPath: string, rec: Recorder): void {
  rows.forEach((raw, i) => {
    const entry = entries[i];
    if (!entry || typeof entry.content !== "string") return;
    const path = `${entriesPath}/${i}`;
    const ext = dictOf(raw.extensions);
    const plain = entry.content;
    const before = { content: plain, localizations: entry.localizations, extensions: clone(entry.extensions) };
    const { run, body } = splitV4(plain);
    const next = [...run];
    const notes: string[] = [];
    const has = (name: string) => next.some((l) => decoratorName(l) === name);
    const authorRun = gatherV3(typeof raw.content === "string" ? raw.content : "").run;
    const authorPlaces = authorRun.some((l) => PLACEMENT.has(decoratorName(l) ?? ""));

    // Second keys by selectiveLogic.
    const secondary = readSecondary(raw.secondary_keys);
    const logic = wholeNumber(ext.selectiveLogic);
    if (raw.selective === true && raw.use_regex !== true && secondary.length && (logic === 1 || logic === 2 || logic === 3)) {
      const at = next.indexOf(`@@additional_keys ${joinList(secondary)}`);
      if (at >= 0) {
        const lines =
          logic === 1 ? [`@@exclude_keys_all ${joinList(secondary)}`]
          : logic === 2 ? [`@@exclude_keys ${joinList(secondary)}`]
          : secondary.map((k) => `@@additional_keys ${escapeItem(k)}`);
        next.splice(at, 1, ...lines);
        notes.push(`selectiveLogic ${logic} became ${lines.length > 1 ? "one @@additional_keys line per key" : lines[0]!.split(" ")[0]}`);
        if ((logic === 1 || logic === 2) && isObject(entry.localizations)) {
          const locales: JsonObject = {};
          for (const [tag, loc] of Object.entries(entry.localizations)) {
            if (isObject(loc) && "additional_keys" in loc) {
              const { additional_keys: keys, ...rest } = loc;
              keepOriginal(entry, `/extensions/localizations/${tag}/secondary_keys`, keys!);
              locales[tag] = rest;
            } else locales[tag] = loc;
          }
          entry.localizations = locales;
          notes.push("its translations' second keys have no V4 place for this logic and were kept aside");
        }
      }
    }

    // Placement.
    const fieldLine = raw.position === "before_char" || raw.position === "after_char" ? `@@position ${raw.position}` : undefined;
    const dropFieldLine = () => {
      const at = fieldLine && !authorPlaces ? next.indexOf(fieldLine) : -1;
      if (at >= 0) next.splice(at, 1);
    };
    const stPosition = wholeNumber(ext.position);
    if (!authorPlaces && stPosition !== undefined) {
      dropFieldLine();
      if (stPosition === 0 || stPosition === 1) {
        next.push(`@@position ${stPosition === 0 ? "before_char" : "after_char"}`);
        notes.push(`extensions.position ${stPosition} became @@position ${stPosition === 0 ? "before_char" : "after_char"}`);
      } else if (stPosition === 4) {
        const depth = wholeNumber(ext.depth) ?? 4;
        const role = ROLES[wholeNumber(ext.role) ?? 0] ?? "system";
        next.push(`@@depth ${depth}`, `@@role ${role}`);
        notes.push(`extensions.position 4 became @@depth ${depth} and @@role ${role}`);
      } else {
        notes.push(`extensions.position ${stPosition} has no V4 equivalent; the entry goes where the application places lorebook text by default`);
      }
    } else if (!authorPlaces && stPosition === undefined && raw.position !== undefined && raw.position !== null && fieldLine === undefined && !has("position")) {
      next.push("@@position after_char");
      notes.push(`position ${JSON.stringify(raw.position)} is read as SillyTavern reads it: after the character's definitions`);
    }

    // Other settings (F.1 table).
    const add = (name: string, line: string, note: string) => {
      if (!has(name)) {
        next.push(line);
        notes.push(note);
      }
    };
    const probability = wholeNumber(ext.probability);
    if (ext.useProbability === true && probability !== undefined && probability < 100) {
      add("probability", `@@probability ${Math.max(0, probability)}`, `useProbability became @@probability ${Math.max(0, probability)}`);
    }
    if (ext.exclude_recursion === true) add("no_recursive_search", "@@no_recursive_search", "exclude_recursion became @@no_recursive_search");
    if (ext.prevent_recursion === true && !has("recursive")) add("unrecursive", "@@unrecursive", "prevent_recursion became @@unrecursive");
    if ((ext.match_whole_words === true || ext.match_whole_words === false) && !has("match_full_word") && !has("match_partial_word")) {
      const name = ext.match_whole_words ? "match_full_word" : "match_partial_word";
      add(name, `@@${name}`, `match_whole_words ${String(ext.match_whole_words)} became @@${name}`);
    }
    const delay = wholeNumber(ext.delay);
    if (delay !== undefined && delay > 0) add("activate_only_after", `@@activate_only_after ${delay}`, `delay became @@activate_only_after ${delay}`);

    if (!notes.length) return;
    entry.content = joinContent(next, body);
    rec.add({
      step: "appendix-f.sillytavern-entry", kind: "judgement", path, before: plain, after: entry.content, specRef: "App. F.1",
      message: `SillyTavern's settings of this entry were read: ${notes.join("; ")}.`,
      alternatives: [{
        label: "Use the plain V4 conversion (§13.4)",
        apply: [
          { op: "add", path: `${path}/content`, value: before.content },
          setOrRemove(`${path}/localizations`, before.localizations),
          setOrRemove(`${path}/extensions`, before.extensions),
        ],
      }],
    });
  });
}
```

- [ ] **Step 5: Call it from `liftJson`**

In `packages/core/src/lift/lift.ts`, rename `_options` to `options` and add, before the `return`:
```ts
  if (options.appendixF !== false && detected.form !== "v4" && detected.form !== "lorebook-v4") {
    const sourceBook = detected.kind === "lorebook"
      ? (detected.form === "lorebook-v2" ? src : dictOf(src.data))
      : dictOf(dictOf(src.data).character_book);
    const rows = listed(sourceBook.entries).filter(isObject);
    const book = detected.kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    if (Array.isArray(book.entries)) {
      applySillyTavernEntries(rows, book.entries as JsonObject[], detected.kind === "lorebook" ? "/data/entries" : "/data/character_book/entries", rec);
    }
  }
```
with these imports added:
```ts
import { isObject, listed } from "../json.ts";
import { applySillyTavernEntries } from "./appendix-f-entries.ts";
```

For a V1 card, `dictOf(src.data)` is empty, which is right: V1 has no lorebook.

- [ ] **Step 6: Test and commit**

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS (golden included)

```bash
git add packages/core
git commit -m "Read SillyTavern entry settings (Appendix F.1) as reviewable judgements"
```

---

### Task 9: Appendix F.2/F.3 — RisuAI licence and variables, text-replacement scripts

**Goal:** When `appendixF` is on, read RisuAI's `extensions.risuai.license` into `license` (judgement) and `defaultVariables` into `variables` (mechanical), and convert SillyTavern `regex_scripts` and RisuAI `customScripts` into V4 `scripts` by F.3 (one judgement per card). Scripts that can't be converted stay in their application's list.

**Files:**
- Create: `packages/core/src/lift/appendix-f-card.ts`
- Modify: `packages/core/src/lift/lift.ts`
- Test: `packages/core/test/appendix-f-card.test.ts`

**Acceptance Criteria:**
- [ ] `CC BY 4.0`, `CC BY-NC 4.0`, `CC BY-SA 4.0`, `CC BY-NC-SA 4.0`, `CC BY-ND 4.0` and `CC BY-NC-ND 4.0` give `{ id: "CC-BY…-4.0" }`, and `private` gives `CC-BY-NC-ND-4.0`. Nothing happens on a card that already has `license`, or when the value is empty. Any other value is an info change
- [ ] `defaultVariables` lines `name=value` give `variables`: the value is the text up to the next `=`, empty names or values are skipped, and the first line for a name wins. A card that already has `variables` is left alone
- [ ] SillyTavern scripts convert by the F.3 table and rules: bare patterns are wrapped `/…/`, `{{match}}`/`$0` become `$&`, and written `$&`/`$$`/`` $` ``/`$'` get an extra `$`. `markdownOnly`+`promptOnly` gives two scripts. `runOnEdit`, `substituteRegex`, slash-command and unknown placements stay in `regex_scripts`
- [ ] RisuAI scripts convert by type, with the F.3 flag rules. `$n` becomes a line break and `{{data}}` becomes `$&` (except `edittrans`, which gets `$n` only), and a newline is added after a replacement ending in `>`. `@@emo`/`@@inject`/`@@move_top`/`@@move_bottom`/`@@repeat_back` and `disabled` scripts stay in `customScripts`
- [ ] One `appendix-f.scripts` judgement per card; rejecting it restores `scripts`, `extensions.regex_scripts` and `extensions.risuai.customScripts`
- [ ] Nothing runs on a V4 input; golden stays green

**Verify:** `pnpm vitest run packages/core/test/appendix-f-card.test.ts packages/core/test/golden.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/appendix-f-card.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { risuLicense, risuScript, stScript, parseDefaultVariables } from "../src/lift/appendix-f-card.ts";
import type { JsonObject } from "../src/json.ts";
import { expectDisjointJudgements, rejectAll } from "./helpers/judgements.ts";

test.each([
  ["CC BY 4.0", "CC-BY-4.0"], ["CC BY-NC 4.0", "CC-BY-NC-4.0"], ["CC BY-SA 4.0", "CC-BY-SA-4.0"],
  ["CC BY-NC-SA 4.0", "CC-BY-NC-SA-4.0"], ["CC BY-ND 4.0", "CC-BY-ND-4.0"], ["CC BY-NC-ND 4.0", "CC-BY-NC-ND-4.0"],
  ["private", "CC-BY-NC-ND-4.0"], ["", undefined], ["All rights reserved", null],
])("risuLicense %j", (value, id) => {
  expect(risuLicense(value)).toEqual(id === undefined ? undefined : id === null ? null : { id });
});

test("parseDefaultVariables", () => {
  expect(parseDefaultVariables("hp=10\nname=Bob=extra\n=skip\nempty=\nhp=99\r\nmood=calm")).toEqual({ hp: "10", name: "Bob", mood: "calm" });
});

describe("stScript", () => {
  test("bare pattern, replacement escapes, placement and flags", () => {
    expect(stScript({ scriptName: "Tidy", findRegex: "foo", replaceString: "<{{match}}> $0 $& $$", placement: [1, 2], promptOnly: true, disabled: true, minDepth: 1, maxDepth: null, trimStrings: ["x"] })).toEqual({
      scripts: [{ name: "Tidy", find: "/foo/", replace: "<$&> $& $$& $$$", targets: ["user_input", "ai_output"], mode: "prompt", enabled: false, min_depth: 1, trim: ["x"] }],
    });
  });
  test("both flags make two scripts; slashed pattern kept", () => {
    const out = stScript({ findRegex: "/a/gi", replaceString: "b", placement: [2], markdownOnly: true, promptOnly: true });
    expect(out).toEqual({ scripts: [
      { find: "/a/gi", replace: "b", targets: ["ai_output"], mode: "display" },
      { find: "/a/gi", replace: "b", targets: ["ai_output"], mode: "prompt" },
    ] });
  });
  test("not convertible", () => {
    expect(stScript({ findRegex: "a", placement: [3] })).toEqual({ reason: "placement 3 has no V4 target" });
    expect(stScript({ findRegex: "a", placement: [1], runOnEdit: true })).toEqual({ reason: "runOnEdit has no V4 equivalent" });
    expect(stScript({ findRegex: "a", placement: [1], substituteRegex: 1 })).toEqual({ reason: "substituteRegex has no V4 equivalent" });
    expect(stScript({ placement: [1] })).toEqual({ reason: "it has no pattern" });
  });
});

describe("risuScript", () => {
  test("types, flags and replacement rules", () => {
    expect(risuScript({ comment: "c", in: "x", out: "{{data}}$n<b>", type: "editoutput", ableFlag: true, flag: "<order 1>gi z g" })).toEqual({
      scripts: [{ name: "c", find: "/x/gi", replace: "$&\n<b>\n", targets: ["ai_output"], mode: "save" }],
    });
    expect(risuScript({ in: "x", out: "a$nb{{data}}>", type: "edittrans" })).toEqual({
      scripts: [{ find: "/x/g", replace: "a\nb{{data}}>", targets: ["translation"], mode: "display" }],
    });
    expect(risuScript({ in: "x", out: "", type: "editprocess", ableFlag: true, flag: "zz" })).toEqual({
      scripts: [{ find: "/x/u", replace: "", targets: ["user_input", "ai_output"], mode: "prompt" }],
    });
  });
  test("not convertible", () => {
    expect(risuScript({ in: "x", out: "@@emo happy", type: "editoutput" })).toEqual({ reason: "@@emo is a RisuAI command" });
    expect(risuScript({ in: "x", out: "y", type: "disabled" })).toEqual({ reason: "a disabled RisuAI script records no targets" });
  });
});

describe("in liftJson", () => {
  const input = {
    spec: "chara_card_v3", spec_version: "3.0",
    data: {
      name: "R",
      extensions: {
        risuai: { license: "CC BY 4.0", defaultVariables: "hp=10", customScripts: [{ in: "a", out: "b", type: "editinput" }, { in: "c", out: "@@inject", type: "editoutput" }] },
        regex_scripts: [{ scriptName: "s", findRegex: "x", replaceString: "y", placement: [2] }],
      },
    },
  };
  test("applied", () => {
    const { doc, report } = liftJson(input);
    const data = doc.data as JsonObject;
    expect(data.license).toEqual({ id: "CC-BY-4.0" });
    expect(data.variables).toEqual({ hp: "10" });
    expect(data.scripts).toEqual([
      { name: "s", find: "/x/", replace: "y", targets: ["ai_output"], mode: "save" },
      { find: "/a/g", replace: "b", targets: ["user_input"], mode: "save" },
    ]);
    const ext = data.extensions as JsonObject;
    expect(ext.regex_scripts).toEqual([]);
    expect((ext.risuai as JsonObject).customScripts).toEqual([{ in: "c", out: "@@inject", type: "editoutput" }]);
    expect((ext.risuai as JsonObject).license).toBe("CC BY 4.0");
    expectDisjointJudgements(report);
  });
  test("rejecting restores the §13 result, except mechanical variables", () => {
    const on = liftJson(input);
    const off = liftJson(input, { appendixF: false });
    const rejected = rejectAll(on.doc, on.report) as JsonObject;
    delete (rejected.data as JsonObject).variables;
    expect(rejected).toEqual(off.doc);
  });
  test("not on V4 cards", () => {
    const { doc } = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "V", extensions: input.data.extensions } });
    expect("license" in (doc.data as JsonObject)).toBe(false);
    expect("scripts" in (doc.data as JsonObject)).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/appendix-f-card.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement `lift/appendix-f-card.ts`**

```ts
import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
import { setOrRemove, type PatchOp } from "../patch.ts";
import type { Recorder } from "../recorder.ts";

/** F.2: RisuAI's licence names as V4 licence objects; undefined for an empty value, null for an unknown one. */
export function risuLicense(value: Json | undefined): JsonObject | null | undefined {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const v = value.trim();
  if (v.toLowerCase() === "private") return { id: "CC-BY-NC-ND-4.0" };
  if (/^CC BY(?:-NC)?(?:-SA|-ND)? 4\.0$/.test(v)) return { id: v.replace(/ /g, "-") };
  return null;
}

/** F.2: `name=value` lines; the value runs to the next `=`; empty names or values skipped; the first line wins. */
export function parseDefaultVariables(text: string): JsonObject {
  const out: JsonObject = {};
  for (const line of text.split("\n")) {
    const [name = "", value = ""] = line.replace(/\r$/, "").split("=");
    if (name === "" || value === "" || name in out) continue;
    out[name] = value;
  }
  return out;
}

type Converted = { scripts: JsonObject[] } | { reason: string };

const ST_TARGETS: Record<number, string> = { 1: "user_input", 2: "ai_output", 5: "lorebook", 6: "reasoning" };

/** F.3, SillyTavern: one regex_scripts item as V4 scripts, or why it can't be. */
export function stScript(script: Json): Converted {
  if (!isObject(script)) return { reason: "it isn't an object" };
  const findRegex = script.findRegex;
  if (typeof findRegex !== "string" || findRegex === "") return { reason: "it has no pattern" };
  if (script.runOnEdit === true) return { reason: "runOnEdit has no V4 equivalent" };
  if (script.substituteRegex !== undefined && script.substituteRegex !== null && script.substituteRegex !== false && script.substituteRegex !== 0) {
    return { reason: "substituteRegex has no V4 equivalent" };
  }
  const placement = listed(script.placement);
  if (!placement.length) return { reason: "it has no placement" };
  const targets: string[] = [];
  for (const p of placement) {
    const t = typeof p === "number" ? ST_TARGETS[p] : undefined;
    if (!t) return { reason: `placement ${JSON.stringify(p)} has no V4 target` };
    if (!targets.includes(t)) targets.push(t);
  }
  const find = /^\/[\s\S]+\/[a-z]*$/.test(findRegex) ? findRegex : `/${findRegex}/`;
  const raw = typeof script.replaceString === "string" ? script.replaceString : "";
  const replace = raw.replace(/\{\{match\}\}|\$0|\$[&$`']/gi, (m) => (m.startsWith("$") && m !== "$0" ? `$${m}` : "$&"));
  const base: JsonObject = {};
  if (typeof script.scriptName === "string") base.name = script.scriptName;
  if (typeof script.id === "string") base.id = script.id;
  Object.assign(base, { find, replace, targets });
  if (script.disabled === true) base.enabled = false;
  if (typeof script.minDepth === "number" && script.minDepth >= 0) base.min_depth = Math.trunc(script.minDepth);
  if (typeof script.maxDepth === "number" && script.maxDepth >= 0) base.max_depth = Math.trunc(script.maxDepth);
  const trim = listed(script.trimStrings).filter((t): t is string => typeof t === "string" && t !== "");
  if (trim.length) base.trim = trim;
  const modes = script.markdownOnly === true && script.promptOnly === true ? ["display", "prompt"]
    : script.markdownOnly === true ? ["display"]
    : script.promptOnly === true ? ["prompt"]
    : ["save"];
  return {
    scripts: modes.map((mode, i) => {
      const s: JsonObject = { ...base, mode };
      if (i > 0 && typeof s.id === "string") s.id = `${s.id}-${mode}`;
      return s;
    }),
  };
}

const RISU_TYPES: Record<string, { targets: string[]; mode: string }> = {
  editinput: { targets: ["user_input"], mode: "save" },
  editoutput: { targets: ["ai_output"], mode: "save" },
  editprocess: { targets: ["user_input", "ai_output"], mode: "prompt" },
  editdisplay: { targets: ["user_input", "ai_output"], mode: "display" },
  edittrans: { targets: ["translation"], mode: "display" },
};
const RISU_COMMAND = /^@@(emo|inject|move_top|move_bottom|repeat_back)\b/;

/** F.3, RisuAI: one customScripts item as V4 scripts, or why it can't be. */
export function risuScript(script: Json): Converted {
  if (!isObject(script)) return { reason: "it isn't an object" };
  if (script.type === "disabled") return { reason: "a disabled RisuAI script records no targets" };
  const kind = typeof script.type === "string" ? RISU_TYPES[script.type] : undefined;
  if (!kind) return { reason: `type ${JSON.stringify(script.type)} has no V4 equivalent` };
  if (typeof script.in !== "string" || script.in === "") return { reason: "it has no pattern" };
  const out = typeof script.out === "string" ? script.out : "";
  const command = RISU_COMMAND.exec(out);
  if (command) return { reason: `@@${command[1]} is a RisuAI command` };
  let flags = script.ableFlag === true ? String(typeof script.flag === "string" ? script.flag : "").replace(/<[^>]*>/g, "").trim() || "g" : "g";
  flags = [...new Set([...flags].filter((c) => "dgimsuvy".includes(c)))].join("") || "u";
  let replace = out.replace(/\$n/g, () => "\n");
  if (script.type !== "edittrans") {
    replace = replace.replace(/\{\{data\}\}/g, () => "$&");
    if (out.endsWith(">")) replace += "\n";
  }
  const s: JsonObject = {};
  if (typeof script.comment === "string" && script.comment !== "") s.name = script.comment;
  Object.assign(s, { find: `/${script.in}/${flags}`, replace, targets: [...kind.targets], mode: kind.mode });
  return { scripts: [s] };
}

/** F.2 and F.3 on a lifted (non-V4) card. `source` is the card's data before conversion. */
export function applyAppendixFCard(source: JsonObject, data: JsonObject, rec: Recorder): void {
  const srcExt = dictOf(source.extensions);
  const risu = dictOf(srcExt.risuai);

  if (data.license === undefined) {
    const license = risuLicense(risu.license);
    if (license) {
      data.license = license;
      rec.add({ step: "appendix-f.risu-license", kind: "judgement", path: "/data/license", before: undefined, after: license,
        specRef: "App. F.2", message: `RisuAI's licence "${String(risu.license)}" was read as ${String(license.id)}.`,
        alternatives: [{ label: "Leave the licence unset", apply: [setOrRemove("/data/license", undefined)] }] });
    } else if (license === null) {
      rec.add({ step: "appendix-f.risu-license", kind: "info", path: "/data/license", before: undefined, after: undefined,
        specRef: "App. F.2", message: `RisuAI's licence "${String(risu.license)}" has no V4 form; it stays in extensions.risuai.` });
    }
  }

  if (data.variables === undefined && typeof risu.defaultVariables === "string") {
    const variables = parseDefaultVariables(risu.defaultVariables);
    if (Object.keys(variables).length) {
      data.variables = variables;
      rec.add({ step: "appendix-f.risu-variables", kind: "mechanical", path: "/data/variables", before: undefined, after: variables,
        specRef: "App. F.2, §12", message: "RisuAI's defaultVariables became the card's variables (they also stay in extensions.risuai)." });
    }
  }

  const ext = data.extensions as JsonObject;
  const stList = Array.isArray(ext.regex_scripts) ? ext.regex_scripts : undefined;
  const risuExt = isObject(ext.risuai) ? ext.risuai : undefined;
  const risuList = risuExt && Array.isArray(risuExt.customScripts) ? risuExt.customScripts : undefined;
  if (!stList && !risuList) return;
  const converted: JsonObject[] = [];
  const reasons: string[] = [];
  const keep = (list: Json[], convert: (s: Json) => Converted, who: string): Json[] =>
    list.filter((s, i) => {
      const r = convert(s);
      if ("scripts" in r) {
        converted.push(...r.scripts);
        return false;
      }
      reasons.push(`${who} script ${i + 1}: ${r.reason}`);
      return true;
    });
  const before = { scripts: data.scripts === undefined ? undefined : clone(data.scripts), st: stList && clone(stList), risu: risuList && clone(risuList) };
  const stLeft = stList ? keep(stList, stScript, "SillyTavern") : undefined;
  const risuLeft = risuList ? keep(risuList, risuScript, "RisuAI") : undefined;
  if (!converted.length) {
    if (reasons.length) rec.add({ step: "appendix-f.scripts", kind: "info", path: "/data/extensions", before: undefined, after: undefined,
      specRef: "App. F.3", message: `No script could be converted: ${reasons.join("; ")}.` });
    return;
  }
  data.scripts = [...listed(data.scripts), ...converted];
  const undo: PatchOp[] = [setOrRemove("/data/scripts", before.scripts)];
  if (stLeft && before.st) {
    ext.regex_scripts = stLeft;
    undo.push({ op: "add", path: "/data/extensions/regex_scripts", value: before.st });
  }
  if (risuLeft && risuExt && before.risu) {
    risuExt.customScripts = risuLeft;
    undo.push({ op: "add", path: "/data/extensions/risuai/customScripts", value: before.risu });
  }
  rec.add({ step: "appendix-f.scripts", kind: "judgement", path: "/data/scripts", before: before.scripts, after: data.scripts,
    specRef: "App. F.3, §11",
    message: `${converted.length} text-replacement scripts became V4 scripts.${reasons.length ? ` Not converted, left where they were: ${reasons.join("; ")}.` : ""}`,
    alternatives: [{ label: "Leave the scripts in their applications' lists", apply: undo }] });
}
```

- [ ] **Step 4: Call it from `liftJson`**

In `lift.ts`, inside the existing `options.appendixF !== false && …` block from Task 8, add for cards:
```ts
    if (detected.kind === "card") {
      const v3data = detected.form === "v1" ? {} : dictOf(src.data);
      applyAppendixFCard(v3data, doc.data as JsonObject, rec);
    }
```
and import `applyAppendixFCard` from `./appendix-f-card.ts`.

- [ ] **Step 5: Test and commit**

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Read RisuAI licence/variables and convert ST/RisuAI scripts (Appendix F.2, F.3)"
```

---

### Task 10: `liftFile` and guess handling

**Goal:** One call from file bytes to a lifted V4 document: unpack, lift, record the payloads it ignored, store legacy PNG-chunk assets as `embeded://` assets (§13.2 step 5), and fingerprint the original. Plus `applyGuesses` for the CLI's `--guesses accept|reject`.

**Files:**
- Create: `packages/core/src/lift/file.ts`, `packages/core/src/assets.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/file.test.ts`

**Acceptance Criteria:**
- [ ] `liftFile(bytes, name)` returns `{ kind, doc, report, binaries, source }`, where `source` has `fileName`, `sha256` (64 hex chars of the whole file), `container` and a summary of every payload
- [ ] Each payload other than the chosen one adds an `info` change naming its location
- [ ] An asset with `uri: "__asset:p"` whose chunk was found gets `uri: "embeded://assets/{type}/{folder}/{p}"` (folder from `ext`: images, audio, video or other), and its binary moves to that key (one mechanical change each)
- [ ] `applyGuesses(doc, report, "reject")` applies every judgement's `alternatives[0]`; `"accept"` returns the document unchanged
- [ ] A `ReadError` from unpacking or detection propagates unchanged

**Verify:** `pnpm vitest run packages/core/test/file.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/file.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { applyGuesses, liftFile } from "../src/lift/file.ts";
import { ReadError } from "../src/errors.ts";
import { textChunk } from "../src/container/png.ts";
import type { JsonObject } from "../src/json.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

const v3 = (data: JsonObject) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", ...data } });

describe("liftFile", () => {
  test("png with two payloads", () => {
    const png = makePng([cardChunk("chara", { spec: "chara_card_v2", data: { name: "old" } }), cardChunk("ccv3", v3({}))]);
    const lifted = liftFile(png, "c.png");
    expect(lifted.kind).toBe("card");
    expect((lifted.doc.data as JsonObject).name).toBe("C");
    expect(lifted.source).toMatchObject({ fileName: "c.png", container: "png", sha256: createHash("sha256").update(png).digest("hex") });
    expect(lifted.source.payloads).toEqual([
      { location: "png-chunk:ccv3", chosen: true, readable: true },
      { location: "png-chunk:chara", chosen: false, readable: true },
    ]);
    expect(lifted.report.changes.some((c) => c.step === "container" && /chara/.test(c.message))).toBe(true);
    expect(lifted.binaries.image).toBeInstanceOf(Uint8Array);
  });
  test("legacy chunk assets become embeded assets", () => {
    const png = makePng([
      cardChunk("ccv3", v3({ assets: [{ type: "emotion", uri: "__asset:smile.png", name: "smile", ext: "png" }] })),
      textChunk("chara-ext-asset_:smile.png", btoa("PIX")),
    ]);
    const lifted = liftFile(png, "c.png");
    const asset = ((lifted.doc.data as JsonObject).assets as JsonObject[])[0]!;
    expect(asset.uri).toBe("embeded://assets/emotion/images/smile.png");
    expect(Object.keys(lifted.binaries.assets)).toEqual(["embeded://assets/emotion/images/smile.png"]);
  });
  test("charx keeps its files", () => {
    const zip = zipSync({ "card.json": strToU8(JSON.stringify(v3({}))), "assets/icon/images/main.png": strToU8("P") });
    expect(Object.keys(liftFile(zip, "c.charx").binaries.assets)).toEqual(["embeded://assets/icon/images/main.png"]);
  });
  test("read errors propagate", () => {
    expect(() => liftFile(new TextEncoder().encode('{"hello": 1}'), "x.json")).toThrow(ReadError);
  });
});

test("applyGuesses", () => {
  const lifted = liftFile(new TextEncoder().encode(JSON.stringify(v3({ tags: ["nsfw"] }))), "c.json");
  expect((applyGuesses(lifted.doc, lifted.report, "accept").data as JsonObject).rating).toBe("adult");
  expect("rating" in (applyGuesses(lifted.doc, lifted.report, "reject").data as JsonObject)).toBe(false);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/file.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement `assets.ts`**

```ts
/** Where an asset file goes in a CHARX archive (§4.3), and its media type. */
const FOLDERS: Record<string, string[]> = {
  images: ["png", "apng", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"],
  audio: ["mp3", "ogg", "wav", "flac", "m4a", "opus"],
  video: ["mp4", "webm", "mov"],
};
const MIME: Record<string, string> = {
  png: "image/png", apng: "image/apng", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav",
  flac: "audio/flac", m4a: "audio/mp4", opus: "audio/opus", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
};

export function assetFolder(ext: unknown): string {
  const e = typeof ext === "string" ? ext.toLowerCase() : "";
  return Object.entries(FOLDERS).find(([, exts]) => exts.includes(e))?.[0] ?? "other";
}

export function mediaType(ext: unknown): string {
  return MIME[typeof ext === "string" ? ext.toLowerCase() : ""] ?? "application/octet-stream";
}

/** A path segment safe in a zip archive (§4.3: ASCII, `/` separators). */
export const safePath = (p: string): string => p.replace(/[^A-Za-z0-9._/-]/g, "_").replace(/^\/+/, "");
```

- [ ] **Step 4: Implement `lift/file.ts`**

```ts
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject, type JsonObject } from "../json.ts";
import type { Binaries, UpgradeReport } from "../model.ts";
import { applyPatch } from "../patch.ts";
import { Recorder } from "../recorder.ts";
import { unpack, type Payload, type UnpackOptions, type Unpacked } from "../container/unpack.ts";
import { assetFolder, safePath } from "../assets.ts";
import { liftJson, type LiftOptions, type LiftResult } from "./lift.ts";

export interface PayloadSummary {
  location: string;
  chosen: boolean;
  readable: boolean;
}

export interface SourceInfo {
  fileName: string;
  sha256: string;
  container: Unpacked["container"];
  payloads: PayloadSummary[];
}

export interface LiftedFile extends LiftResult {
  binaries: Binaries;
  source: SourceInfo;
}

const describe = (p: Payload): string =>
  p.location.kind === "json-file" ? "json-file" : p.location.kind === "png-chunk" ? `png-chunk:${p.location.keyword}` : `charx-file:${p.location.path}`;

/** Bytes of a card file → V4 document, report and binaries. Throws ReadError. */
export function liftFile(bytes: Uint8Array, fileName: string, options: LiftOptions & UnpackOptions = {}): LiftedFile {
  const unpacked = unpack(bytes, options);
  const lifted = liftJson(unpacked.chosen.json, options);
  const extra = new Recorder();
  for (const p of unpacked.payloads) {
    if (p === unpacked.chosen) continue;
    extra.add({ step: "container", kind: "info", path: "", before: undefined, after: undefined, specRef: "§4.2, §4.3",
      message: p.json === undefined
        ? `The file's ${describe(p)} card couldn't be read (${p.error ?? "unknown"}) and was ignored.`
        : `The file also holds a ${describe(p)} card; it was ignored, as a reader of the chosen card does.` });
  }
  const binaries: Binaries = { ...unpacked.binaries, assets: { ...unpacked.binaries.assets } };
  const data = lifted.doc.data;
  if (lifted.kind === "card" && isObject(data) && Array.isArray(data.assets)) {
    data.assets.forEach((asset, i) => {
      if (!isObject(asset) || typeof asset.uri !== "string" || !asset.uri.startsWith("__asset:")) return;
      const file = binaries.assets[asset.uri];
      if (!file) return;
      const type = typeof asset.type === "string" && asset.type ? safePath(asset.type) : "other";
      const uri = `embeded://assets/${type}/${assetFolder(asset.ext)}/${safePath(asset.uri.slice("__asset:".length))}`;
      delete binaries.assets[asset.uri];
      binaries.assets[uri] = file;
      extra.add({ step: "assets", kind: "mechanical", path: `/data/assets/${i}/uri`, before: asset.uri, after: uri,
        specRef: "§4.2, §13.2 step 5", message: "An asset stored in a PNG chunk is now an embedded file." });
      asset.uri = uri;
    });
  }
  const report: UpgradeReport = { ...lifted.report, changes: [...lifted.report.changes, ...extra.changes] };
  return {
    ...lifted,
    report,
    binaries,
    source: {
      fileName,
      sha256: bytesToHex(sha256(bytes)),
      container: unpacked.container,
      payloads: unpacked.payloads.map((p) => ({ location: describe(p), chosen: p === unpacked.chosen, readable: p.json !== undefined })),
    },
  };
}

/** The CLI's --guesses: keep the provisional judgements, or apply each one's default alternative. */
export function applyGuesses(doc: JsonObject, report: UpgradeReport, mode: "accept" | "reject"): JsonObject {
  if (mode === "accept") return doc;
  return report.changes
    .filter((c) => c.kind === "judgement" && c.alternatives?.[0])
    .reduce((d, c) => applyPatch(d, c.alternatives![0]!.apply), doc);
}
```

The order of `payloads` in `source` follows `unpack`'s, which lists `ccv4`, `ccv3`, `chara` in that order. That is why the expected summary in Step 1 lists `ccv3` first.

The `extra` recorder's ids can't collide with the lift's: its steps (`container`, and `assets` at `…/uri`) never occur in the lift.

- [ ] **Step 5: Export, test, commit**

Add to `index.ts`:
```ts
export * from "./assets.ts";
export { liftFile, applyGuesses, type LiftedFile, type SourceInfo, type PayloadSummary } from "./lift/file.ts";
```

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/core
git commit -m "Add liftFile (unpack + lift + legacy chunk assets) and applyGuesses"
```

---

### Task 11: Validation — vendored schemas, Ajv, lint registry

**Goal:** `validate(doc, kind)` returns schema diagnostics (Ajv, JSON Schema 2020-12, compiled from the vendored V4 schemas) plus lint diagnostics from a rule registry that starts with `entry-id-missing-or-duplicate`.

**Files:**
- Create: `tools/vendor-schemas.mjs`
- Create (generated, committed): `schemas/card-v4.0.schema.json`, `schemas/lorebook-v4.0.schema.json`, `schemas/SOURCE.md`, `packages/core/src/validate/schemas.generated.ts`
- Create: `packages/core/src/validate/schema.ts`, `packages/core/src/validate/lint.ts`, `packages/core/src/validate/index.ts`
- Modify: `packages/core/test/purity.test.ts` (skip `*.generated.ts`), `packages/core/src/index.ts`
- Test: `packages/core/test/validate.test.ts`

**Acceptance Criteria:**
- [ ] `pnpm vendor-schemas` copies both schemas, writes `SOURCE.md` with the chatbot commit, and generates `schemas.generated.ts` with `$id`s `https://ccedit.invalid/schemas/card-v4.0.schema.json` and `…/lorebook-v4.0.schema.json`
- [ ] Every golden corpus input, lifted by `liftJson` with default options, validates with zero diagnostics
- [ ] A card with `rating: "spicy"` gives one `schema` error at `/data/rating` naming the allowed values; a card missing `name` gives one at `/data`
- [ ] A book with two entries sharing an id gives two `entry-id-missing-or-duplicate` errors, and an entry without an id gives one
- [ ] A valid lorebook document validates against the lorebook schema

**Verify:** `pnpm vendor-schemas && git diff --exit-code schemas packages/core/src/validate/schemas.generated.ts; pnpm vitest run packages/core/test/validate.test.ts` → no diff after the first commit, all pass

**Steps:**

- [ ] **Step 1: Write the vendoring script and run it**

`tools/vendor-schemas.mjs`:
```js
#!/usr/bin/env node
// Copy the Card V4 schemas from a chatbot checkout into schemas/, and generate the TS module core compiles.
// Usage: node tools/vendor-schemas.mjs ../chatbot
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const chatbot = resolve(process.argv[2] ?? "../chatbot");
const from = join(chatbot, "docs/reference/character-card-spec-v3/schema");
const root = fileURLToPath(new URL("..", import.meta.url));
const IDS = {
  "card-v4.0.schema.json": "https://ccedit.invalid/schemas/card-v4.0.schema.json",
  "lorebook-v4.0.schema.json": "https://ccedit.invalid/schemas/lorebook-v4.0.schema.json",
};
mkdirSync(join(root, "schemas"), { recursive: true });
const parsed = {};
for (const [name, id] of Object.entries(IDS)) {
  const text = readFileSync(join(from, name), "utf8");
  writeFileSync(join(root, "schemas", name), text);
  parsed[name] = { $id: id, ...JSON.parse(text) };
}
const commit = execFileSync("git", ["-C", chatbot, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
writeFileSync(
  join(root, "schemas/SOURCE.md"),
  `# Source\n\nCopied from \`docs/reference/character-card-spec-v3/schema/\` in the chatbot repository at commit \`${commit}\` by \`pnpm vendor-schemas\`. Do not edit by hand; run the script again.\n`,
);
const body = (name) => JSON.stringify(parsed[name], null, 2);
writeFileSync(
  join(root, "packages/core/src/validate/schemas.generated.ts"),
  `// Generated by tools/vendor-schemas.mjs from chatbot ${commit}. Do not edit.\n` +
    `export const CARD_SCHEMA_ID = ${JSON.stringify(IDS["card-v4.0.schema.json"])};\n` +
    `export const cardSchema: Record<string, unknown> = ${body("card-v4.0.schema.json")};\n\n` +
    `export const lorebookSchema: Record<string, unknown> = ${body("lorebook-v4.0.schema.json")};\n`,
);
console.log(`schemas from chatbot ${commit}`);
```

Run: `mkdir -p packages/core/src/validate && pnpm vendor-schemas`
Expected: `schemas from chatbot <commit>`; the four files exist.

In `packages/core/test/purity.test.ts`, change the file filter so generated files are skipped (their text is schema prose):
```ts
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") && !p.endsWith(".generated.ts") ? [p] : [];
```

- [ ] **Step 2: Write the failing tests**

`packages/core/test/validate.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/lift/lift.ts";
import { validate } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const minimal = () => liftJson({ spec: "chara_card_v3", data: { name: "M" } }).doc;

test.each(readdirSync(root).filter((f) => f.endsWith(".json")))("lifted %s is valid", (file) => {
  const { doc, kind } = liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));
  expect(validate(doc, kind)).toEqual([]);
});

describe("schema errors", () => {
  test("enum", () => {
    const doc = minimal();
    (doc.data as JsonObject).rating = "spicy";
    const d = validate(doc, "card");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ rule: "schema", severity: "error", path: "/data/rating" });
    expect(d[0]!.message).toMatch(/general, mature, adult/);
  });
  test("required", () => {
    const doc = minimal();
    delete (doc.data as JsonObject).name;
    expect(validate(doc, "card")).toMatchObject([{ rule: "schema", path: "/data", message: expect.stringMatching(/name/) }]);
  });
});

describe("lint: entry ids", () => {
  const withEntries = (entries: JsonObject[]) => {
    const doc = minimal();
    (doc.data as JsonObject).character_book = { extensions: {}, entries };
    return doc;
  };
  const entry = (id?: string): JsonObject => ({ ...(id === undefined ? {} : { id }), keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {} });
  test("duplicates", () => {
    const d = validate(withEntries([entry("a"), entry("a")]), "card").filter((x) => x.rule === "entry-id-missing-or-duplicate");
    expect(d.map((x) => x.path)).toEqual(["/data/character_book/entries/0/id", "/data/character_book/entries/1/id"]);
  });
  test("missing", () => {
    const d = validate(withEntries([entry()]), "card").filter((x) => x.rule === "entry-id-missing-or-duplicate");
    expect(d).toHaveLength(1);
  });
});

test("lorebook schema", () => {
  expect(validate({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: [] } }, "lorebook")).toEqual([]);
});
```

- [ ] **Step 3: Run to verify failure**

Run: `pnpm vitest run packages/core/test/validate.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 4: Implement `validate/schema.ts`**

```ts
import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import type { Diagnostic } from "../model.ts";
import { CARD_SCHEMA_ID, cardSchema, lorebookSchema } from "./schemas.generated.ts";

let compiled: { card: ValidateFunction; lorebook: ValidateFunction } | undefined;

function validators() {
  if (!compiled) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    ajv.addSchema(cardSchema);
    const card = ajv.getSchema(CARD_SCHEMA_ID);
    if (!card) throw new Error("The card schema did not compile");
    compiled = { card, lorebook: ajv.compile(lorebookSchema) };
  }
  return compiled;
}

function message(e: ErrorObject): string {
  const where = e.instancePath || "the document";
  const allowed = (e.params as { allowedValues?: unknown[] }).allowedValues;
  return `${where} ${e.message ?? "is not valid"}${allowed ? `: ${allowed.join(", ")}` : ""}`;
}

/** Appendix C: check a document against the V4 schemas. */
export function schemaDiagnostics(doc: unknown, kind: "card" | "lorebook"): Diagnostic[] {
  const validate = validators()[kind];
  if (validate(doc)) return [];
  return (validate.errors ?? []).map((e) => ({ rule: "schema", severity: "error", path: e.instancePath || "/", message: message(e), specRef: "App. C" }));
}
```

If the named import `Ajv2020` fails to resolve under Vitest, use the default export instead: `import Ajv2020Module from "ajv/dist/2020.js"; const Ajv2020 = Ajv2020Module.default ?? Ajv2020Module;`. Under plain Node 26 the named import works (checked while writing this plan).

- [ ] **Step 5: Implement `validate/lint.ts` and `validate/index.ts`**

`packages/core/src/validate/lint.ts`:
```ts
import { dictOf, isIdLike, isObject, listed, type JsonObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";

/** A lint rule: one check over a V4 document. Add a rule by adding an object to RULES. */
export interface LintRule {
  id: string;
  check(doc: JsonObject, kind: "card" | "lorebook"): Diagnostic[];
}

const entryIds: LintRule = {
  id: "entry-id-missing-or-duplicate",
  check(doc, kind) {
    const book = kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    const base = kind === "lorebook" ? "/data/entries" : "/data/character_book/entries";
    const entries = listed(book.entries);
    const seen = new Map<string, number[]>();
    const out: Diagnostic[] = [];
    entries.forEach((e, i) => {
      const id = isObject(e) ? e.id : undefined;
      if (!isIdLike(id)) {
        out.push({ rule: this.id, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: "This lorebook entry has no id." });
        return;
      }
      seen.set(String(id), [...(seen.get(String(id)) ?? []), i]);
    });
    for (const [id, at] of seen) {
      if (at.length < 2) continue;
      for (const i of at) {
        out.push({ rule: this.id, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: `The id ${JSON.stringify(id)} is used by ${at.length} entries.` });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  },
};

export const RULES: readonly LintRule[] = [entryIds];
```

`packages/core/src/validate/index.ts`:
```ts
import { isObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import { RULES } from "./lint.ts";
import { schemaDiagnostics } from "./schema.ts";

/** Schema errors, then lint diagnostics, for a V4 card or lorebook document. */
export function validate(doc: unknown, kind: "card" | "lorebook"): Diagnostic[] {
  const lint = isObject(doc) ? RULES.flatMap((r) => r.check(doc, kind)) : [];
  return [...schemaDiagnostics(doc, kind), ...lint];
}
export { RULES, type LintRule } from "./lint.ts";
```

- [ ] **Step 6: Export, test, commit**

Add to `packages/core/src/index.ts`:
```ts
export { validate, RULES, type LintRule } from "./validate/index.ts";
```

Run: `pnpm vitest run packages/core/test && pnpm typecheck`
Expected: PASS. If a lifted corpus card fails the schema, the lift is producing something the spec doesn't allow. Find which step produced the failing path (the report's change at that path) and fix that step.

```bash
git add schemas tools/vendor-schemas.mjs packages/core
git commit -m "Validate V4 documents against vendored schemas plus a lint registry"
```

---

### Task 12: Writers — V4 JSON, PNG, CHARX; provenance; round-trip properties

**Goal:** `writeV4(doc, binaries, format, { provenance })` produces file bytes for a V4 card (JSON, PNG/APNG with one `ccv4` chunk, CHARX with `card_v4.json`) or a V4 lorebook (JSON), and records what writing changed. Property tests pin the round-trip invariants of spec §7.4.

**Files:**
- Create: `packages/core/src/write/write.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/write.test.ts`, `packages/core/test/roundtrip.test.ts`

**Acceptance Criteria:**
- [ ] JSON output is the document, 2-space indented with a trailing newline. Embedded (`embeded://`) assets whose files are present become `data:` URIs (an info change each); missing files leave the URI and add a `loss` change
- [ ] PNG output keeps every non-card chunk of `binaries.image` byte-identical and holds exactly one card chunk, `ccv4`, before `IEND`. Without an image it uses the card's `main` icon when that is an embedded PNG (its URI becomes `ccdefault:`), and otherwise throws `WriteError` `no-image`
- [ ] CHARX output holds `card_v4.json` and every `embeded://` binary at its path, and no `card.json`. A `ccdefault:` icon with a source image is written to `assets/icon/images/main.png` and its URI rewritten
- [ ] A lorebook document with format `png` or `charx` throws `WriteError` `bad-format`
- [ ] With `provenance`, the output has `data.extensions.ccedit.source = { sha256, fileName, form, converter }`; the input document is not mutated
- [ ] Round trip: for every golden input and every format, `liftFile(writeV4(lift(x)).bytes)` gives exactly the written document (`Written.doc`), and its report has no changes other than `info`
- [ ] Property: unknown keys at `data`, entry and `extensions` level survive lift + write + re-lift

**Verify:** `pnpm vitest run packages/core/test/write.test.ts packages/core/test/roundtrip.test.ts` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/write.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import { writeV4 } from "../src/write/write.ts";
import { liftJson } from "../src/lift/lift.ts";
import { readChunks, readText } from "../src/container/png.ts";
import { WriteError } from "../src/errors.ts";
import { clone, type JsonObject } from "../src/json.ts";
import { makePng } from "./helpers/png.ts";

const card = (assets: JsonObject[] = []) => liftJson({ spec: "chara_card_v3", data: { name: "W", assets } }).doc;
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe("json", () => {
  test("format and inlined assets", () => {
    const doc = card([{ type: "emotion", uri: "embeded://assets/emotion/images/a.png", name: "a", ext: "png" }, { type: "emotion", uri: "embeded://gone.png", name: "b", ext: "png" }]);
    const w = writeV4(doc, { assets: { "embeded://assets/emotion/images/a.png": new Uint8Array([1, 2]) } }, "json");
    const text = dec(w.bytes);
    expect(text.endsWith("}\n")).toBe(true);
    const out = JSON.parse(text) as JsonObject;
    const assets = (out.data as JsonObject).assets as JsonObject[];
    expect(assets[0]!.uri).toBe("data:image/png;base64,AQI=");
    expect(assets[1]!.uri).toBe("embeded://gone.png");
    expect(w.changes.map((c) => c.kind)).toEqual(["info", "loss"]);
  });
  test("provenance without mutating", () => {
    const doc = card();
    const before = clone(doc);
    const w = writeV4(doc, { assets: {} }, "json", { provenance: { sha256: "ab", fileName: "x.png", form: "v3", converter: "0.1.0" } });
    expect(((JSON.parse(dec(w.bytes)).data as JsonObject).extensions as JsonObject).ccedit).toEqual({ source: { sha256: "ab", fileName: "x.png", form: "v3", converter: "0.1.0" } });
    expect(doc).toEqual(before);
  });
});

describe("png", () => {
  test("one ccv4 chunk, other chunks untouched", () => {
    const image = makePng();
    const w = writeV4(card(), { image, assets: {} }, "png");
    const chunks = readChunks(w.bytes);
    expect(chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    const t = readText(chunks[2]!)!;
    expect(t.keyword).toBe("ccv4");
    expect(JSON.parse(dec(Uint8Array.fromBase64(t.text))).spec).toBe("chara_card_v4");
    expect(chunks[1]!.data).toEqual(readChunks(image)[1]!.data);
  });
  test("main icon as image", () => {
    const icon = makePng();
    const doc = card([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
    const w = writeV4(doc, { assets: { "embeded://assets/icon/images/main.png": icon } }, "png");
    const t = readText(readChunks(w.bytes).find((c) => c.type === "tEXt")!)!;
    const assets = (JSON.parse(dec(Uint8Array.fromBase64(t.text))).data as JsonObject).assets as JsonObject[];
    expect(assets[0]!.uri).toBe("ccdefault:");
  });
  test("no image", () => {
    expect(() => writeV4(card(), { assets: {} }, "png")).toThrow(WriteError);
  });
});

describe("charx", () => {
  test("card_v4.json, files, default icon", () => {
    const doc = card([{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }]);
    const w = writeV4(doc, { image: makePng(), assets: { "embeded://assets/other/images/x.png": new Uint8Array([7]) } }, "charx");
    const files = unzipSync(w.bytes);
    expect(Object.keys(files).sort()).toEqual(["assets/icon/images/main.png", "assets/other/images/x.png", "card_v4.json"]);
    const out = JSON.parse(dec(files["card_v4.json"]!)) as JsonObject;
    expect(((out.data as JsonObject).assets as JsonObject[])[0]!.uri).toBe("embeded://assets/icon/images/main.png");
  });
});

test("lorebooks are JSON only", () => {
  const { doc } = liftJson({ entries: [] });
  expect(() => writeV4(doc, { assets: {} }, "png")).toThrow(/JSON/);
});
```

`packages/core/test/roundtrip.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/lift/lift.ts";
import { liftFile } from "../src/lift/file.ts";
import { writeV4, type OutputFormat } from "../src/write/write.ts";
import type { JsonObject } from "../src/json.ts";
import { makePng } from "./helpers/png.ts";

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const inputs = readdirSync(root).filter((f) => f.endsWith(".json"));
const FORMATS: OutputFormat[] = ["json", "png", "charx"];

describe("lift(write(lift(x))) = what was written", () => {
  for (const file of inputs) {
    for (const format of FORMATS) {
      test(`${file} as ${format}`, () => {
        const first = liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));
        const written = writeV4(first.doc, { image: makePng(), assets: {} }, format);
        const again = liftFile(written.bytes, `x.${format}`);
        // written.doc differs from first.doc only where writing had to (data: URIs, the CHARX default icon).
        expect(again.doc).toEqual(written.doc);
        expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
      });
    }
  }
});

test("unknown keys survive", () => {
  const key = fc.string({ minLength: 1, maxLength: 12 }).map((s) => `x_${s}`);
  const value = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null));
  fc.assert(
    fc.property(fc.dictionary(key, value), fc.dictionary(key, value), fc.dictionary(key, value), (dataExtra, entryExtra, extExtra) => {
      const input = {
        spec: "chara_card_v3",
        data: { name: "U", ...dataExtra, extensions: { ...extExtra }, character_book: { entries: [{ keys: ["a"], content: "c", ...entryExtra }] } },
      };
      const first = liftJson(input);
      const again = liftJson(JSON.parse(new TextDecoder().decode(writeV4(first.doc, { assets: {} }, "json").bytes)));
      const data = again.doc.data as JsonObject;
      for (const [k, v] of Object.entries(dataExtra)) expect(data[k]).toEqual(v);
      for (const [k, v] of Object.entries(extExtra)) expect((data.extensions as JsonObject)[k]).toEqual(v);
      const entry = ((data.character_book as JsonObject).entries as JsonObject[])[0]!;
      for (const [k, v] of Object.entries(entryExtra)) expect(entry[k]).toEqual(v);
    }),
  );
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/core/test/write.test.ts packages/core/test/roundtrip.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement `write/write.ts`**

```ts
import { zipSync } from "fflate";
import { clone, isObject, type JsonObject } from "../json.ts";
import type { Binaries, Change, SourceForm } from "../model.ts";
import { Recorder } from "../recorder.ts";
import { WriteError } from "../errors.ts";
import { isPng, readChunks, readText, textChunk, writeChunks } from "../container/png.ts";
import { mediaType } from "../assets.ts";

export type OutputFormat = "json" | "png" | "charx";

export interface Provenance {
  sha256: string;
  fileName: string;
  form: SourceForm;
  converter: string;
}

export interface WriteOptions {
  provenance?: Provenance;
}

export interface Written {
  bytes: Uint8Array;
  /** The document as written (after provenance and asset rewrites). */
  doc: JsonObject;
  changes: Change[];
}

const encoder = new TextEncoder();
const CARD_CHUNKS = new Set(["ccv4", "ccv3", "chara"]);
const ICON_PATH = "assets/icon/images/main.png";

const assetsOf = (doc: JsonObject): JsonObject[] => {
  const data = doc.data;
  return isObject(data) && Array.isArray(data.assets) ? (data.assets.filter(isObject) as JsonObject[]) : [];
};

function withProvenance(doc: JsonObject, provenance: Provenance): void {
  const data = doc.data as JsonObject;
  if (!isObject(data.extensions)) data.extensions = {};
  const ext = data.extensions as JsonObject;
  if (!isObject(ext.ccedit)) ext.ccedit = {};
  (ext.ccedit as JsonObject).source = { ...provenance };
}

/** JSON and PNG can't hold files, so embedded assets travel as data: URIs (§4.2, §7.2). */
function inlineAssets(doc: JsonObject, binaries: Binaries, rec: Recorder): void {
  assetsOf(doc).forEach((asset, i) => {
    if (typeof asset.uri !== "string" || !asset.uri.startsWith("embeded://")) return;
    const file = binaries.assets[asset.uri];
    const path = `/data/assets/${i}/uri`;
    if (!file) {
      rec.add({ step: "write.assets", kind: "loss", path, before: asset.uri, after: asset.uri, specRef: "§7.2",
        message: `The file for asset ${JSON.stringify(asset.name)} is missing, so its URI was left as it was.` });
      return;
    }
    const uri = `data:${mediaType(asset.ext)};base64,${file.toBase64()}`;
    rec.add({ step: "write.assets", kind: "info", path, before: asset.uri, after: "data:…", specRef: "§7.2",
      message: `Asset ${JSON.stringify(asset.name)} is written as a data: URI, since this format can't hold files.` });
    asset.uri = uri;
  });
}

function pngImage(doc: JsonObject, binaries: Binaries, rec: Recorder): Uint8Array {
  if (binaries.image) return binaries.image;
  const icon = assetsOf(doc).find((a) => a.type === "icon" && a.name === "main" && typeof a.uri === "string" && a.uri.startsWith("embeded://"));
  const file = icon ? binaries.assets[icon.uri as string] : undefined;
  if (!icon || !file || !isPng(file)) {
    throw new WriteError("no-image", "PNG output needs a picture: the card has none, and its main icon isn't an embedded PNG.");
  }
  rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: icon.uri as string, after: "ccdefault:", specRef: "§4.2, §7.2",
    message: "The card's main icon became the picture, and its asset now points at it (ccdefault:)." });
  icon.uri = "ccdefault:";
  return file;
}

/** Bytes of a V4 card (json, png, charx) or a V4 lorebook (json). The document passed in is not changed. */
export function writeV4(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteOptions = {}): Written {
  const doc = clone(source);
  const rec = new Recorder();
  if (doc.spec === "lorebook_v4" && format !== "json") throw new WriteError("bad-format", "A lorebook is written as JSON only.");
  if (options.provenance) withProvenance(doc, options.provenance);

  if (format === "json") {
    inlineAssets(doc, binaries, rec);
    return { bytes: encoder.encode(`${JSON.stringify(doc, null, 2)}\n`), doc, changes: rec.changes };
  }

  if (format === "png") {
    const image = pngImage(doc, binaries, rec);
    inlineAssets(doc, binaries, rec);
    const chunks = readChunks(image).filter((c) => !CARD_CHUNKS.has(readText(c)?.keyword ?? ""));
    const card = textChunk("ccv4", encoder.encode(JSON.stringify(doc)).toBase64());
    const end = chunks.findIndex((c) => c.type === "IEND");
    chunks.splice(end, 0, card);
    return { bytes: writeChunks(chunks), doc, changes: rec.changes };
  }

  const files: Record<string, Uint8Array> = {};
  for (const [uri, file] of Object.entries(binaries.assets)) {
    if (uri.startsWith("embeded://")) files[uri.slice("embeded://".length)] = file;
  }
  const icon = assetsOf(doc).find((a) => a.uri === "ccdefault:");
  if (icon && binaries.image && !files[ICON_PATH]) {
    files[ICON_PATH] = binaries.image;
    icon.uri = `embeded://${ICON_PATH}`;
    rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: "ccdefault:", after: icon.uri, specRef: "§4.3",
      message: "CHARX has no picture of its own, so the default icon was written as a file of the archive." });
  }
  files["card_v4.json"] = encoder.encode(`${JSON.stringify(doc, null, 2)}\n`);
  return { bytes: zipSync(files), doc, changes: rec.changes };
}
```

- [ ] **Step 4: Run, fix, export, commit**

Run: `pnpm vitest run packages/core/test/write.test.ts packages/core/test/roundtrip.test.ts`
Expected: PASS. Round-trip failures mean the V4 reader (`readV4`, `v4Entry` with `fromV4`) changes something a V4 writer wrote. Fix the reader so that a valid V4 card comes back unchanged.

Add to `index.ts`:
```ts
export { writeV4, type OutputFormat, type Provenance, type Written, type WriteOptions } from "./write/write.ts";
```

Run: `pnpm vitest run packages/core/test && pnpm typecheck`

```bash
git add packages/core
git commit -m "Write V4 JSON, PNG and CHARX with provenance; pin round-trip invariants"
```

---

### Task 13: CLI — input expansion, `inspect`, `validate`

**Goal:** `ccedit inspect` reports what each file holds and what an upgrade would change. `ccedit validate` checks V4 files against the schema and lint rules. Both accept files and directories.

**Files:**
- Create: `packages/cli/src/inputs.ts`, `packages/cli/src/commands/inspect.ts`, `packages/cli/src/commands/validate.ts`
- Modify: `packages/cli/src/main.ts`
- Create: `packages/cli/test/helpers.ts`
- Test: `packages/cli/test/inspect-validate.test.ts`

**Acceptance Criteria:**
- [ ] `expandInputs` keeps files as given, lists `.png`/`.apng`/`.json`/`.charx` files of a directory (sorted; subdirectories only with `-r`), and never lists one real file twice
- [ ] `inspect` prints container, payloads (marking the chosen one), form and spec_version, name, and change counts by kind; `--json` prints the same as a JSON array; an unreadable file prints `error:` with the reason, and the run exits 1
- [ ] `validate` exits 0 for a clean V4 file, and 1 for a V4 file with schema or lint errors (each printed as `path message [rule]`), for a non-V4 file ("not a V4 file … run ccedit upgrade"), and for an unreadable file
- [ ] Neither command writes anything (inputs' sha256 and mtime unchanged)

**Verify:** `pnpm vitest run packages/cli/test` → all pass

**Steps:**

- [ ] **Step 1: Test helpers**

`packages/cli/test/helpers.ts`:
```ts
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { liftJson, writeV4 } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { run } from "../src/main.ts";

export async function cli(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (t) => void out.push(t), err: (t) => void err.push(t) });
  return { code, out: out.join(""), err: err.join("") };
}

export const v3 = (data: Record<string, unknown>) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", ...data } });

/** A temp dir with in/plain.json (no judgements), in/adult.json (one judgement) and in/pic.png (ccv3 chunk). */
export async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "ccedit-test-"));
  const inDir = join(root, "in");
  await mkdir(inDir);
  const files = {
    plain: join(inDir, "plain.json"),
    adult: join(inDir, "adult.json"),
    pic: join(inDir, "pic.png"),
  };
  await writeFile(files.plain, JSON.stringify(v3({ name: "Plain", description: "<BOT> hi" })));
  await writeFile(files.adult, JSON.stringify(v3({ name: "Adult", tags: ["NSFW"] })));
  await writeFile(files.pic, makePng([cardChunk("ccv3", v3({ name: "Pic" }))]));
  return { root, inDir, outDir: join(root, "out"), files };
}

export async function v4File(path: string, mutate: (data: Record<string, unknown>) => void = () => {}) {
  const { doc } = liftJson(v3({ name: "Four" }));
  mutate(doc.data as Record<string, unknown>);
  await writeFile(path, writeV4(doc, { assets: {} }, "json").bytes);
}

export async function snapshot(paths: string[]) {
  return Promise.all(paths.map(async (p) => ({ p, sha: createHash("sha256").update(await readFile(p)).digest("hex"), mtime: (await stat(p)).mtimeMs })));
}

export async function expectUnchanged(before: Awaited<ReturnType<typeof snapshot>>) {
  expect(await snapshot(before.map((b) => b.p))).toEqual(before);
}
```

- [ ] **Step 2: Write the failing tests**

`packages/cli/test/inspect-validate.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expandInputs } from "../src/inputs.ts";
import { cli, expectUnchanged, snapshot, v4File, workspace } from "./helpers.ts";

describe("expandInputs", () => {
  test("files, directories, recursion, no duplicates", async () => {
    const w = await workspace();
    await mkdir(join(w.inDir, "sub"));
    await writeFile(join(w.inDir, "sub", "deep.json"), "{}");
    await writeFile(join(w.inDir, "notes.txt"), "x");
    expect(await expandInputs([w.inDir], false)).toEqual([w.files.adult, w.files.pic, w.files.plain]);
    expect(await expandInputs([w.inDir], true)).toContain(join(w.inDir, "sub", "deep.json"));
    expect(await expandInputs([w.files.plain, w.inDir], false)).toHaveLength(3);
  });
});

describe("inspect", () => {
  test("text and json", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    const text = await cli("inspect", w.files.pic, w.files.adult);
    expect(text.code).toBe(0);
    expect(text.out).toContain("png-chunk:ccv3 (chosen)");
    expect(text.out).toContain("form       v3 (spec_version 3.0)");
    expect(text.out).toMatch(/1 judgement/);
    const json = await cli("inspect", "--json", w.files.plain);
    expect(JSON.parse(json.out)[0]).toMatchObject({ file: w.files.plain, form: "v3", name: "Plain" });
    await expectUnchanged(before);
  });
  test("unreadable file", async () => {
    const w = await workspace();
    const bad = join(w.inDir, "bad.json");
    await writeFile(bad, "{nope");
    const r = await cli("inspect", bad, w.files.plain);
    expect(r.code).toBe(1);
    expect(r.out).toContain("error:");
    expect(r.out).toContain("Plain");
  });
});

describe("validate", () => {
  test("clean V4 file", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const r = await cli("validate", four);
    expect(r.code).toBe(0);
    expect(r.out).toContain("ok");
  });
  test("invalid V4 file", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.rating = "spicy"));
    const r = await cli("validate", four);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/\/data\/rating .*\[schema\]/);
  });
  test("non-V4 and unreadable", async () => {
    const w = await workspace();
    const r = await cli("validate", w.files.plain);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/not a V4 file .*ccedit upgrade/);
  });
});
```

- [ ] **Step 3: Run to verify failure**

Run: `pnpm vitest run packages/cli/test`
Expected: FAIL (modules not found)

- [ ] **Step 4: Implement `inputs.ts`**

```ts
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { extname, join } from "node:path";

export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx"]);

/** Files as given; a directory's card files (sorted; subdirectories only when recursive); each real file once. */
export async function expandInputs(paths: readonly string[], recursive: boolean): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = async (p: string) => {
    const real = await realpath(p);
    if (seen.has(real)) return;
    seen.add(real);
    out.push(p);
  };
  const walk = async (dir: string): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (recursive) await walk(p);
      } else if (e.isFile() && CARD_EXTENSIONS.has(extname(e.name).toLowerCase())) await add(p);
    }
  };
  for (const p of paths) {
    if ((await stat(p)).isDirectory()) await walk(p);
    else await add(p);
  }
  return out;
}

/** A file's bytes as a plain Uint8Array (not a Buffer, whose slice() shares memory). Read only. */
export async function readBytes(path: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path));
}
```

- [ ] **Step 5: Implement `commands/inspect.ts`**

```ts
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { liftFile, ReadError, type ChangeKind, type JsonObject, type LiftedFile } from "@ccedit/core";
import type { Io } from "../io.ts";
import { expandInputs, readBytes } from "../inputs.ts";

const HELP = `ccedit inspect <file|dir>… [--json] [-r]

Shows what each file holds and what an upgrade to V4 would change. Writes nothing.
`;

const KINDS: ChangeKind[] = ["mechanical", "judgement", "loss", "info"];

function nameOf(lifted: LiftedFile): string {
  const data = lifted.doc.data as JsonObject;
  return typeof data.name === "string" ? data.name : "";
}

function summary(file: string, lifted: LiftedFile) {
  const counts = Object.fromEntries(KINDS.map((k) => [k, lifted.report.changes.filter((c) => c.kind === k).length]));
  return {
    file,
    kind: lifted.kind,
    container: lifted.source.container,
    payloads: lifted.source.payloads,
    form: lifted.report.form,
    specVersion: lifted.report.specVersion,
    name: nameOf(lifted),
    changes: counts,
  };
}

export async function inspect(args: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { json: { type: "boolean" }, recursive: { type: "boolean", short: "r" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) {
    io.out(HELP);
    return 0;
  }
  if (!positionals.length) {
    io.err(`inspect: give at least one file\n${HELP}`);
    return 1;
  }
  const results: unknown[] = [];
  const lines: string[] = [];
  let failed = false;
  for (const file of await expandInputs(positionals, values.recursive ?? false)) {
    try {
      const s = summary(file, liftFile(await readBytes(file), basename(file)));
      results.push(s);
      const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
      lines.push(
        file,
        `  container  ${s.container}; payloads: ${s.payloads.map((p) => `${p.location}${p.chosen ? " (chosen)" : ""}${p.readable ? "" : " (unreadable)"}`).join(", ")}`,
        `  form       ${s.form}${s.specVersion ? ` (spec_version ${s.specVersion.join(".")})` : ""}`,
        `  name       ${s.name}`,
        `  upgrade    ${KINDS.map((k) => plural(s.changes[k] ?? 0, k)).join(", ")}`,
      );
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
      failed = true;
      results.push({ file, error: e.message, code: e.code });
      lines.push(file, `  error: ${e.message}`);
    }
  }
  io.out(values.json ? `${JSON.stringify(results, null, 2)}\n` : `${lines.join("\n")}\n`);
  return failed ? 1 : 0;
}
```

- [ ] **Step 6: Implement `commands/validate.ts`**

```ts
import { parseArgs } from "node:util";
import { detect, ReadError, unpack, validate as validateDoc, type Diagnostic } from "@ccedit/core";
import type { Io } from "../io.ts";
import { expandInputs, readBytes } from "../inputs.ts";

const HELP = `ccedit validate <file|dir>… [--json] [-r]

Checks V4 files against the Card V4 schema and lint rules, as they are in the file. Exit 1 on any error.
`;

export async function validate(args: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { json: { type: "boolean" }, recursive: { type: "boolean", short: "r" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) {
    io.out(HELP);
    return 0;
  }
  if (!positionals.length) {
    io.err(`validate: give at least one file\n${HELP}`);
    return 1;
  }
  let failed = false;
  const results: { file: string; form?: string; diagnostics: Diagnostic[]; error?: string }[] = [];
  for (const file of await expandInputs(positionals, values.recursive ?? false)) {
    try {
      const json = unpack(await readBytes(file)).chosen.json;
      const d = detect(json);
      if (d.form !== "v4" && d.form !== "lorebook-v4") {
        failed = true;
        results.push({ file, form: d.form, diagnostics: [], error: `not a V4 file (it is ${d.form}); run ccedit upgrade first` });
        continue;
      }
      const diagnostics = validateDoc(json, d.kind);
      if (diagnostics.some((x) => x.severity === "error")) failed = true;
      results.push({ file, form: d.form, diagnostics });
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
      failed = true;
      results.push({ file, diagnostics: [], error: e.message });
    }
  }
  if (values.json) io.out(`${JSON.stringify(results, null, 2)}\n`);
  else {
    const lines = results.flatMap((r) =>
      r.error ? [`${r.file}: ${r.error}`]
      : r.diagnostics.length ? r.diagnostics.map((x) => `${r.file}: ${x.severity} ${x.path} ${x.message} [${x.rule}]`)
      : [`${r.file}: ok`],
    );
    io.out(`${lines.join("\n")}\n`);
  }
  return failed ? 1 : 0;
}
```

- [ ] **Step 7: Register the commands in `main.ts`**

Replace the body of `run` after the version/help checks with a command table:
```ts
import { inspect } from "./commands/inspect.ts";
import { validate } from "./commands/validate.ts";

const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate };
```
and in `run`, before the unknown-command error:
```ts
  const handler = COMMANDS[command];
  if (handler) {
    try {
      return await handler(argv.slice(1), io);
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        io.err(`${command}: no such file or directory: ${err.path ?? ""}\n`);
        return 1;
      }
      if (err.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" || err.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
        io.err(`${command}: ${err.message}\n`);
        return 1;
      }
      throw e;
    }
  }
```

- [ ] **Step 8: Test, typecheck, commit**

Run: `pnpm vitest run packages/cli/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/cli
git commit -m "Add ccedit inspect and validate"
```

---

### Task 14: CLI — `upgrade`, never overwriting originals

**Goal:** `ccedit upgrade <in…> -o <dir>` lifts every input to V4 and writes new files named `<base>.v4.<ext>`. Every output path, and the report path, is resolved and checked before anything is written. The run is refused outright if any output would be, replace, or write through to an input, and no flag turns this off.

**Files:**
- Create: `packages/cli/src/safety.ts`, `packages/cli/src/report.ts`, `packages/cli/src/commands/upgrade.ts`
- Modify: `packages/cli/src/main.ts` (register `upgrade`)
- Test: `packages/cli/test/safety.test.ts`, `packages/cli/test/upgrade.test.ts`

**Acceptance Criteria:**
- [ ] `-o` is required. `--target` other than `v4` and `--decisions` exit 1 with "not available yet". The inputs are never opened for writing
- [ ] `--guesses fail` (default) skips cards with judgements, lists them, and exits 2. `accept` writes them as lifted; `reject` writes them with every `alternatives[0]` applied
- [ ] Output names are `<base>.v4.json|png|charx`; `--format same` keeps the container (APNG → `.png`), and lorebooks are always JSON
- [ ] The run is refused, with exit 1 and nothing written, when: an output path is an input; an existing output is a symlink to an input or a hard link of one (even with `--force`); two inputs map to the same output; the `--report` path is an input; or an output exists and `--force` is not given
- [ ] `--force` replaces an earlier output by unlinking it first, so a symlinked earlier output's target is never written
- [ ] A `ReadError` or `WriteError` on one card is reported, the other cards are still written, and the exit code is 1
- [ ] Every test asserts that the inputs' sha256 and mtime are unchanged
- [ ] Outputs carry `extensions.ccedit.source` unless `--no-provenance`; `--report x.json|x.md` writes the report

**Verify:** `pnpm vitest run packages/cli/test` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/cli/test/safety.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { link, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { guardInputs, outputName, planOutputs, SafetyError, writeOutput } from "../src/safety.ts";
import { expectUnchanged, snapshot, workspace } from "./helpers.ts";

test("outputName", () => {
  expect(outputName("/a/b/kaylee.png", "v4", "png")).toBe("kaylee.v4.png");
  expect(outputName("x.card.json", "v4", "charx")).toBe("x.card.v4.charx");
});

describe("planOutputs refuses", () => {
  test("an input as output", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    await expect(planOutputs(g, [w.files.plain], true)).rejects.toThrow(SafetyError);
  });
  test("a symlink to an input, even with force", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const trap = join(w.root, "trap.v4.json");
    await symlink(w.files.plain, trap);
    await expect(planOutputs(g, [trap], true)).rejects.toThrow(/link to an input/);
  });
  test("a hard link of an input, even with force", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const trap = join(w.root, "hard.v4.json");
    await link(w.files.plain, trap);
    await expect(planOutputs(g, [trap], true)).rejects.toThrow(/is an input/);
  });
  test("duplicates and existing files without force", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "o.json");
    await expect(planOutputs(g, [out, out], false)).rejects.toThrow(/more than one/);
    await writeFile(out, "old");
    await expect(planOutputs(g, [out], false)).rejects.toThrow(/--force/);
    await expect(planOutputs(g, [out], true)).resolves.toHaveLength(1);
  });
});

test("writeOutput with force replaces a link, never its target", async () => {
  const w = await workspace();
  const before = await snapshot(Object.values(w.files));
  const g = await guardInputs(Object.values(w.files));
  const other = join(w.root, "other.txt");
  await writeFile(other, "keep me");
  const out = join(w.root, "x.v4.json");
  await symlink(other, out);
  const [planned] = await planOutputs(g, [out], true);
  await writeOutput(g, planned!, new TextEncoder().encode("new"));
  expect(await readFile(out, "utf8")).toBe("new");
  expect(await readFile(other, "utf8")).toBe("keep me");
  await expectUnchanged(before);
});
```

`packages/cli/test/upgrade.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { link, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, type JsonObject } from "@ccedit/core";
import { cli, expectUnchanged, snapshot, workspace } from "./helpers.ts";

const read = async (p: string) => JSON.parse(await readFile(p, "utf8")) as JsonObject;
const dataOf = (doc: JsonObject) => doc.data as JsonObject;

describe("upgrade", () => {
  test("default: judgements skip the card (exit 2)", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    const r = await cli("upgrade", w.inDir, "-o", w.outDir);
    expect(r.code).toBe(2);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4.png", "plain.v4.json"]);
    expect(r.out + r.err).toMatch(/adult\.json: skipped, 1 judgement/);
    await expectUnchanged(before);
  });

  test("accept and reject", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    expect((await cli("upgrade", w.files.adult, "-o", w.outDir, "--guesses", "accept")).code).toBe(0);
    const accepted = await read(join(w.outDir, "adult.v4.json"));
    expect(dataOf(accepted).rating).toBe("adult");
    expect((dataOf(accepted).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: "adult.json", form: "v3", converter: "0.1.0" } });
    expect((await cli("upgrade", w.files.adult, "-o", w.outDir, "--guesses", "reject", "--force")).code).toBe(0);
    expect("rating" in dataOf(await read(join(w.outDir, "adult.v4.json")))).toBe(false);
    await expectUnchanged(before);
  });

  test("outputs re-read as V4 with nothing left to change", async () => {
    const w = await workspace();
    await cli("upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    for (const name of await readdir(w.outDir)) {
      const again = liftFile(new Uint8Array(await readFile(join(w.outDir, name))), name);
      expect(again.report.form).toBe("v4");
      expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
    }
  });

  test("writing beside the inputs is allowed and leaves them alone", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    expect((await cli("upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept")).code).toBe(0);
    expect((await readdir(w.inDir)).sort()).toEqual(["adult.json", "adult.v4.json", "pic.png", "pic.v4.png", "plain.json", "plain.v4.json"]);
    await expectUnchanged(before);
  });

  test("a symlink trap refuses the whole run", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    await cli("upgrade", w.files.pic, "-o", w.outDir); // creates out/
    const trap = join(w.outDir, "plain.v4.json");
    await symlink(w.files.plain, trap);
    const r = await cli("upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept", "--force");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/refusing to run, nothing was written/);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4.png", "plain.v4.json"]);
    await expectUnchanged(before);
  });

  test("a hard-link trap refuses the whole run", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    await cli("upgrade", w.files.pic, "-o", w.outDir);
    await link(w.files.plain, join(w.outDir, "plain.v4.json"));
    const r = await cli("upgrade", w.files.plain, "-o", w.outDir, "--force");
    expect(r.code).toBe(1);
    await expectUnchanged(before);
  });

  test("existing outputs need --force", async () => {
    const w = await workspace();
    await cli("upgrade", w.files.plain, "-o", w.outDir);
    expect((await cli("upgrade", w.files.plain, "-o", w.outDir)).code).toBe(1);
    expect((await cli("upgrade", w.files.plain, "-o", w.outDir, "--force")).code).toBe(0);
  });

  test("report", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    expect((await cli("upgrade", w.files.plain, "-o", w.outDir, "--report", w.files.plain)).code).toBe(1);
    const report = join(w.outDir, "report.json");
    expect((await cli("upgrade", w.files.plain, "-o", w.outDir, "--report", report, "--force")).code).toBe(0);
    const parsed = await read(report);
    expect((parsed.items as JsonObject[])[0]).toMatchObject({ input: w.files.plain, status: "written", form: "v3" });
    const md = join(w.outDir, "report.md");
    await cli("upgrade", w.files.plain, "-o", w.outDir, "--report", md, "--force");
    expect(await readFile(md, "utf8")).toContain("| kind | step | path | message |");
    await expectUnchanged(before);
  });

  test("not yet available options", async () => {
    const w = await workspace();
    expect((await cli("upgrade", w.files.plain, "-o", w.outDir, "--target", "v31")).err).toMatch(/not available yet/);
    expect((await cli("upgrade", w.files.plain, "-o", w.outDir, "--decisions", "d.json")).err).toMatch(/not available yet/);
    expect((await cli("upgrade", w.files.plain)).code).toBe(1);
  });

  test("one bad file doesn't stop the rest", async () => {
    const w = await workspace();
    const bad = join(w.inDir, "bad.json");
    await writeFile(bad, "{nope");
    const r = await cli("upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(1);
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.json", "pic.v4.png", "plain.v4.json"]);
  });

  test("--format json for a picture; --no-provenance", async () => {
    const w = await workspace();
    expect((await cli("upgrade", w.files.pic, "-o", w.outDir, "--format", "json", "--no-provenance")).code).toBe(0);
    const doc = await read(join(w.outDir, "pic.v4.json"));
    expect((dataOf(doc).extensions as JsonObject).ccedit).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/cli/test`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement `safety.ts`**

```ts
import type { Stats } from "node:fs";
import { lstat, mkdir, realpath, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";

/** Spec goal 8: no output may be, replace or write through to an input. */
export class SafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafetyError";
  }
}

interface Identity {
  dev: number;
  ino: number;
  real: string;
  path: string;
}

export interface Guard {
  inputs: readonly Identity[];
}

export async function guardInputs(inputs: readonly string[]): Promise<Guard> {
  return {
    inputs: await Promise.all(inputs.map(async (path) => {
      const s = await stat(path);
      return { dev: s.dev, ino: s.ino, real: await realpath(path), path };
    })),
  };
}

const sameFile = (g: Guard, s: Stats | undefined) => (s ? g.inputs.find((i) => i.dev === s.dev && i.ino === s.ino) : undefined);

export const outputName = (input: string, target: string, ext: string): string =>
  `${basename(input, extname(input))}.${target}.${ext}`;

/** Resolve every output path and check it against the inputs. Nothing is written except missing directories.
 * Throws SafetyError listing every problem. */
export async function planOutputs(guard: Guard, paths: readonly string[], force: boolean): Promise<string[]> {
  const problems: string[] = [];
  const planned: string[] = [];
  const seen = new Set<string>();
  for (const p of paths) {
    const dir = resolve(dirname(p));
    await mkdir(dir, { recursive: true });
    const full = join(await realpath(dir), basename(p));
    planned.push(full);
    if (seen.has(full)) problems.push(`${full}: more than one output would be written here`);
    seen.add(full);
    const asInput = guard.inputs.find((i) => i.real === full);
    if (asInput) {
      problems.push(`${full}: is an input (${asInput.path})`);
      continue;
    }
    const entry = await lstat(full).catch(() => undefined);
    if (!entry) continue;
    if (entry.isSymbolicLink()) {
      const target = await realpath(full).catch(() => undefined);
      const hit = guard.inputs.find((i) => i.real === target) ?? sameFile(guard, await stat(full).catch(() => undefined));
      if (hit) {
        problems.push(`${full}: is a link to an input (${hit.path})`);
        continue;
      }
    }
    const hard = sameFile(guard, entry);
    if (hard) {
      problems.push(`${full}: is an input (${hard.path}, the same file under another name)`);
      continue;
    }
    if (!force) problems.push(`${full}: exists (use --force to replace an earlier output)`);
  }
  if (problems.length) throw new SafetyError(problems.join("\n"));
  return planned;
}

/** Write a new file at a planned path. An earlier output there (allowed only with --force) is unlinked first, so
 * a link is replaced and its target never written. */
export async function writeOutput(guard: Guard, full: string, bytes: Uint8Array): Promise<void> {
  const entry = await lstat(full).catch(() => undefined);
  if (entry) {
    const target = await stat(full).catch(() => undefined);
    const hit = sameFile(guard, entry) ?? (entry.isSymbolicLink() ? sameFile(guard, target) : undefined);
    if (hit) throw new SafetyError(`${full}: is an input (${hit.path})`);
    await unlink(full);
  }
  await writeFile(full, bytes, { flag: "wx" });
}
```

- [ ] **Step 4: Implement `report.ts`**

```ts
import { CORE_VERSION, type Change, type Diagnostic, type SourceForm } from "@ccedit/core";

export interface ReportItem {
  input: string;
  status: "written" | "skipped" | "failed";
  output?: string;
  error?: string;
  form?: SourceForm;
  changes: Change[];
  diagnostics: Diagnostic[];
}

export function reportJson(items: readonly ReportItem[]): string {
  return `${JSON.stringify({ tool: "ccedit", version: CORE_VERSION, items }, null, 2)}\n`;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function reportMarkdown(items: readonly ReportItem[]): string {
  const parts = [`# ccedit upgrade report\n\nccedit ${CORE_VERSION}\n`];
  for (const item of items) {
    parts.push(`## ${item.input}\n`);
    parts.push(`- status: ${item.status}${item.output ? ` → ${item.output}` : ""}${item.error ? ` (${item.error})` : ""}`);
    if (item.form) parts.push(`- source form: ${item.form}`);
    parts.push("");
    if (item.changes.length) {
      parts.push("| kind | step | path | message |", "|---|---|---|---|");
      for (const c of item.changes) parts.push(`| ${c.kind} | ${c.step} | ${cell(c.path)} | ${cell(c.message)} |`);
      parts.push("");
    }
    for (const d of item.diagnostics) parts.push(`- ${d.severity} ${d.path}: ${d.message} [${d.rule}]`);
    if (item.diagnostics.length) parts.push("");
  }
  return `${parts.join("\n")}\n`;
}
```

- [ ] **Step 5: Implement `commands/upgrade.ts`**

```ts
import { basename, extname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  applyGuesses, CORE_VERSION, liftFile, ReadError, validate, writeV4, WriteError,
  type JsonObject, type LiftedFile, type OutputFormat,
} from "@ccedit/core";
import type { Io } from "../io.ts";
import { expandInputs, readBytes } from "../inputs.ts";
import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
import { guardInputs, outputName, planOutputs, SafetyError, writeOutput } from "../safety.ts";

const HELP = `ccedit upgrade <file|dir>… -o <dir> [options]

Converts cards to Card V4 and writes them as new files named <name>.v4.<ext>. The input files are never
written, replaced, renamed or deleted.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder)
  --target v4                      what to write (v4+v31 and v31 are not available yet)
  --format same|json|png|charx     container to write (default same; lorebooks are always json)
  --guesses fail|accept|reject     cards with judgement changes: skip them (default), keep the readings, or undo them
  --report <file.json|file.md>     write the upgrade report
  --no-provenance                  leave out extensions.ccedit.source
  -r, --recursive                  read directories recursively
  --force                          replace earlier outputs (never inputs)
`;

const EXT: Record<OutputFormat, string> = { json: "json", png: "png", charx: "charx" };

interface Item extends ReportItem {
  lifted?: LiftedFile;
  doc?: JsonObject;
  format?: OutputFormat;
}

function chooseFormat(wanted: string, lifted: LiftedFile): OutputFormat {
  if (lifted.kind === "lorebook") return "json";
  if (wanted !== "same") return wanted as OutputFormat;
  return lifted.source.container === "json" ? "json" : lifted.source.container === "charx" ? "charx" : "png";
}

export async function upgrade(args: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      target: { type: "string", default: "v4" },
      format: { type: "string", default: "same" },
      guesses: { type: "string", default: "fail" },
      report: { type: "string" },
      decisions: { type: "string" },
      "no-provenance": { type: "boolean" },
      recursive: { type: "boolean", short: "r" },
      force: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    io.out(HELP);
    return 0;
  }
  const fail = (m: string) => (io.err(`upgrade: ${m}\n`), 1);
  if (!positionals.length) return fail("give at least one file or directory");
  if (!values.out) return fail("-o <dir> is required");
  if (values.target !== "v4") return fail(`--target ${values.target} is not available yet; this version writes v4`);
  if (values.decisions !== undefined) return fail("--decisions is not available yet");
  if (!["same", "json", "png", "charx"].includes(values.format)) return fail(`--format ${values.format} is not one of same, json, png, charx`);
  if (!["fail", "accept", "reject"].includes(values.guesses)) return fail(`--guesses ${values.guesses} is not one of fail, accept, reject`);
  if (values.report && ![".json", ".md"].includes(extname(values.report))) return fail("--report must end in .json or .md");

  const files = await expandInputs(positionals, values.recursive ?? false);
  const guard = await guardInputs(files);

  // 1. Lift every input (reading only).
  const items: Item[] = [];
  for (const file of files) {
    try {
      const lifted = liftFile(await readBytes(file), basename(file));
      const judgements = lifted.report.changes.filter((c) => c.kind === "judgement");
      const base = { input: file, form: lifted.report.form, changes: lifted.report.changes, diagnostics: [], lifted };
      if (judgements.length && values.guesses === "fail") {
        items.push({ ...base, status: "skipped" });
        continue;
      }
      const doc = applyGuesses(lifted.doc, lifted.report, values.guesses === "reject" ? "reject" : "accept");
      items.push({ ...base, status: "written", doc, format: chooseFormat(values.format, lifted) });
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
      items.push({ input: file, status: "failed", error: e.message, changes: [], diagnostics: [] });
    }
  }

  // 2. Check every output before writing any.
  const ready = items.filter((i) => i.status === "written");
  const targets = ready.map((i) => join(values.out!, outputName(i.input, "v4", EXT[i.format!])));
  if (values.report) targets.push(values.report);
  let planned: string[];
  try {
    planned = await planOutputs(guard, targets, values.force ?? false);
  } catch (e) {
    if (e instanceof SafetyError) return fail(`refusing to run, nothing was written:\n${e.message}`);
    throw e;
  }

  // 3. Write.
  for (const [n, item] of ready.entries()) {
    const lifted = item.lifted!;
    try {
      const provenance = values["no-provenance"] ? {} : {
        provenance: { sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form, converter: CORE_VERSION },
      };
      const written = writeV4(item.doc!, lifted.binaries, item.format!, provenance);
      await writeOutput(guard, planned[n]!, written.bytes);
      item.output = planned[n]!;
      item.changes = [...item.changes, ...written.changes];
      item.diagnostics = validate(written.doc, lifted.kind);
    } catch (e) {
      if (!(e instanceof WriteError) && !(e instanceof SafetyError)) throw e;
      item.status = "failed";
      item.error = e.message;
    }
  }

  // 4. Report and summary.
  const plain: ReportItem[] = items.map(({ lifted: _l, doc: _d, format: _f, ...rest }) => rest);
  if (values.report) {
    const text = values.report.endsWith(".md") ? reportMarkdown(plain) : reportJson(plain);
    await writeOutput(guard, planned.at(-1)!, new TextEncoder().encode(text));
  }
  const lines: string[] = [];
  for (const item of items) {
    const judgements = item.changes.filter((c) => c.kind === "judgement");
    if (item.status === "written") {
      lines.push(`${item.input} → ${item.output} (${item.changes.length} changes${judgements.length ? `, ${judgements.length} judgements ${values.guesses === "reject" ? "undone" : "kept"}` : ""})`);
      for (const d of item.diagnostics) lines.push(`  ${d.severity} ${d.path} ${d.message} [${d.rule}]`);
    } else if (item.status === "skipped") {
      lines.push(`${item.input}: skipped, ${judgements.length} judgement${judgements.length === 1 ? "" : "s"} need review (use --guesses accept or reject):`);
      for (const j of judgements) lines.push(`  ${j.path}: ${j.message}`);
    } else lines.push(`${item.input}: failed: ${item.error}`);
  }
  io.out(`${lines.join("\n")}\n`);
  const failed = items.some((i) => i.status === "failed" || i.diagnostics.some((d) => d.severity === "error"));
  return failed ? 1 : items.some((i) => i.status === "skipped") ? 2 : 0;
}
```

- [ ] **Step 6: Register `upgrade`**

In `main.ts`, import it and add it to `COMMANDS`:
```ts
import { upgrade } from "./commands/upgrade.ts";
const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade };
```

- [ ] **Step 7: Test, typecheck, commit**

Run: `pnpm vitest run packages/cli/test && pnpm typecheck`
Expected: PASS

```bash
git add packages/cli
git commit -m "Add ccedit upgrade with pre-write checks that never touch the originals"
```

---

### Task 15: README and end-to-end verification

**Goal:** Document the CLI and the maintenance scripts, then verify the whole phase from a clean build: typecheck, all tests, golden regeneration without diff, and the built binary upgrading the corpus without touching it.

**Files:**
- Create: `README.md`

**Acceptance Criteria:**
- [ ] `README.md` covers: what the tool does, the never-overwrite rule, install/build, `inspect`/`validate`/`upgrade` with their options and exit codes (0 ok, 1 error, 2 judgements skipped), what judgements are, `pnpm golden` and `pnpm vendor-schemas`, and what phases 2 and 3 add
- [ ] `rm -rf packages/*/dist && pnpm build && pnpm typecheck && pnpm test` passes
- [ ] `pnpm golden && pnpm vendor-schemas && git diff --exit-code` shows no change
- [ ] The built CLI upgrades `fixtures/golden/inputs` into a temp dir with `--guesses accept` (exit 0), `ccedit validate` of that dir exits 0, and `git status --porcelain fixtures` is empty afterwards

**Verify:** the commands in Step 2 → each as stated

**Steps:**

- [ ] **Step 1: Write `README.md`**

````markdown
# ccedit: character card editor and upgrader

Reads character cards in every form in use (V1, V2, V3, V3 with 3.1's keys, V4; JSON, PNG/APNG, CHARX), upgrades
them to Card V4 with a report of every change, validates them, and writes V4 JSON, PNG or CHARX.

**Your original files are never changed.** Every output is a new file named `<name>.v4.<ext>`. Before writing
anything, ccedit checks every output path and refuses the whole run if one would be, replace, or write through a
link to an input. No option turns this off.

Phase 1 is the core library and the command line. The browser editor is phase 2.

## Build

Needs Node 26 and pnpm 10.

```sh
pnpm install
pnpm build
node packages/cli/dist/main.js --help
```

## Commands

```sh
ccedit inspect <file|dir>… [--json] [-r]
ccedit validate <file|dir>… [--json] [-r]
ccedit upgrade <file|dir>… -o <dir> [--format same|json|png|charx] [--guesses fail|accept|reject]
               [--report out.json|out.md] [--no-provenance] [-r] [--force]
```

- **inspect** shows each file's container, the card payloads inside (and which one is read), its form, and how
  many changes an upgrade would make.
- **validate** checks V4 files, as they are, against the Card V4 schema and the lint rules.
- **upgrade** writes V4 files. `--force` replaces earlier *outputs*; it never applies to inputs.

Exit codes: `0` success; `1` an error (unreadable file, a failed write, a schema error, or a refused run); `2`
(upgrade only) one or more cards were skipped because they need review.

### Changes and judgements

Every change an upgrade makes is recorded with its kind:

- **mechanical:** the specification gives one right answer (for example `x-risu-asset` → `inline`);
- **judgement:** the converter read something one of several ways (the `nsfw` tag as `rating: "adult"`,
  SillyTavern's own lorebook settings, RisuAI scripts). By default `upgrade` skips such cards. Use
  `--guesses accept` to keep the readings, or `--guesses reject` to undo them;
- **loss:** something that can't be carried. It is kept under `extensions.ccedit.original` in the output;
- **info:** anything else worth knowing.

Each output records where it came from in `extensions.ccedit.source` (the original's sha256, file name, form and
converter version), unless you pass `--no-provenance`.

## Maintenance

- `pnpm golden` regenerates `fixtures/golden/expected/` by running `companion/card_v4.py` from `../chatbot` over
  `fixtures/golden/inputs/`. The TS converter must match it (`packages/core/test/golden.test.ts`). Nothing in
  chatbot is written.
- `pnpm vendor-schemas` copies the V4 JSON Schemas from `../chatbot` into `schemas/` and regenerates
  `packages/core/src/validate/schemas.generated.ts`.

## Specs

- Design: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
- Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
````

- [ ] **Step 2: Verify from clean**

Run:
```bash
rm -rf packages/*/dist && pnpm build && pnpm typecheck && pnpm test
pnpm golden && pnpm vendor-schemas && git diff --exit-code
OUT=$(mktemp -d) && node packages/cli/dist/main.js upgrade fixtures/golden/inputs -o "$OUT" --guesses accept; echo "upgrade exit $?"
node packages/cli/dist/main.js validate "$OUT"; echo "validate exit $?"
git status --porcelain fixtures
```
Expected: every test passes; `git diff` is empty; `upgrade exit 0`; every line of validate is `…: ok` and `validate exit 0`; `git status --porcelain fixtures` prints nothing.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "Document the ccedit CLI and maintenance scripts"
```
