# Character Card Editor, phase 6: library comforts, World Info and two lint rules

Status: design, approved on 2026-11-23.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §"), `2026-11-22-ccedit-phase2-web-design.md`
("phase 2 §") and the phase 3–5 specs. Everything there still holds unless this document changes it.

## 1. Goal and scope

Six additions, from comparisons with ST-CardGen (a card generator with a card library) and character-architect (a
CCv2/CCv3 editor):

- **Sort** the card list (§2).
- **Import a folder** of cards, read-only (§3).
- **View a picture full size** (§4).
- **Read SillyTavern World Info** lorebooks (§5), in the core, so the CLI and the web app both take them.
- Lint **`repeated-text`**: the same passage in two places (§6).
- Lint **`remote-image-link`**: text that makes a frontend fetch a picture from the web (§7).

**Binding rules carried over unchanged:** originals are never overwritten (no write-back API: `showSaveFilePicker`,
`createWritable`, `showDirectoryPicker`, read-write `showOpenFilePicker`); no network use with card data; one editing
tab at a time and every phase 2 editing rule (controls disabled read-only, failures shown through `useRun`).

**User decisions (2026-11-23):** these six features (three from the ST-CardGen comparison, three from the
character-architect comparison), one spec and one plan; AI generation, prompt simulation and lorebook trigger testing,
network integrations, a library that moves or deletes files, and V2-only output are out.

Out of scope: packing a phase 5 card folder in the browser (§3 skips them), thumbnails larger than today's.

## 2. Sort the card list

- A **Sort** select beside the search box (`apps/web/src/list/CardList.tsx`): *Name* (A–Z; the
  default), *Last edited* (newest first), *Creator* (A–Z, cards with no creator last), *Problems* (most errors
  first, then most pending judgements), *Source form*.
- `sortSummaries(list, key)` in `apps/web/src/list/filter.ts` sorts `CardSummary` values only — no card is loaded —
  with one shared `Intl.Collator(undefined, { sensitivity: "base", numeric: true })` for text, and ties broken by name, then
  id, so the order is stable. It composes with `filterSummaries` (filter, then sort).
- The choice is remembered per browser in `localStorage` (`ccedit.sort`); every read and write is wrapped in
  try/catch and an unknown or missing value means the default, so a private window or blocked storage works.
- Sorting works in a read-only tab (it changes nothing).

## 3. Import a folder

- **Import folder…** beside the existing Import button (`apps/web/src/list/ImportZone.tsx`), an
  `<input type="file" webkitdirectory multiple>` — read-only; no File System Access API. Dropping a folder anywhere
  (the existing drop zone) does the same through `DataTransferItem.webkitGetAsEntry()` and directory readers, also
  read-only; dropped files keep working as today.
- **Which files.** At any depth: `.json`, `.png`, `.apng`, `.charx` (case-insensitive). Skipped, and counted: every
  other file, every path with a segment starting with "." (`.git/`, `.DS_Store`), and every subtree whose folder holds
  `ccedit-folder.json` (a phase 5 card folder), listed once as "‹folder›: a card folder — pack it with `ccedit pack`".
- **How.** Files are read and passed to the existing `workspace.importFiles` in batches of 20, in path order, so memory
  stays bounded. A progress line shows "Importing 40 of 312…" with **Cancel**, which stops before the next batch
  (cards already imported stay). Failures are reported per file as before; duplicates (same sha256) are counted in the summary only, not listed per file (2026-11-25). A one- or two-file import or a paste still lists a duplicate with its Show button. Likewise a PNG/APNG with no card chunk in any form (artwork, SillyTavern expression sprites) is counted in the summary as "N pictures with no card skipped" and listed once per folder ("‹folder›: N pictures with no card, skipped"), not per file (2026-11-26); a one- or two-file import still lists it.
- **Summary** when it ends: "Imported 271 cards; 30 already in the workspace; 11 failed; 41 other files skipped".
- **Storage.** Before starting, `workspace.usage()` is compared with the selected files' total size; when they may not
  fit, a confirm dialog says so and offers to go on or stop. Memory mode (no IndexedDB) shows its usual banner.
- Disabled in a read-only tab, with the reason, as the Import button is.

## 4. View a picture full size

- Clicking a card's thumbnail in the list, or a picture in the Assets tab (the main picture and any image asset),
  opens a dialog (the existing Radix dialog) showing the image.
- *Fit* (the default: the whole picture within the window) and *100%* (natural size, scrolling); the pixel size and
  file size shown below it; animated PNGs play (a plain `<img>` of the existing blob URL). Escape or the close button
  closes it; focus returns to what opened it.
- Read-only: it changes nothing, so it works in a read-only tab. The blob URL is revoked when the dialog closes unless
  the list or tab still uses it.

## 5. SillyTavern World Info

SillyTavern's World Info export is a bare object whose `entries` is an **object keyed by uid** (`{"entries": {"0":
{...}, "1": {...}}}`), with SillyTavern's own entry names: `uid`, `key`, `keysecondary`, `comment`, `content`,
`constant`, `selective`, `selectiveLogic`, `order`, `position`, `depth`, `disable`, `probability`, `useProbability`,
`group`, `scanDepth`, `caseSensitive`, `matchWholeWords`, `excludeRecursion`, `displayIndex`, and others.

- **Detect.** `detect()` gains the form `"st-world-info"` (kind `lorebook`): no `spec`, `entries` an object (not an
  array) that is empty or has at least one object value. Anything else stays as today (a bare `entries` array is `lorebook-v2`).
- **Read.** A new first lift step, `lift/world-info.ts`, turns the file into the V2 lorebook the existing steps read,
  the way SillyTavern itself turns World Info into a character book: entries in `displayIndex` order (then uid);
  `id` = `uid`; `keys` = `key`; `secondary_keys` = `keysecondary`; `comment`; `content`; `constant`; `selective`;
  `insertion_order` = `order`; `enabled` = `!disable`; `case_sensitive` = `caseSensitive`; `position` =
  `"before_char"` for 0 and `"after_char"` otherwise; and every SillyTavern field with no V2 name kept in the entry's
  `extensions` under SillyTavern's own names, so the existing Appendix F entry step (decorators from SillyTavern's
  settings) reads them as it reads a SillyTavern character book. Top-level fields other than `entries` (a name, an
  `originalData`) are kept in the book's `extensions`. The book's name is the top-level `name` when that is text; else
  `originalData.name` when that is text; else the source file's name without its extension (a `mechanical` change
  "The World Info has no name; it is named from …").
- **Record.** One `mechanical` change, step `world-info`: "Read as SillyTavern World Info (entries keyed by uid,
  ordered by displayIndex)". Values the mapping can't carry are kept, never dropped; a wrong-typed value follows main
  §11 (read as absent, a `loss` change, the value kept under `extensions.ccedit.original`).
- **Everywhere.** The CLI (`inspect`, `validate`, `upgrade`) and the web import take World Info files through the
  core with no other change; the summary's source form reads "st-world-info → V4".

## 6. Lint: `repeated-text`

- **What.** The same passage in two places: sentences of 8 or more words that appear, after normalising (lower case,
  runs of whitespace to one space, punctuation removed, `{{char}}`/`{{user}}` kept), in two different fields of the
  card (description, personality, scenario, system_prompt, post_history_instructions, first_mes, each alternate and
  group greeting, mes_example, appearance) or in a field and a lorebook entry's `content`.
- **Report.** A `warning` on the later place (in the order just listed, then entries in order), naming the earlier:
  "This sentence also appears in description: “…first 60 characters…”". At most one diagnostic per place pair, citing
  the first repeated sentence and how many more there are.
- **No quick fix:** which copy should go is the author's call. `creator_notes` and translations are not checked.
- Same rule in the CLI's `validate` and the web Problems panel (one registry, main §8). Lint registry entry added to
  main §8's table.

## 7. Lint: `remote-image-link`

- **What.** Text that makes a frontend load a picture from the web when the text is shown: a Markdown image
  `![…](http://…)` or `![…](https://…)`, an HTML `<img … src="http…">` (any quoting, any case), or a CSS
  `url(http…)` — in every text field above, `creator_notes`, every greeting, every lorebook entry's `content`, and the
  same fields in translations. `data:` URIs, `embeded://`, `ccdefault:` and relative paths are not reported.
- **Report.** A `warning` per field: "Shows a picture from <host> — the frontend fetches it when this is displayed,
  so <host> sees who reads the card", listing each host once. The message names the host only, never the full URL's
  query.
- **No quick fix:** the editor never downloads the picture (no network).

## 8. Error handling (sections 5–7)

| Situation | Behaviour |
|---|---|
| World Info entry that isn't an object | skipped as a `loss` change, kept under `extensions.ccedit.original` |
| World Info `entries` empty | an empty lorebook, as a `lorebook-v2` with no entries reads today |
| A field too large to scan for repeats (over 200,000 characters) | not checked for `repeated-text`; no diagnostic |

## 9. Error handling (sections 2–4)

| Situation | Behaviour |
|---|---|
| Storage unavailable for the sort choice | default order; nothing shown |
| A folder file can't be read | that file fails with its reason; the import goes on |
| The browser gives no directory entries for a drop | the dropped item is reported as "not a file or folder this browser can read" |
| Cancel during a folder import | stops before the next batch; the summary says how many were imported |
| Storage may be too small | confirm before starting |
| A picture that won't decode | the dialog says "This picture can't be shown" with its file size |

## 10. Testing

- Unit: `sortSummaries` for every key, ties and the composition with `filterSummaries`; the folder file selector
  (extensions, dot paths, card-folder subtrees) as a pure function over relative paths.
- Component (Testing Library): the Sort select and its persistence (including throwing storage); Import folder with a
  faked `webkitdirectory` FileList (batches, progress, Cancel, summary, read-only); the picture dialog (fit/100%, sizes,
  Escape, focus return, read-only).
- Core: World Info detection (object entries; arrays stay lorebook-v2; non-object values), the mapping field by field
  against a fixture exported by SillyTavern, the Appendix F decorators it yields, the change record, and a property
  that no field is lost (every input key reaches the V4 book or an `extensions` entry); `repeated-text` and
  `remote-image-link` each with positive, negative and edge cases (the 8-word threshold, `{{char}}`, quoting and case of
  `<img>`, `data:` not reported), and CLI `validate` showing them.
- Playwright (Chromium, Firefox; both builds; network guard on): import a World Info file and see it listed as a
  lorebook; sort by name; import a fixture folder holding cards, a
  `.DS_Store` and a phase 5 card folder via `setInputFiles` on the directory input, and check the summary; open a
  picture full size and close it.

## 11. Order of work

1. Core: SillyTavern World Info (detect, lift step, record).
2. Core: lint rules `repeated-text` and `remote-image-link` (main §8 table).
3. Web: sort (filter.ts, CardList, persistence).
4. Web: folder import (selector, batching, progress/Cancel, drop of folders, storage check).
5. Web: full-size picture dialog (list thumbnail, Assets tab).
6. Playwright, README, main §13 phase 6 entry, final verification.

## 12. Open questions

None blocking.
