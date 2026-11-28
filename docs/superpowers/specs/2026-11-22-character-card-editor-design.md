# Character Card Editor: design

**Date:** 2026-11-22
**Status:** design approved in conversation 2026-11-22; awaiting review of this written spec.

**Format reference:** `specs/v4/SPEC.md` in `../character-card-specs` (a first draft; "§" below refers to its
sections), with `specs/v4/CHANGES.md` (the V3 → V4 delta) and `specs/v3.1/SPEC.md`. JSON Schemas:
`schemas/v4/card.schema.json` and `lorebook.schema.json` there. (Until 2026-11-24 these were read from
`../chatbot/docs/reference/character-card-spec-v3/`; the sections are numbered the same.)

**Prior art:** [zer0thgear/character-card-editor](https://github.com/zer0thgear/character-card-editor), a React
single-page app that loads PNG or JSON, edits fields, greetings and the lorebook, and saves V3 with V2 data
backfilled. It has no validation, no record of what a conversion changed, and no batch mode. This project is aimed at
**upgrading and repairing older cards** to current specs, V4 first.

## 1. Goals

1. **Read every card in use:** V1, V2, V3, V3 with 3.1's keys, V2-labelled cards that carry 3.1's keys (§13.1), and
   V4. Containers: JSON, PNG and APNG (`tEXt` chunks `chara`, `ccv3`, `ccv4`), and CHARX (`card.json`, `card_v4.json`).
   Also standalone lorebook files (`lorebook_v3`, `lorebook_v4`, and the bare V2 `character_book` shape).
2. **Upgrade to V4 transparently.** Every change the upgrade makes is recorded. Changes the converter had to guess
   at are reviewed by the user before export (§2.6: "when a reading was a guess, keep the original or tell the user").
3. **Edit V4 cards fully,** including the parts V4 adds: decorators, scripts, variables, locales with fingerprints,
   and per-asset details.
4. **Write three targets:** V4; V4 with a V3.1 companion card; pure V3.1.
5. **Validate and lint** against the V4 schemas and the rules of SPEC_V4. The web app and the CLI report exactly the
   same diagnostics.
6. **Batch:** upgrade a folder of cards from the CLI, and reuse decisions made in the web app.
7. **Private:** the web app makes no network calls with card data. Cards stay on the machine.
8. **Originals are never overwritten.** Neither the CLI nor the web app ever writes to, replaces, renames or deletes a
   file it read a card from. Every output is a new file. Whatever a conversion misses, or gets wrong, can then be
   recovered from the original by another application or by a later revision of this editor.

### Non-goals

- Running a chat, building prompts, or evaluating lorebook activation. The editor never needs to decide whether an
  entry matches.
- Writing V2 or V1 cards, or V2 backfill (`chara` chunk). V4 forbids it (CHANGES_V4 §2), and V3.1 output follows
  CHANGES_V4 §12: "V2's fields are not brought back."
- Accounts, cloud sync, card hosting or a card browser.
- Executing code-running scripts (trigger scripts, Lua, STscript). They are kept untouched in `extensions`.
- An accurate tokenizer. Lengths are an estimate and are labelled as such.

## 2. Technology

| Concern | Choice |
|---|---|
| Runtime | Node.js current LTS (engines field pinned to it) |
| Language | TypeScript 7+ (native compiler) for type-checking, `strict`, ESM only |
| Repo | pnpm workspace monorepo |
| Web build | Vite |
| UI | React 19, Radix primitives (headless), plain CSS with custom properties (light/dark) |
| Text editor | CodeMirror 6 (decorator and macro language, lint gutter, autocomplete) |
| Storage (web) | IndexedDB via `idb` |
| Zip | `fflate` (CHARX read and write; batch export zip) |
| Schema validation | Ajv (draft 2020-12), compiled from the V4 schemas |
| Tests | Vitest, fast-check (property tests), Playwright (web smoke) |
| Hosting | static build for any static host, plus one offline `ccedit.html` that opens from `file://` |

Bundlers strip types and `tsc` type-checks. Nothing in the web bundle depends on TypeScript emitting the JavaScript; the CLI and the core ship tsc-emitted JavaScript.

## 3. Repository layout

```
packages/core/          pure TypeScript; no DOM, no Node APIs; runs in browser, Worker and Node
  src/                  json.ts, patch.ts, model.ts, recorder.ts, text.ts, decorators.ts, errors.ts, detect.ts, assets.ts
  src/container/        png.ts (tEXt read/write, APNG-safe), unpack.ts (JSON, PNG/APNG, CHARX)
  src/lift/             lift.ts runs the steps in order (§5); card.ts, book.ts, entry.ts, pov.ts, appendix-f-*.ts; file.ts
  src/validate/         schema.ts (Ajv), lint.ts (RULES), rules/<rule-id>.ts (one file per lint rule), index.ts
  src/down/             down.ts (v4AsV3, §7.2), appendix-f.ts
  src/write/            write.ts: serialize to each container (writeV4, writeCard with targets)
packages/cli/           Node bin `ccedit`, imports only @ccedit/core
apps/web/               React app, imports only @ccedit/core
fixtures/
  golden/               input / expected-output pairs generated from chatbot (§10.1)
  containers/           sample PNG, APNG, CHARX, JSON files
schemas/                vendored copy of the V4 schemas, with SOURCE.md naming the character-card-specs commit
docs/superpowers/specs/ this document and its successors
```

The core is the single place where card knowledge lives. The CLI and the web app hold no conversion or validation
logic of their own.

## 4. Data model

### 4.1 The working form

The editor works on **one in-memory form: the V4 card** (`CardV4`, typed to match `card.schema.json`). Every
input is lifted to V4 on load. Every output is serialized from V4. No UI code handles a V2 or V3 shape.

Unknown fields at any depth, and all of `extensions`, are carried as opaque JSON values and written back unchanged
(§3.4, §3.5).

### 4.2 A stored card

**Cards rest as V4.** Lifting happens once, at import. From then on the stored record *is* a V4 card, and the
editor, autosave, validation and export work on it directly. Nothing re-derives the card from the source file during
editing.

```ts
interface StoredCard {
  original: OriginalRecord;         // the imported file, kept for the card's whole life in the workspace
  card: CardV4;                     // the card: a valid V4 card object, exactly what a V4 JSON export would write
  binaries: {                       // what a card object can't hold but PNG/CHARX export needs
    image?: Uint8Array;             // source PNG/APNG with all card chunks stripped (image data untouched)
    assets: Record<string, Uint8Array>; // embedded asset files by embeded:// path
  };
  upgrade?: UpgradeSidecar;         // present only while the import still has something to say
}

interface OriginalRecord {
  fileName: string;
  sha256: string;                   // of bytes
  bytes: Uint8Array;                // exactly as imported; never modified, never dropped while the card exists
  container: 'json' | 'png' | 'apng' | 'charx';
  form: SourceForm;                 // 'v1' | 'v2' | 'v3' | 'v3+3.1' | 'v2-labelled+3.1' | 'v4'
  specVersion: [number, number] | null;
  payloads: PayloadSummary[];       // every card payload found and its location (chunk name / zip path)
  converter: string;                // @ccedit/core version that lifted it (not the export provenance's converter, §4.3)
}

interface UpgradeSidecar {
  report: UpgradeReport;            // changes made by lift
  pending: ChangeId[];              // judgements not yet decided
  decisions: Record<ChangeId, Decision>; // kept for "export decisions" (§10.1)
}
```

- **Decisions write into the card.** Accepting a judgement leaves the card as it is (the provisional value is
  already there). Rejecting or editing applies the candidate's JSON Patch to `card` and records the decision. There
  is no overlay to merge at read time.
- **The sidecar shrinks to nothing.** When no judgements are pending, the user can choose "finish review", which
  drops the report (after offering "export decisions") and leaves a plain V4 card plus its binaries and original. A
  card imported as V4 with no changes never gets a sidecar.
- **The original stays.** `original.bytes` is kept for as long as the card is in the workspace, and is part of the
  workspace backup (§9.1). From it the user can download the original file unchanged, reset the card (lift again,
  discarding edits), or, when `converter` is older than the running editor, **re-upgrade**: lift the original with
  the current converter and show how the result differs from the stored card, field by field, so the user can take
  over what the new revision does better without losing their edits.
- **Provenance in exports.** Every exported card carries `extensions.ccedit.source`: `{ sha256, fileName, form,
  converter }` of the original, so a converted card can always be traced to the file it came from. Its `converter` is
  the @ccedit/core version that wrote the output (the running core, the same in the editor and the CLI); the version
  that lifted the original stays in the stored original's `converter` (line 118) for the re-upgrade check. The export
  dialog and `--no-provenance` can leave it out.
- **Undo/redo** history is session memory, not part of the stored record.
- The CLI uses the same lift result transiently (`card` + `binaries` + report) and stores nothing.

### 4.3 Change records

```ts
type ChangeKind = 'mechanical' | 'judgement' | 'loss' | 'info';

interface Change {
  id: ChangeId;                 // stable within a report
  step: LiftStepName;           // e.g. 'lorebook.secondary-keys'
  kind: ChangeKind;
  path: string;                 // JSON Pointer into the V4 card (or into the source for losses)
  before: unknown;              // value in the source form
  after: unknown;               // value applied
  specRef: string;              // e.g. '§13.4'
  message: string;              // one human sentence
  alternatives?: Candidate[];   // for judgements: what Reject applies; [0] is the default reject
}
interface Candidate { label: string; apply: JsonPatch; }
type Decision = { choice: 'accept' } | { choice: 'reject'; candidate: number } | { choice: 'edit'; patch: JsonPatch };
```

- **mechanical:** required by §13 with a single correct result (for example `x-risu-asset` → `inline`, a missing
  `enabled` → `true`). Applied, listed, and needs no decision.
- **judgement:** the converter chose among readings (for example SillyTavern `selectiveLogic` or a numeric
  `position` from Appendix F, `nsfw` tag → `rating: "adult"`, point-of-view tags → `user_pov`). Applied
  provisionally. **Reject** applies `alternatives[0]`: the result without the guess, which is the value from before
  the step for §13's own readings (the source data, such as the `nsfw` tag, stays on the card), or the plain §13
  result for an Appendix F reading. No two judgements patch overlapping paths, so they can be accepted or rejected
  in any order.
- **loss:** source data that cannot be carried (for example `secondary_keys` with `selective: false`, which V3
  ignores, §13.4). Listed with the original value, and also kept under `extensions.ccedit.original`, unless the user
  removes it there. On the card, the keys of `extensions.ccedit.original` are JSON Pointers from the root of the
  source file (`/data/name`, or `/name` for a top-level field); in a lorebook or an entry they are relative to that
  source lorebook or entry.
- **info:** anything else worth knowing (stale `chara` chunk ignored, `null` dropped).

`extensions.ccedit` is this editor's own namespace (§3.5). It is written only when there is something to keep, and
the user can clear it from the Meta tab.

### 4.4 Diagnostics

```ts
interface Diagnostic {
  rule: string;                 // 'schema' or a lint rule id
  severity: 'error' | 'warning' | 'info';
  path: string;                 // JSON Pointer; for content text, also a character range
  range?: [number, number];
  specRef?: string;
  message: string;
  fix?: { label: string; patch: (card: CardV4) => JsonPatch };
}
```

## 5. Reading and lifting

```
bytes ─► unpack ─► detect ─► lift ─► CardV4 + UpgradeReport
```

### 5.1 unpack

- **PNG/APNG:** walk the chunks, verify CRCs, collect `tEXt` chunks named `chara`, `ccv3` and `ccv4` (base64 UTF-8
  JSON). Also collect `chara-ext-asset_:{path}` chunks (V3 assets stored in PNG, referenced as `__asset:{path}`, §4.2). APNG frame chunks are left alone.
- **CHARX:** unzip, read `card_v4.json` and `card.json`, and index the asset files under their `embeded://` paths
  (V3's spelling is kept).
- **JSON:** a card object, a V2/V3/V4 lorebook file, or a bare `character_book`.
- **Choice of payload:** `ccv4` / `card_v4.json` wins whenever present, and the other payloads are recorded only
  (§4.2, §4.3). Without one, `ccv3` wins over `chara`. A disagreeing lower payload produces an *info* change
  ("file also holds an older card that differs; it was ignored").
- Failures raise a typed `ReadError` (`'bad-crc' | 'bad-zip' | 'bad-json' | 'no-card' | 'bad-base64'`) carrying the
  file name. The bytes are kept.

### 5.2 detect

- `spec` value, `spec_version` compared as two whole numbers (§3.2; an unsplittable value is read as `x.0` of its
  major version and noted).
- 3.1 keys are found by their presence, whatever `spec_version` and `spec` say (§13.1, CHANGES_V4 §11).
- A V1 card is recognised by the top-level V1 fields with no `spec`.

### 5.3 lift steps

Each step is a pure function `(card, ctx) → { card, changes }`. Steps run in this order and are ported from
`v3_as_v4` / `v4_entry` in `../chatbot/companion/card_v4.py` (the spec-only layer; Annwyl's wrappers `as_v31` and
`from_v31` are not ported).

| # | Step | What it does | §  | Kind |
|---|---|---|---|---|
| 1 | `v1-to-v2` | wrap V1 fields into `data`, default V2 fields | App. D | mechanical |
| 2 | `nulls-and-types` | drop `null`; read wrong-typed values as absent | 2.3 | info for `null`; loss for a wrong-typed value (kept under `extensions.ccedit.original`) |
| 3 | `defaults` | give every required field its stated default | 2.3, 5 | mechanical |
| 4 | `v31-keys` | move 3.1 keys from `extensions` to fields (CHANGES_V4 §3.2); `talkativeness` string → number | 13.2 | mechanical; judgement if a string doesn't parse |
| 5 | `tags-rating` | `nsfw` tag → `rating: "adult"` when no rating is set | 13.3 | judgement |
| 6 | `tags-pov` | point-of-view tags → `user_pov.genders`, compared with an existing key | 13.3 | judgement |
| 7 | `risu-license` | `extensions.risuai.license` → `license` when none | App. F | judgement |
| 8 | `notes-multilingual` | `creator_notes_multilingual` → locales (on a card with none), primary-subtag rule | 13.2 | mechanical |
| 9 | `placeholders` | `<BOT>`, `<CHAR>`, `<USER>` (any case) → `{{char}}`, `{{user}}` in every text field, greeting and entry | 13.2 | mechanical |
| 10 | `lorebook.ids` | assign missing or duplicate entry `id`s | 8.2, 13.4 | mechanical |
| 11 | `lorebook.defaults` | `use_regex` false, `enabled` true, `insertion_order` 0 | 8.2 | mechanical |
| 12 | `lorebook.entries` | an entry's conversion exactly as spec §13.4 steps 2–9 say (character-card-specs `specs/v4/SPEC.md`, in its order; not restated here), with its spec losses | 13.4 | mechanical for the spec's steps; judgement for the readings beyond them (`docs/BEYOND-SPEC.md`) |
| 13 | `assets` | `x-risu-asset` → `inline`; `asset_info` → `lang`/`variant_of`; PNG-chunk assets stored as embedded assets | 7.3, 7.6, 4.2 | mechanical |
| 14 | `scripts` | ST `extensions.regex_scripts` and Risu `customScripts` → `scripts` where they fit (App. F); the rest stays where it was | 11 | judgement |
| 15 | `variables` | Risu `defaultVariables` → `variables` | 12 | mechanical |
| 16 | `label` | `spec: "chara_card_v4"`, `spec_version: "4.0"` | 3.1 | mechanical |

Step 18 never runs a pattern. Patterns are only compiled (§9.3 of this document).

When the source is already V4, only steps 2, 3, 10 and 11 run (reader duties, CHANGES_V4 §14). A V4 card that carries
removed forms (§3.4) also runs the step that converts them, with an *info* change saying the card was malformed.

## 6. Editing

### 6.1 Decorators

`core/decorators` parses the leading `@@` run of `content` (§9.1) into an ordered list:

```ts
type DecoratorLine =
  | { kind: 'known'; name: KnownDecorator; args: string[]; fallbacks: DecoratorLine[]; raw: string }
  | { kind: 'unknown'; name: string; args: string[]; fallbacks: DecoratorLine[]; raw: string };
```

- A known-decorator table holds every decorator of §9.3: its name, argument shape (none, int, list, enum), allowed
  values and the order rule for placement and forcing decorators.
- `serialize(lines, body)` writes the run back. A line the user didn't touch keeps its `raw` text byte-for-byte. Only
  edited lines are re-emitted in canonical form, so opening and saving an entry never rewrites it.
- List values use the §9.1 escapes (`\,`, `\\`).

**Web controls** for an entry: position, depth / instruct depth / reverse forms (with the §9.3 order), role, a list
of `@@additional_keys` conditions (each line is its own condition), `@@exclude_keys` / `@@exclude_keys_all`,
probability, recursion (`@@recursive` / `@@unrecursive` / `@@no_recursive_search`), word matching, and the forcing
decorators (`@@activate`, `@@dont_activate`, and the after-match pair). Unknown and rarely used decorators appear as
editable raw lines below the form. The CodeMirror view of `content` is one toggle away. Both views edit the same
`DecoratorLine[]` and stay in sync.

### 6.2 Locales and fingerprints

`fingerprint(text)` follows §6.5 and is ported from `card_v4.py`. For every locale field and translated entry, the
editor computes whether `base_hash` / `meta.base_hashes` still match the base text. A mismatch is a
`stale-translation` warning. "Mark as up to date" re-hashes after the user has checked the translation.

### 6.3 Everything else

Fields, greetings, assets, scripts and variables are plain structured forms over `CardV4`. Every edit is a JSON
Patch, which is what undo/redo, autosave and decision replay are built on.

## 7. Writing

### 7.1 V4

- `spec: "chara_card_v4"`, `spec_version: "4.0"`, every required field, no `null`, no removed form, no legacy asset
  type, every entry with an `id` (CHANGES_V4 §14, "To write").
- **JSON:** the card object, 2-space indented.
- **PNG/APNG:** the original image chunks, with every existing `chara` / `ccv3` / `ccv4` / `chara-ext-asset_:*` chunk
  removed and one `ccv4` `tEXt` chunk inserted before `IEND`. Image data is never re-encoded. A card with no source
  image uses the `main` icon asset, or the user picks a PNG.
- **CHARX:** `card_v4.json` plus the asset files. Any `card.json` from the source is removed unless the companion is
  chosen.

### 7.2 V3.1 (down-conversion)

Ported from `v4_as_v3` / `entry_as_v3`, following CHANGES_V4 §12:

- V4 fields with a 3.1 key go back to `extensions`. `rating: "adult"` also adds the `nsfw` tag, `user_pov` adds the
  point-of-view tags, `inline` → `x-risu-asset`, and asset `lang` / `variant_of` → `extensions.asset_info`.
- Fields with no place in V3 (`content_warnings`, `characters_adult`, `appearance`, `picture_prompt`, `voice`, asset
  `alt`/`rating`/`credit`/`license`, lorebook `localizations`, a locale's `additional_keys`) are kept under
  `extensions.ccedit.v4` by default. Per export, the user can drop them instead.
- Fingerprints are dropped. `scripts` are written in SillyTavern and/or RisuAI form where they fit (App. F),
  `variables` as Risu `defaultVariables`.
- Decorators stay as they are. `position`, `secondary_keys` and `selective` are **not** restored.
- `spec_version` is `"3.1"` when a 3.1 key or `{{lang}}` is present, and `"3.0"` otherwise (CHANGES_V4 §12).
- The down-conversion produces its own `Change[]` (kinds *loss* and *info*). It is shown in the export dialog before
  writing and included in the CLI report.
- Containers: JSON; PNG with a `ccv3` chunk only; CHARX with `card.json` only.

### 7.3 V4 with a V3.1 companion

Both of the above in one file: PNG with `ccv4` and `ccv3` chunks, or CHARX with `card_v4.json` and `card.json`. The
companion is **regenerated from the current V4 card on every write** and never copied from the source, so the two
can't disagree (§4.2). JSON has no companion form; the option is disabled for JSON.

### 7.4 Invariants (tested)

- `lift(writeV4(card))` deep-equals `card` and produces no changes other than *info*.
- Every unknown key in the input appears in the V4 output.
- `validate(writeV4(card))` has no schema errors for any card produced by `lift`.

## 8. Validation and lint

Validation runs on the V4 card after every change (debounced 300 ms in the web app, in a Worker).

- **Schema:** Ajv compiled from the vendored schemas. Errors are mapped to `Diagnostic` with the failing JSON Pointer.
- **Lint rules** (each its own module, `(card) → Diagnostic[]`, with an optional quick fix):

| Rule | Severity | § | Fix |
|---|---|---|---|
| `decorator-after-body`: an `@@` line after body text | warning | 9.1 | move it into the leading run |
| `decorator-unescaped-comma`: an item contains a literal comma that the author clearly meant as one key | warning | 9.1 | escape it |
| `decorator-unknown-no-fallback` | info | 9.2 | none |
| `decorator-bad-value`: wrong argument shape for a known decorator (a list with no item that has text) | error | 9.3 | none |
| `decorator-empty-list-item`: a list decorator with an empty item beside others (a trailing or doubled comma) | warning | 9.1 | remove the empty items |
| `decorator-in-translation` | warning | 8.6 | remove from the translated content |
| `stale-translation` | warning | 6.5, 8.6 | none ("mark up to date" is a separate action) |
| `legacy-placeholder`: `<BOT>`, `<CHAR>`, `<USER>` | warning | 13.2 | rewrite |
| `duplicate-standard-extension`: a standard value repeated in `extensions` | info | 3.5 | remove from `extensions` |
| `entry-id-missing-or-duplicate` | error | 8.2 | assign |
| `main-icon-count` | error | 7.4 | none |
| `asset-rating-exceeds-card` | warning | 7.8 | raise the card's rating |
| `inline-missing-alt` | info | 7.8, 10.3 | none |
| `script-pattern-invalid`: not a valid ECMAScript `/pattern/flags` | error | 11 | none |
| `regex-key-invalid`: lorebook key with `use_regex` that doesn't compile | error | 8.3 | none |
| `unresolved-judgement`: an upgrade change still awaiting a decision | warning | 2.6 | none |
| `repeated-text`: "This sentence also appears in ‹earlier place›: “‹first 60 characters›…”" — a sentence of 8 or more words in two fields, or in a field and a lorebook entry's content; when more sentences repeat, "(and N more repeated sentences)" follows | warning | phase 6 §6 | none |
| `remote-image-link`: "Shows a picture from ‹host› — the frontend fetches it when this is displayed, so ‹host› sees who reads the card" — a Markdown image, `<img src>` or CSS `url()` with an http(s) or protocol-relative (`//host`) URL; with several hosts: "Shows pictures from ‹host›, ‹host› — the frontend fetches them when this is displayed, so those sites see who reads the card" | warning | phase 6 §7 | none |
| `greeting-holds-definitions`: "This greeting reads like a character sheet (‹signals›). Definitions usually belong in ‹fields›[, and world facts in a lorebook entry]." — `first_mes` or any alternate or group greeting with 3 or more distinct labelled lines (`Name:`, `**Age:**`, `- Hair:`, `Occupation：`; a known label word: identity, personality, appearance, scenario or world), 2 or more section headings (`## Appearance`, `[Backstory]`, `<World>`, `**Personality**`), or a PList or W++ sheet (`[a: x; b: y]`, three `Attr("…")`); the field suggested follows the labels found. A greeting over 6,000 characters with none of these: "This greeting is ‹N› characters long; an opening message this long often holds definitions. …". Only the first 200,000 characters are scanned | info | — | none |
| `macro-spelling`: "‹spelling› works, but is usually written {{user}}." (info) or "‹spelling› isn't a macro; frontends show it as written. Did you mean {{char}}?" (warning), " (and N more)" when a text holds more — case spellings (`{{User}}`, `{{ CHAR }}`) and broken ones (`{user}`, `{{user}`, `[[char]]`, `{{char_name}}`, a one-letter slip that isn't a SillyTavern macro, the card's own name as a macro) in the texts V4 replaces macros in; broken ones aren't reported in system_prompt or post_history_instructions | warning | phase 9 §2.5 | tidy that kind in that text |
| `entry-never-triggers`: "This entry has no keys and isn't constant, so it never comes into the chat." — enabled, no non-blank key, no `@@additional_keys`, not constant, no `@@activate`, not vectorized | warning | phase 9 §3 | use its name (else comment) as its key |
| `entry-key-too-common`: "The key "‹key›" matches almost every message, so this entry comes in nearly all the time." — a common English word, or one Latin, Greek or Cyrillic letter, digit, punctuation or symbol character (emoji are not reported; longer keys such as `PC` are not reported on length); not for regex, disabled or constant entries | warning | phase 9 §3 | none |
| `examples-without-start`: "SillyTavern reads example dialogue as blocks that each begin with <START>; this has none, so it's read as one block." — no `<START>` anywhere in the text, in any case | info | phase 9 §3 | put `<START>` on top |
| `greeting-empty`: "The chat starts with no message from the character." — no first message and no alternate greeting | info | phase 9 §3 | none |
| `entry-empty`: "This entry adds no text when it fires." — an enabled entry with no text after its decorators | info | phase 9 §3 | none |

The rule set is open. Adding a rule means adding one file and registering it.

## 9. Web app

### 9.1 Workspace

- IndexedDB stores each `StoredCard` (§4.2): a V4 card, its binaries, and an upgrade sidecar only while review is
  open. It survives reloads. The user can remove a card, download its original unchanged, reset it, or re-upgrade it
  from the original (§4.2); these are the only times a stored card is lifted again.
- Removing a card from the workspace removes only the workspace copy. "Back up workspace" downloads every stored
  card, original included, as one zip; "restore" reads it back.
- **No write-back to imported files.** The app never asks for write access to an imported file (no
  File System Access API writable handles on opened files). Every export is a browser download under a new name
  (names as in §10).
- Files arrive by drop, file picker or paste (JSON). Many at once.
- Autosave on every change. Undo and redo per card.
- No network requests carry card data. The production build is checked for this by a Playwright test that fails on
  any request beyond the app's own static files.

### 9.2 Layout

Three columns (card list, editor, review/problems). On narrow screens they collapse into tabs.

- **Card list:** name, thumbnail, `source form → V4`, counts of unresolved judgements and errors. Filters: needs
  review, has errors, by source form. Multi-select for batch export.
- **Editor tabs:**
  - *Character:* text fields with a macro highlighter and a token estimate.
  - *Greetings:* first, alternate and group greetings with drag reorder and promote to first.
  - *Lorebook:* a virtualised entry list with search, plus the entry pane (§6.1).
  - *Assets.*
  - *Scripts:* with a pattern tester.
  - *Variables.*
  - *Locales:* per-locale overrides with stale markers.
  - *Meta & rating:* rating, content warnings, `characters_adult`, license, `user_pov`, narration, voice, and the
    `extensions.ccedit` namespace.
  - *Raw JSON:* read-only, with an "edit raw" mode that validates before applying.
- **Review panel:** changes grouped by step. Mechanical changes are collapsed; judgements are expanded with a
  before/after view (an inline text diff for strings, values for structure) and Accept / Reject / Edit buttons.
  Clicking a change opens the field. "Accept all in this step." "Export decisions" writes a decisions file (§10.1).
- **Problems panel:** diagnostics sorted by severity, each linked to its field, with its quick fix.
- **Export dialog:** target (V4, V4 + V3.1 companion, V3.1), container (JSON, PNG, CHARX), keep or drop V4-only data
  for V3.1, the down-conversion change list, and a warning (not a block) when judgements are unresolved or errors
  remain. Exporting several cards produces a zip.

### 9.3 Script pattern tester

User-supplied patterns run only in a dedicated Worker with a 250 ms time limit. The Worker is terminated on timeout,
and the UI reports "pattern too slow". The core never runs a pattern against text during conversion or validation;
it only compiles it.

## 10. CLI

```
ccedit inspect  <file…>                     container, payloads, source form, version, field summary
ccedit validate <file…> [--json]            schema + lint; exit 1 when any error
ccedit upgrade  <in…> -o <dir>              lift and write
        --target v4 | v4+v31 | v31          (default v4)
        --format json | png | charx | same  (default same)
        --guesses accept | reject | fail    (default fail)
        --decisions <file.json>
        --v4-only keep | drop               (for v31 targets; default keep)
        --report <file.json | file.md>
ccedit export   <in…> -o <dir> --target …   write a V4 card to another target or container (no lift beyond reader duties)
```

- Inputs may be files, directories (non-recursive unless `-r`) or globs.
- `--guesses fail`: a card with an unresolved judgement is not written, and is listed with its judgements. Exit code
  2 if any card was skipped for this reason.
- A `ReadError` on one file is reported and the batch continues. Exit code 1 at the end.
- **Never in place.** `-o` is required and every output is a new file. Before writing anything the CLI resolves
  each output path (following symlinks) and refuses the whole run if any output would be, or would replace, one of
  the inputs, or if `-o` is the same directory as an input with an output name that equals the input's. There is no
  option to turn this check off.
- Output file names are `<base>.<target>.<ext>` (for example `kaylee.v4.png`, `kaylee.v4+v31.charx`,
  `kaylee.v31.json`), so an output never shares a name with its source even in the same directory.
- An existing output file (from an earlier run) is not overwritten without `--force`. `--force` replaces only an
  earlier ccedit output (a card carrying `extensions.ccedit.source`, or a ccedit report), so an output written with
  `--no-provenance` cannot be force-replaced later. `--force` never applies to inputs. Without `--force`, outputs are
  created by linking an exclusive temporary file into place (or, on a filesystem without hard links, by an exclusive
  copy), never by a replacing write; with `--force`, an earlier output is replaced by renaming the temporary file
  over it after re-checking it is the file the plan saw.
- Files found by expanding a directory operand keep their folder relative to that operand under `-o`
  (`lib/a/Alice.json` with `-o out` → `out/a/Alice.v4.json`); file operands go directly in `-o`. A collision that is
  left fails only the colliding cards, naming each input. Earlier ccedit outputs found while expanding a directory
  (named `<base>.v4.<ext>` and carrying `extensions.ccedit.source`; both must hold) are skipped (one line each), so a run in place can be repeated with `--force`; a file named as an operand is
  always an input.
- The run reads in two passes: the first lifts each card only to plan its output, the second re-reads each input,
  checks its sha256 is unchanged (else that card fails), and lifts and writes one card at a time.
- `--report` writes the `UpgradeReport` for every card as JSON, or as a Markdown table per card.

### 10.1 Decisions

A decisions file maps **decision keys** to `Decision`s. A key is `step + path + sha256(canonical JSON of before)`, so a
decision applies to another card only where the same step met the same value at the same place. The web app exports
one, and `--decisions` replays it, before `--guesses` handles whatever is left.

## 11. Error handling

| Situation | Behaviour |
|---|---|
| Unreadable file | `ReadError`; web: card shown as broken with the reason, bytes kept; CLI: reported, batch continues |
| `null` | dropped (§2.3); *info* change |
| A wrong-typed value | read as absent (§2.3); *loss* change, the value kept under `extensions.ccedit.original` |
| A step throws (a bug) | nothing is stored as a card; web: the file is listed as "upgrade failed at step N" with its bytes so it can be retried after a fix; the error is shown with the step name; never a partial silent result |
| Asset referenced but missing | *loss* change on load; `asset-missing` diagnostic |
| Script pattern can't compile | kept as written; `script-pattern-invalid` error |
| IndexedDB unavailable (private mode) | the app works in memory and shows a banner that nothing persists |
| Export with unresolved judgements or errors | allowed, after a warning listing them |

## 12. Testing

### 12.1 Golden fixtures from the Python converter

*Superseded in phase 10: conversion is tested against the spec's own fixtures (`fixtures/spec/`, vendored by
`pnpm vendor-specs`), and `fixtures/golden/` is ccedit's own frozen corpus. The paragraphs below are the phase 1
design.*

- A script in this repo, `tools/golden/gen_golden.py`, imports `companion/card_v4.py` from a chatbot checkout given
  on the command line (nothing in chatbot is changed), runs `v3_as_v4` and `v4_as_v3` (and `fingerprint`) over the
  input corpus in `fixtures/golden/inputs/`, and writes `{name}.v4.json` and `{name}.v31.json` to
  `fixtures/golden/expected/`, plus a `MANIFEST.json` recording the chatbot commit.
- The Python converter implements §13 only, not Appendix F. The golden suite therefore runs the TS lift with its
  Appendix F steps turned off (`appendixF: false`). The Appendix F steps are covered by unit tests written from the
  appendix's text.
- The corpus covers every row of CHANGES_V4 §11 and every lift step: V1, V2, V3, V3 + 3.1, V2-labelled + 3.1, the
  ST/Risu oddities of Appendix F, escaping edge cases, and `creator_notes_multilingual` variants. Inputs come from the
  chatbot test suites (`tests/test_card_v4_convert.py` and others), plus new hand-written cases.
- The outputs are committed to `fixtures/golden/`. A Vitest suite asserts that the TS lift (with all judgements
  accepted) and the TS down-conversion match exactly. Where the TS editor intentionally differs, for example in the
  `extensions.ccedit` namespace, the difference is listed in `fixtures/golden/DIFFERENCES.md` and the test normalises
  only that path.
- When SPEC_V4 or `card_v4.py` changes, the fixtures are regenerated, and any disagreement shows up as a failing test.

### 12.2 Other tests

- Unit tests per lift step, per lint rule, for decorator parse/serialize (including byte-stable round trips of
  untouched lines) and for PNG chunk handling (CRC, APNG frames untouched).
- Property tests (fast-check): the invariants of §7.4; serialize ∘ parse is the identity on decorator runs; escaping
  round-trips arbitrary keys.
- Container tests on real sample files in `fixtures/containers/`, only from cards whose licence allows it or written
  for the purpose.
- CLI: end-to-end tests on a temp directory (exit codes, `--guesses`, `--decisions`, no overwrite without `--force`).
  **Originals untouched:** every CLI test records the sha256 and mtime of each input before the run and asserts they
  are unchanged after it; dedicated tests try `-o` equal to the input directory, a symlinked output pointing at an
  input, and `--force` aimed at an input, and assert the run is refused with nothing written.
- Web: Playwright smoke test (load an old PNG, review one judgement, export V4 + companion, re-load and see zero
  changes), plus the no-network test of §9.1.

## 13. Phasing

1. **Core + CLI.** Containers (JSON, PNG/APNG and CHARX, read and write), detect, all lift steps, report, schema
   validation plus the `entry-id-missing-or-duplicate` lint rule (the lint registry starts here), V4 write, golden
   fixtures, `inspect` / `validate` / `upgrade --target v4`. This is enough to batch-upgrade a back catalogue.
2. **Web MVP.** Workspace (including download original, reset, re-upgrade, backup / restore), card list, review
   panel, Character / Greetings / Lorebook tabs (with decorator controls and CodeMirror), Raw JSON and Original tabs,
   problems panel, V4 export, decisions file export. Detailed in `2026-11-22-ccedit-phase2-web-design.md`.
3. **Completeness.** V3.1 down-conversion and companion, `ccedit export`, Assets / Scripts / Variables / Locales / Meta
   tabs, the full lint set, the pattern tester, `--decisions` (decisions export and the batch export zip shipped in
   phase 2). PNG and CHARX outputs default to V4 + V3.1 companion. Detailed in `2026-11-23-ccedit-phase3-design.md`.
4. **Authoring, hardening and distribution.** Blank cards and lorebooks and a card's lorebook extracted as its own,
   made in the web editor as records without an original (backup format 2); PNG export only with a main picture;
   decisions-file import in the editor; every minor deferred in phase 3; the static web build as an installable,
   offline-capable PWA (hand-written service worker); the CLI bundled with esbuild as the publishable npm package
   `@ccedit/cli` (GPL-3.0-or-later; publishing stays a manual step). Bulk editing and duplicating a card were left
   out. Detailed in `2026-11-23-ccedit-phase4-design.md`.
5. **Card folders, diff and pictures from the command line.** Core `unpackCard` / `packFolder` (pure): a V4 card or
   lorebook as a folder of files (prose as Markdown, one folder per lorebook entry, the picture and embedded files as
   themselves) rebuilt exactly; the CLI's `--format folder` on `upgrade` / `export`, `unpack` and `pack` (folders are
   never replaced when not empty, written to a temporary sibling and renamed into place, read without following
   links); `ccedit diff` (read-only, exit 0 / 1 / 2); `--image` on `upgrade`, `export`, `unpack` and `pack`. Translations,
   scripts and variables as separate files, a web "download as folder", configurable layouts and YAML were left out.
   Detailed in `2026-11-23-ccedit-phase5-design.md`.
6. **Library comforts, World Info and two lint rules.** The web card list sorts (last edited, name, creator,
   problems, source form; name by default, as before; remembered per browser); **Import folder…** and folder drop
   read a folder of cards read-only (webkitdirectory and the drop entries API; hidden files and phase 5 card folders
   skipped and counted; batches of 20 with progress and Cancel; a storage check first); a picture opens full size
   from the list and the Assets tab. The core reads SillyTavern World Info exports (`st-world-info`, mapped to the V2
   book the existing steps read), and the lint registry gains `repeated-text` and `remote-image-link`. AI
   generation, prompt simulation, network integrations, a library that moves or deletes files and V2-only output
   were left out.
   Detailed in `2026-11-23-ccedit-phase6-design.md`.
7. **Imports from Agnai, RisuAI and Voxta.** New source forms, each with one first lift step to the V2/V3 shape the
   app itself exports (fields with no card home kept under `extensions.agnai` / `extensions.risuai` /
   `extensions.voxta`): Agnai native characters (every persona kind; a `data:` avatar embedded, a remote one never
   fetched), textgen JSON and memory books; RisuAI lorebook files and modules (`.risum` through a clean-room RPack
   table released under GPL-3.0-or-later, JSON modules, module CHARX); Voxta `.voxpkg` packages and loose `.zip`
   exports (characters and memory books, unverified against real exports; `.voxpak` and `.vxz` refused). One file may
   hold several items: core `liftFileItems` (`liftFile` refuses such a file), one workspace record per item (its
   original the whole file plus the item id; duplicates by sha256 and item id; "from ‹file›" in the list), and one
   CLI output per item named `<base>.<item>.<target>.<ext>`, its provenance and `--force` matching the item id. Chats
   were left out. Detailed in `2026-11-23-ccedit-phase7-design.md`.
8. **V3.1 round trip, lint off the autosave path, and the backlog.** A V4 field the upgrade derived from a source
   extension (`variables`, a lorebook entry's leading decorator run) is named in a `derived` list on the object that
   holds it, so V4 → V3.1 → V4 no longer brings back what the user deleted (the source extension is dropped, with an
   `info` change). Each lint rule declares `maxSeverity`; `validate(..., { only: "errors" })` runs the schema and the
   rules that can report an error, and the workspace summary (autosave) uses it while the Problems panel and CLI
   `validate` still run every rule. A card folder's `ccedit-folder.json` records the asset order, and a hand-edited
   asset list naming a path outside `assets/` or repeating one is reported. Every deferred minor from phases 4 to 7 not
   already fixed: core (names, lint edge cases and budgets, card-folder checks), workspace (restore and undo rules), web
   (export dialog, validation client, PWA install, picture dialog, folder import progress, a refused undo shown for 8
   seconds) and CLI (the version defined at bundle time, folder safety through links and `..`, `diff` error reporting),
   plus README line lengths. Detailed in
   `2026-11-23-ccedit-phase8-design.md`.
9. **Macro tidy and layout lint.** The upgrade writes case spellings of macros (`{{User}}`) in their usual form as a
   mechanical change and rewrites broken ones (`{user}`, `{{user}`, `[[char]]`) as a judgement that can be rejected;
   the export's **Tidy macros** option (`--tidy-macros yes|no`, on by default) tidies case spellings in the written
   file only; six lint rules: `macro-spelling`, `entry-never-triggers`, `entry-key-too-common`,
   `examples-without-start`, `greeting-empty` and `entry-empty`. Detailed in `2026-11-24-ccedit-phase9-design.md`.

10. **Conform to character-card-specs.** The core follows the spec's conversion rules (§13.2, §13.3, §13.4 steps 1–9,
   Appendix D) at commit `6574236` and is tested against the spec's own fixtures (`pnpm vendor-specs`, three spec
   suites); the chatbot comparison is retired. `extras` (default on) switches the readings beyond the spec; `extras:
   false` is the spec's base path. `report.specLosses` is the spec-shaped loss report, which `ccedit upgrade
   --loss-report` writes; V3/3.1 export is checked against the spec's schemas. `docs/BEYOND-SPEC.md` lists what ccedit
   does beyond the spec. Detailed in `2026-11-24-ccedit-phase10-design.md`.

11. **The reference libraries' choices and a cross-check.** Where the spec is silent, ccedit makes the choices
   character-card-specs' reference libraries make (`packages/CHOICES.md` at `7344f8e`), except for the exceptions in
   `docs/BEYOND-SPEC.md`. The built TypeScript libraries are vendored in `vendor/character-card-specs/` and
   `cross-check.test.ts` compares ccedit with them on every input, with the differences listed in
   `cross-check-known.ts`. User-visible changes: a file with no `spec`, a `data` object and no top-level name is
   refused, with a message naming the missing name; a JSON file with two byte order marks no longer opens; World Info
   entries are read in key order and the book is named from the file name; an Agnai persona with no kind gives
   "[Character not fully loaded]"; CHARX output is byte-identical across writes; the CHARX inside a JPEG is found from
   the zip's end record; invalid UTF-8 gives a note; a list decorator's empty items are a warning
   (`decorator-empty-list-item`), not an error; a zip member whose compressed data runs past its declared size, or
   whose local entry overlaps another's, is refused (it used to open cut short). Detailed in
   `2026-11-24-ccedit-phase11-design.md`.

12. **V3 export as the reference writes it.** V4 → V3 export (V3.1 output, the V3 card of a PNG or CHARX) follows
   character-card-specs' `references/v3-export.md` (steps 1 to 15, at `6cabd10`), checked against its export cases and
   the cross-check's `export` aspect. `v4AsV3(doc, kind, { extras })`: with extras off it is the reference, card, loss
   report and refusals; with extras on (default) scripts and variables are written as ccedit extras
   (`extensions.regex_scripts`, `extensions.risuai.defaultVariables`) instead of dropped. `writeCard` takes the same
   `extras`. User-visible changes: the rating is the highest of the card's and its assets' and `nsfw` is added for
   `adult` and removed for other ratings; point-of-view tags follow `user_pov.genders`; a single icon not named `main`
   is written as `main`; `depth_prompt` always has a depth and a role; V3 entries no longer carry `position`,
   `secondary_keys` or `selective`; a card that is not V4 is refused, by a thrown `WriteError`; a PNG export removes
   card and asset chunks of every text kind from the picture. Known follow-up: `localizations` of `{"locales": {}}`
   is read as none on import. Detailed in `2026-11-25-ccedit-phase12-design.md`.

13. **AICC card import.** PNG cards from aicharactercards.com (spec `aicc_card`) are read as a new source form
    `aicc-card` and lifted to V4 as V3 cards: background, behaviour rules and speech style, and the display name are
    folded in as judgements, a card that embeds its original V2/V3 card is built from it (a judgement for each field
    AICC's copy changed), and every other key is kept in `extensions.aicc`. Read only. Detailed in
    `2026-11-25-ccedit-phase13-aicc-design.md`.

14. **Lossless repairs with extras on.** (Phase 13 is the AICC card import, `2026-11-25-ccedit-phase13-aicc-design.md`.) With extras on, ccedit's output is schema-valid wherever a repair loses
    nothing; a card that arrives invalid in other ways keeps its errors, which validation lists. Each repair keeps the
    original under `extensions.ccedit.original` and records a mechanical change; with `extras: false` nothing
    changes. The repairs: numeric text read as a number (a book's `scan_depth` and `token_budget`, `creation_date`,
    `modification_date`, a V4 card's `talkativeness`); a fraction floored where a whole number is required (a book's
    `scan_depth` and `token_budget`, `depth_prompt.depth`; a negative book number stays, while a negative V4 `depth_prompt.depth` is read as 0, as for V3 input); an asset `ext` lowercased with one leading
    dot removed; locale tags the schema rejects written `en-US`, as `en_US` is (card `localizations` keys, entry locale keys, `language`) when no locale
    with that tag exists; repeated items removed from `user_pov.genders` and a script's `targets`; a text `source`
    made a one-item list; an entry id of empty text given a new id; and a V4 card's `talkativeness` and `depth_prompt`
    read as a V3 card's are. Not repaired, because it would lose content: bad scripts, assets with no uri or type,
    unknown tags, a license without an id, non-numeric dates and the rest. `lossless-corpus.test.ts` pins which
    `fixtures/spec/invalid` files are still invalid, with the reason each has no lossless repair.

15. **Alignment with the reference's head.** (Phase 15, `2026-11-26-ccedit-phase15-design.md`.) ccedit follows
    character-card-specs at `0435b11`: every writer refuses an unsafe asset path (`..`, `\`, an empty segment, a
    reserved name, two paths that are one file) and reading notes it; numbers that are not finite are read as absent
    and reported (more than 1,000 refuse the input), `validate` errors at each, and the writers throw `not-finite`;
    a converted card drops each value V4 refuses and reports it (extras on: the lossless repair first; a V4 input is
    read as it is); JSON over 8 MiB is refused, a CHARX card file declared over it is never inflated, only the first
    tEXt chunk of a card keyword is read, and `validate` stops listing errors past 20,000 values. The cross-check's
    known lists hold only phase 11 §1.2 exceptions.

16. **The fourth audit and the third audit's lows.** (Phase 16, `2026-11-27-ccedit-phase16-design.md`.) ccedit follows
    character-card-specs at `6db1481`: asset paths also refuse `CONIN$`/`CONOUT$`, `<>"|?*`, names that fold to one
    case, and a path used as both file and folder; a lorebook of more than 50,000 entries and a CHARX of more than
    1,000,000 entries are refused, and damaged ZIP64 and deflate data too; non-list assets are dropped, a V2 entry's
    `use_regex` is coerced, V1 `data` gets its defaults, and the writers refuse a card that isn't an object and any
    BigInt. The v4 validator parts are generated only for the parts the lift uses and a test compares them with
    Ajv at run time; with extras on a `creator_notes_multilingual` key such as `fr_FR` is repaired before step 4 drops it.

17. **The fifth audit.** (Phase 17, `2026-11-27-ccedit-phase17-design.md`.) ccedit follows character-card-specs at
    `dcf1632`: text for non-finite numbers and validation error text are capped at 1,000,000 characters, string
    comparison costs the common prefix, a path used as a file and as a folder is checked in the CHARX, the PNG chunks and
    the folder, and a writer refuses an asset that isn't bytes. No converter changes its input (a test with frozen
    inputs).
18. **The fifth audit's lows and the sixth audit.** (Phase 18, `2026-11-27-ccedit-phase18-design.md`.) ccedit follows
    character-card-specs at `cbab27a`: CHARX entries are inflated by a port of the reference's decoder, which refuses
    damaged deflate data as zlib does; PNG readers cap card and asset chunks and the PNG writer checks the picture;
    converters, imports and the V3 export refuse more than 50,000 lorebook entries or assets and hold losses to a
    budget; the V3 export writes one `main` icon; the 8.3 card file names and `#` in `embeded://` paths are refused;
    JSON depth is measured on the text; the depth, clone and equality walks keep one frame per level, and names from a
    file are kept in name maps, so a name costs its length, except in `Binaries.assets` (removed in phase 19). The
    core uses fflate only in its tests; the workspace, and so the web app, writes its zips with its own `zipEntries`
    (phase 19) and uses fflate only to deflate backup and export members.
19. **The seventh audit.** (Phase 19, `2026-11-28-ccedit-phase19-design.md`.) ccedit follows character-card-specs at
    `70658ea`: a CHARX holds at most 100,000 entries, a PNG reader keeps at most 100,000 card chunks, and a ZIP member
    with more compressed data than its declared size allows is refused; the writers build both card texts before
    reading the picture; toV3 fills missing required fields and keeps `asset_info` with the assets its renames move;
    the V3 export drops a `variant_of` that would name another asset; `validate` gives the reference's first error under
    a map. `Binaries.assets` and `FolderFiles` are `ReadonlyMap`s, so long asset names cost their length (BEYOND-SPEC);
    the workspace writes backups and exports with its own zip writer, ZIP64 past 65,535 members, and refuses a backup it
    couldn't restore (over 100,000 files or 2 GiB).
20. **Re-copy at `6fe9bcc`.** (Phase 20, no separate design or plan: no ccedit behaviour changed.) ccedit follows
    character-card-specs at `6fe9bcc`. Its one rule change, toV4 keeping a lorebook's own `assets` and
    `character_book` keys, is what ccedit's conversion already did; the two new conversion fixtures (67 in all) pass with extras on
    and off, with no new known difference.

Each phase gets its own implementation plan.

## 14. Open questions

None blocking. To revisit after phase 1:

- Whether chatbot should eventually call the TS core instead of keeping its own converter (rejected for now,
  2026-11-22).
- A real tokenizer option, if estimates prove misleading.
