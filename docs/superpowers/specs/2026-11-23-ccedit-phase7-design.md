# Character Card Editor, phase 7: imports from Agnai, RisuAI and Voxta

Status: design, approved section by section on 2026-11-23.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–6 specs. Everything there still
holds unless this document changes it. References (read-only): `../chatbot/companion/agnai.py`,
`../chatbot/companion/risu/{risum,rpack,books}.py`, `../chatbot/docs/superpowers/specs/2026-10-22-other-apps-import-design.md`
§4 and `2026-10-22-risuai-support-design.md` §2–3 ("chatbot other-apps §", "chatbot risuai §"); for Voxta, Voxta's
public docs (doc.voxta.ai) and the MIT npm package `@character-foundry/voxta` 0.1.13 (S2), summarised in §5.

## 1. Goal and scope

ccedit already reads V1–V4 cards (JSON, PNG/APNG, CHARX), RisuAI V3 cards, Agnai's Tavern export (a V2 card) and,
since phase 6, SillyTavern World Info. Phase 7 makes the native files of three more apps import:

- **Agnai** (§3): native character JSON, the textgen JSON, memory books.
- **RisuAI** (§4): lorebook files, modules (`.risum`, JSON modules, module CHARX).
- **Voxta** (§5): `.voxpkg` packages and Voxta's loose `.zip` export — characters and memory books.

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently (every field
reaches the V4 document, an `extensions` entry, or a recorded `loss` kept under `extensions.ccedit.original`); no
network (a remote picture is never fetched); core purity.

**User decisions (2026-11-23):** Agnai characters and memory books, RisuAI lorebooks and modules, Voxta packages;
chats out of scope. RPack: reuse chatbot's clean-room table (`companion/risu/rpack_table.json`, derived 2026-10-29),
which the owner releases into ccedit under GPL-3.0-or-later (that data file only; chatbot stays proprietary). Voxta:
`.voxpkg` and the loose `.zip` export, with hand-built fixtures from the public field list, flagged as unverified
against real exports; `.voxpak` and `.vxz` refused.

## 2. Shared pieces

### 2.1 Source forms and detection

New `SourceForm`s: `agnai-character`, `agnai-textgen`, `agnai-memory` (lorebook), `risu-lorebook` (lorebook),
`risu-module` (lorebook), `voxta-character`, `voxta-book` (lorebook). `detect()` (JSON):

- `kind: "character"`, or all of `name`, `persona`, `greeting`, `scenario`, `sampleChat` → `agnai-character`;
- `char_name` plus any of `char_greeting`, `world_scenario`, `char_persona`, `example_dialogue` → `agnai-textgen`;
- `kind: "memory"` with an `entries` array → `agnai-memory`;
- `type: "risu"` with a `data` array → `risu-lorebook`; `type: "risuModule"` (flat, or the module under `module`) →
  `risu-module`;
- `$type: "character"` / `$type: "book"` → `voxta-character` / `voxta-book` (inside a package; §5).

These rules run after the `spec` switch and the data-object rule, and before the entries-array, World Info and V1
rules, so Agnai's and memory books' files stay detectable. `agnai-textgen` applies only when the file has no V1 card
field (`description`, `personality`, `scenario`, `first_mes`, `mes_example`); otherwise it stays a V1 card. Every
existing form detects exactly as today — a test pins each.

### 2.2 Containers

In `packages/core/src/container/`:

- `rpack.ts` — RPack decode (and encode, for tests) with `rpack-table.json`, copied from chatbot, with a header
  comment recording its origin and the owner's licensing decision.
- `risum.ts` — a `.risum`: byte 111, version 0, a 32-bit little-endian length and that many RPack-encoded JSON bytes
  (`{type: "risuModule", module}`, read as JSON, never by key order); then assets, each marked `1` with a length and
  RPack-encoded bytes, ending with `0`; assets pair by position with `module.assets` (`[name, uri, ext]`). Also a
  module CHARX (a zip holding `module.risum` and no `card.json`). Detected by the first bytes (111, 0) as well as the
  name. Limits: the CHARX ones. A file that fails a step is `ReadError("damaged", "That RisuAI module is damaged.")`.
- `voxpkg.ts` — a zip whose members include `Characters/<id>/character.json` or a root `package.json` with
  `$type: "package"`: characters, books (`Books/<id>/book.json` or `MemoryBooks/<id>/book.json`), each character's
  `thumbnail.<ext>` and `Assets/**`, scenarios and collections. Ordinary zips and CHARX are unaffected. `.voxpak` and
  `.vxz` are refused: "Voxta's .voxpak format isn't documented; export as .zip from Voxta instead".

### 2.3 One conversion step per form

Each form gets one first lift step (as phase 6's `world-info`) turning it into the V2/V3 shape the app itself would
export, so the existing steps upgrade it (changes recorded, guesses reviewed, Appendix F decorators, unknown values
kept). Fields with no card home go to `extensions.agnai`, `extensions.risuai` or `extensions.voxta`. Each step records
one `mechanical` change naming what the file was read as.

### 2.4 One file, several items

- `liftFileItems(bytes, fileName, options): LiftedItem[]` in core — one entry per item, each a `LiftedFile` plus
  `item: { id: string; label: string }` (the character's or book's id and name). `liftFile` keeps its signature and
  behaviour; for a multi-item file it throws `ReadError("multiple", "This file holds N items; import it with
  liftFileItems")`.
- **Workspace and web:** `importFiles` uses `liftFileItems`; each item is its own record, named after its item, whose
  original is the whole file plus `item.id` (re-upgrade and Download original pick it out again); the list shows
  "from ‹file›" for items of a multi-item file. Duplicate detection is by the file's sha256 plus item id.
- **CLI:** `inspect` lists the items; `upgrade` writes one output per item, named `<file base>.<item label slug>.
  <target>.<ext>` (`baseNameFor` for the slug); provenance records `item` (its id), and `--force` matches only the same
  file name and item id.

## 3. Agnai

Mapping as Agnai's own Tavern export (`toTavern`, `formatCharacter`, `nativeToCharacterBook`; chatbot other-apps §4).

- **Native character:** `name`; `persona` → `description`, rendered as Agnai's `formatCharacter` renders it (`text`
  as is; `wpp`, `sbf`, `boostyle`, `attributes` in their formats), the structured persona also kept in
  `extensions.agnai.persona`; a persona kind this can't read stays in extensions only, with a `loss` change saying the
  description is empty because of it; `description` → `creator_notes`; `greeting` → `first_mes`;
  `alternateGreetings` → `alternate_greetings`; `scenario`; `sampleChat` → `mes_example`; `appearance` → `appearance`;
  `tags`, `creator`, `characterVersion` → `character_version`; `systemPrompt` → `system_prompt`;
  `postHistoryInstructions` → `post_history_instructions`; `insert {depth, prompt}` → `extensions.depth_prompt`;
  `characterBook` → `character_book` (memory-book mapping below); `culture` → `extensions.agnai.culture` and, when it
  is a valid BCP 47 tag, the V4 `language`; `voice`, `voiceDisabled`, `sprite`, `json`, `imageSettings`, `prefill` and
  `extensions` → `extensions.agnai`.
- **Picture:** a `data:` image `avatar` becomes the main icon (an embedded asset); an `https://`, `http://` or
  server-path `avatar` is never fetched — an `info` change "picture not downloaded (ccedit makes no network requests)"
  and the URL kept in `extensions.agnai.avatar`.
- **Textgen JSON:** `char_name` → name, `char_greeting` → first_mes, `world_scenario` → scenario, `char_persona` →
  description, `example_dialogue` → mes_example; other keys → `extensions.agnai`.
- **Memory book** (standalone lorebook): book `name`, `description`, `scanDepth` → `scan_depth`, `tokenBudget` →
  `token_budget`, `recursiveScanning` → `recursive_scanning`. Entry: `name` → `comment`, `entry` → `content`,
  `keywords` → `keys`, `priority`, `weight` → `insertion_order`, `enabled`; `id`, `secondaryKeys` →
  `secondary_keys`, `constant`, `position`, `probability`, `useProbability`, `selective`, `selectiveLogic`,
  `excludeRecursion` to their V2 names or SillyTavern's character-book extension names (the names
  `appendix-f-entries.ts` reads).
- Change: "Read as an Agnai character" / "… textgen character" / "… memory book".

## 4. RisuAI

- **Lorebook file** (`{type: "risu", ver: 1, data: [...]}`) → the V3 book RisuAI's own V3 export writes:
  `key`/`secondkey` (comma strings) → `keys`/`secondary_keys`; `content`; `comment`; `alwaysActive` → `constant`;
  `insertorder` → `insertion_order`; `selective`; `useRegex` → `use_regex`; `extentions.risu_case_sensitive` →
  `case_sensitive`; `activationPercent` → `extensions.risu_activationPercent`; `mode`: `normal` and `multiple` plain,
  `constant` sets `constant`; `folder` entries kept with their name in `extensions.risu_folder` (and their members
  carry it) — an `info` change that V4 has no folders; `child` entries keep the entry they belong to in
  `extensions.risu_child_of` (duplicate ids are renamed by the existing id step, recorded); `loreCache` dropped with an
  `info` change (a cache).
- **Module** (`.risum`, JSON module, module CHARX) → a V4 lorebook: `name`, `description`, entries from
  `module.lorebook` (mapped as above); `regex`, `trigger`, `cjs`, `mcp`, `toggles`, `namespace`, `lowLevelAccess` and
  any other module keys → `extensions.risuai` (one `info` change listing what is kept but not used); asset files →
  `extensions.risuai.assets` as `[name, "data:<type>;base64,…", ext]` (an `info` change with the count and total
  size), so nothing is lost.
- **Card CHARX holding a `module.risum`:** imports as a card exactly as today; the `module.risum` is kept as a file of
  the card, with a note: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook".
- Change: "Read as a RisuAI lorebook" / "… module".

## 5. Voxta

Unverified against real exports (no public sample); fixtures are built from the field list below. Every field other
than `Id` and `Name` is optional; unknown keys are kept.

- **Package** (§2.2): one item per character and per book; `package.json` (`Name`, `Version`, `Description`,
  `Creator`, `ExplicitContent`, `EntryResource`) is kept on every item in `extensions.voxta.package`; the entry
  character is listed first.
- **Character → V4 card:** `Name`; `Label` → `nickname`; `Profile` → `description`; `Description` → `appearance`;
  `Personality`; `Scenario`; `FirstMessage` → `first_mes`; `AlternativeFirstMessages` → `alternate_greetings`;
  `MessageExamples` → `mes_example`; `SystemPrompt` → `system_prompt`; `PostHistoryInstructions` →
  `post_history_instructions`; `CreatorNotes`, `Creator`, `Tags`, `Version` → `character_version`;
  `DateCreated`/`DateModified` (ISO 8601) → `creation_date`/`modification_date` (unix seconds); `Culture` →
  `language` when a valid tag; `ExplicitContent: true` → an `info` change suggesting the adult rating (never set
  automatically). Kept in `extensions.voxta`: `Context`, `Instructions`, `UserNameOverride`,
  `UserDescriptionOverride`, `TextToSpeech`, `Scripts`, `Augmentations`, `SystemPromptOverrideType`, the chat settings,
  `MemoryBooks`, `UseMemory`, `ImportedFrom`, `PackageId`.
- **Macros:** `{{ char }}` / `{{ user }}` (spaced, any case) → `{{char}}` / `{{user}}`, a `mechanical` change; any
  other Scriban expression is left as is, with an `info` change listing the fields that hold one.
- **Pictures and files:** `thumbnail.<ext>` → the main icon (and, when PNG, the card picture); every file under the
  character's `Assets/` → an embedded asset at `embeded://Assets/<path>` (CHARX export carries it; JSON/PNG export
  lists it as the existing writer does).
- **Book → V4 lorebook** (its own item), and each character's `character_book` = the books its `MemoryBooks` link, in
  order (merged with an `info` change when more than one): item `Keywords` → `keys`, `Text` → `content`, `Weight` →
  `extensions.voxta.weight` and `insertion_order` (by rank), `Deleted: true` → `enabled: false` (kept);
  `Id`, `CreatedAt`, `LastUpdated`, `DeletedAt` → the entry's `extensions.voxta`.
- **Scenarios and collections** (no card equivalent): kept on the entry character's card in
  `extensions.voxta.scenarios` / `extensions.voxta.collections`, with an `info` change.
- Change: "Read as a Voxta character" / "… memory book".

## 6. Error handling

| Situation | Behaviour |
|---|---|
| `.voxpak` or `.vxz` | refused with the message in §2.2 |
| A `.risum` that fails a step | `ReadError("damaged")`; the batch continues |
| An Agnai persona kind ccedit can't read | description empty; persona kept; a `loss` change says why |
| A remote or server-path avatar | not fetched; `info` change; URL kept |
| A Voxta book linked by no character | still its own lorebook item |
| A multi-item file given to `liftFile` | `ReadError("multiple")` naming `liftFileItems` |
| A wrong-typed value anywhere | read as absent; `loss` change; kept under `extensions.ccedit.original` (main §11) |

## 7. Testing

- Hand-built fixtures under `fixtures/apps/`: an Agnai native character with each persona kind and a `data:` avatar,
  a textgen JSON, an Agnai memory book; a RisuAI lorebook with folder and child entries, a `.risum` with two assets
  (built with `rpack.ts` encode), a JSON module, a module CHARX; a Voxta package with two characters sharing a book,
  a thumbnail and assets, a scenario.
- Core: detection of every new form, and every existing form unchanged; field-by-field mappings; the change records;
  a property per form that every input key reaches the V4 document or an `extensions` entry; RPack decode of the
  fixture and a round trip with encode; refusals; `liftFileItems` vs `liftFile`.
- Workspace: a multi-item file imports as one record per item, each re-upgradable, duplicates by sha256 + item id.
- CLI: `inspect` lists items; `upgrade` writes one output per item with the item in the name and provenance;
  `--force` matches only the same item; `cliKeeping` throughout.
- Playwright (both browsers, both builds, network guard): import one file of each app and see its items listed.

## 8. Order of work

1. Core: source forms, detection, `liftFileItems` (single-item forms first).
2. Core: Agnai (character, textgen, memory book).
3. Core: RPack, `.risum`/module CHARX containers, RisuAI lorebook and module steps.
4. Core: Voxta package container and character/book steps.
5. Workspace and CLI: items (records, originals, names, provenance).
6. Web: items in the list; Playwright; README; main §13 phase 7 entry; final verification.

## 9. Open questions

None blocking. Real Voxta exports, when available, should be added as fixtures and the mapping rechecked.
