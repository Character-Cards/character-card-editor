# Character Card Editor, phase 2: the web editor

Status: design, approved section by section on 2026-11-22.
Parent spec: `2026-11-22-character-card-editor-design.md` (called "the main spec" below). Everything there still holds
unless this document narrows it; "§" without a prefix refers to the main spec, "V4 §" to `SPEC_V4.md` in chatbot.

## 1. Goal and scope

A browser editor over the phase 1 core: import any card in use, review the upgrade, edit the card as V4, and export
V4. It runs from a static folder or from one offline HTML file, keeps everything in the browser, and never writes to
an imported file.

**In phase 2:**

- Workspace (§9.1): IndexedDB storage with an in-memory fallback, import by drop / picker / paste, autosave, undo and
  redo per card, a single editing tab, download the original unchanged, reset, re-upgrade with a field-by-field diff,
  back up and restore the workspace as a zip.
- Card list, Review panel, Problems panel.
- Editor tabs: Character, Greetings, Lorebook (with decorator controls and CodeMirror), Raw JSON, Original.
- Export: V4 as JSON, PNG or CHARX; several cards as one zip. Writing a decisions file (reading one back is phase 3).

**Left for phase 3** (unchanged from §13): V3.1 down-conversion and companion export, the Assets / Scripts /
Variables / Locales / Meta & rating tabs, the full lint set, the script pattern tester, `--decisions`,
`ccedit export`.

**Rules carried from phase 1, binding here:**

- Originals are never overwritten. The app never asks for write access to an imported file (no writable File System
  Access handles on opened files); every export is a browser download under a new name (`<base>.v4.<ext>`, §10).
  The imported bytes are kept for the card's whole life in the workspace and are part of every backup.
- Nothing is lost silently: every core `loss` change stays visible in the Review panel with where its value was kept.
- No network requests carry card data. The app makes no requests beyond its own files.

## 2. Platform

| Concern | Choice |
|---|---|
| Browsers | Current and previous release of Chrome/Edge and Firefox, desktop. Safari: not tested, not blocked. |
| Builds | (a) static folder with relative paths, for `vite preview` or any static host; (b) one self-contained `ccedit.html` (scripts, styles and assets inlined) that opens from `file://` with no server. |
| UI | React 19, Radix primitives, plain CSS with custom properties (light/dark, follows the system, manual toggle). |
| Text | CodeMirror 6. |
| Lists | A virtualised list for lorebook entries and the card list. |
| Storage | IndexedDB via `idb`; in-memory fallback. |
| Validation | Ajv validators precompiled at build time (Ajv standalone), so the page does no runtime code generation. |
| Tests | Vitest (+ `fake-indexeddb`, Testing Library), fast-check, Playwright (Chromium, Firefox). |

Dependency versions are pinned exactly (no ranges), as in phase 1; the plan picks and probes them.

## 3. Packages

```
packages/core        exists; phase 2 adds:
  src/decorator-table.ts   the known-decorator table of V4 §9.3 (argument shapes, values, order rule)
  src/decorator-run.ts     DecoratorLine[] parse / serialize with raw-line preservation (parseRun, serializeRun)
  src/diff.ts              structural JSON diff and takeDiff (for re-upgrade)
  src/names.ts             output file names <base>.v4.<ext>, shared with the CLI
  src/validate/validators.generated.ts   Ajv validators precompiled at build time
packages/workspace   new; DOM-free and Node-free, same purity rules and purity test as core
apps/web             new; React UI, Vite configs for both builds (dist/, dist-offline/ccedit.html), Playwright tests
```

### 3.1 Core additions

- **Decorators.** `parseRun(content) → { lines: DecoratorLine[], body }` and `serializeRun({ lines, body })` over the
  leading `@@` run (V4 §9.1). `DecoratorLine` is as in §6.1 (`known` / `unknown`, `args`, `fallbacks`, `raw`). The
  known-decorator table lists every decorator of V4 §9.3 with its argument shape (none, int, list, enum), allowed
  values and the order rule for placement and forcing decorators. A line whose parsed form is unchanged is written
  back as its `raw` text, byte for byte; only edited lines are re-emitted in canonical form. Lists use the V4 §9.1
  escapes (the existing `splitList` / `joinList`).
- **Diff.** `diff(a, b) → DiffEntry[]` with `{ path, before, after }` at the deepest differing object key or array
  index; arrays of lorebook entries are matched by entry `id`, other arrays by index. `takeDiff(a, entry) → PatchOp[]` gives
  the JSON Patch that brings `a`'s value at that path to `b`'s.

### 3.2 `packages/workspace`

Plain async functions over a `Store` interface; the web app calls these and renders events.

| Operation | Effect |
|---|---|
| `importFiles(files)` | `liftFile` per file → a `StoredCard` (§4.2) written in one transaction. A file whose sha256 matches an existing original is reported as "already in the workspace" and not imported again. A file that fails gets an import-error result with the reason; the others continue. |
| `edit(id, patch, label)` | applies the JSON Patch in memory, records it and its inverse on the card's undo stack (cap 500), schedules autosave. |
| `undo(id)` / `redo(id)` | replays the inverse / the patch. History is session memory only. |
| `accept(id, change)` | marks the judgement decided; the card is unchanged. |
| `reject(id, change)` / `editDecision(id, change, value)` | applies `alternatives[0]` / a patch setting `value`, as an ordinary undoable edit, and records the decision. |
| `finishReview(id)` | allowed when nothing is pending; drops the sidecar (the UI offers "export decisions" first). |
| `downloadOriginal(id)` | returns the imported bytes and file name, unchanged. |
| `reset(id)` | lifts the original again, replacing card, binaries and sidecar (confirmation in the UI). |
| `reupgrade(id)` | lifts the original with the running core and returns `diff(stored.card, fresh.card)`; `takeDiff` entries are applied as edits. |
| `exportV4(ids, { format, provenance })` | `writeV4` per card; one card → one file, several → one zip of `<base>.v4.<ext>` files; a `WriteError` fails only that card. |
| `exportDecisions(id)` | the decisions file of §10.1. |
| `backup()` / `restore(zip)` | §4.4. |
| `remove(ids)` | deletes the workspace copies only. |

Events: `listChanged`, `cardChanged(id)`, `saveState(id, 'saved' | 'pending' | 'failed')`, `storageMode('idb' | 'memory')`.

**Stores.** `IdbStore` (IndexedDB) and `MemoryStore` (tests, and the fallback). At startup a probe opens a test
database and does one write; if that fails the app uses `MemoryStore` and shows a persistent banner: "This browser
won't let the editor keep data here. Nothing survives a reload — use Back up workspace."

**Single editing tab.** A `BroadcastChannel` heartbeat elects one editing tab; another tab of the app opens read-only
with a notice and a "take over" button (which the first tab honours after flushing its autosave).

## 4. Storage

### 4.1 Layout

Database `ccedit`, schema version 1.

| Store | Key | Holds |
|---|---|---|
| `cards` | card id (random UUID) | `card` (V4 object), `upgrade` sidecar, list summary (name, creator, source form, pending judgements, error count, updated time) |
| `originals` | card id | the `OriginalRecord` (§4.2), bytes included |
| `binaries` | `[cardId, key]` | the stripped image (`key = "image"`) and each `embeded://` asset |
| `meta` | `"schema"` | schema version, converter version |

The card list reads `cards` only; originals and binaries load on demand.

### 4.2 Writes

- Import writes all of a card's records in one transaction.
- Edits apply in memory; the `cards` record is written at most every 400 ms, and at once on switching cards or when
  the page is hidden.
- Binaries change only through import, reset and re-upgrade (no asset editing in phase 2).
- An `originals` record is written once, at import, and deleted only when the card is removed.
- At first launch the app calls `navigator.storage.persist()`. The status bar shows storage used.
- A failed write (quota or otherwise) leaves the card open in memory with save state `failed` and a banner offering
  a backup. Nothing is dropped.

### 4.3 Migrations

A newer schema version migrates by copying forward; old records are deleted only after the copy has succeeded. A
database from a newer app version is opened read-only with a notice.

### 4.4 Backup zip

`ccedit-backup.json` (format version, created time, card ids) and, per card, `cards/<id>/card.json`,
`cards/<id>/sidecar.json` (if any), `cards/<id>/original/<fileName>` (exact bytes) and `cards/<id>/binaries/…`.

Restore adds cards. An id already in the workspace asks "replace" or "keep both" (keep both gives the restored card
a new id). A backup with a newer format version is refused with a message. Backup → restore is byte-identical for
originals and deep-equal for cards, sidecars and binaries (tested).

## 5. Screens

Three columns: card list, editor, right panel (Review / Problems). Below about 900 px wide they become tabs.

### 5.1 Card list

Row: thumbnail, name, `source form → V4`, badges for pending judgements and errors (count + icon, never colour
alone). Filters: needs review, has errors, source form; search by name and creator. Multi-select for export, backup
and removal (removal confirms and names the cards). Import: drop anywhere, the Import button (file picker, many
files), or paste JSON. Import errors appear as rows with the reason and a dismiss button.

### 5.2 Editor tabs

- **Character:** name, nickname, description, personality, scenario, example messages, system prompt, post-history
  instructions, creator notes, tags, creator, character version. Long text uses CodeMirror with a macro highlighter
  for the V4 macros; an unknown `{{…}}` gets a soft underline. A token estimate (characters ÷ 4, labelled
  "estimate") per field.
- **Greetings:** first, alternate and group-only greetings as reorderable items (drag, or Alt+↑/↓), "make first",
  add, delete.
- **Lorebook:** book settings, then a virtualised entry list with search over keys, comment and content and an
  enabled filter. The entry pane: keys, secondary-key conditions, enabled, insertion order, priority, regex and case
  flags, the decorator controls of §6.1, and `content` with a toggle between the form and the raw CodeMirror view;
  both edit the same `DecoratorLine[]` (§3.1). Add, duplicate (fresh id), delete and reorder entries.
- **Raw JSON:** read-only; "Edit raw" validates JSON and the V4 schema before applying, as one undoable edit.
- **Original:** source form, container, payloads found, fingerprint, converter version; "Download original",
  "Reset", "Re-upgrade". Re-upgrade shows each differing field side by side with "take this" per field and
  "take all".

### 5.3 Review panel

Changes grouped by step; mechanical changes collapsed; judgements expanded with before/after (inline text diff for
strings, value view for structures) and Accept / Reject / Edit, where Edit offers the change's alternatives as
presets. Losses in their own section with where each value was kept. Clicking a change opens its field. Footer:
"Accept all in this step", "Export decisions", "Finish review" (enabled when nothing is pending).

### 5.4 Problems panel

`validate()` diagnostics sorted by severity, each linked to its field, refreshed about 300 ms after edits stop;
quick fixes where a lint rule provides one.

### 5.5 Export dialog

Format (JSON / PNG / CHARX; lorebooks JSON only) and provenance on or off. A warning, not a block, when judgements are
pending or errors remain. One card downloads `<base>.v4.<ext>`; several download as one zip. Per-card write failures
are listed; the others still export.

### 5.6 Accessibility

Every control has a label; panels are keyboard-navigable (Radix focus management); state is never shown by colour
alone.

## 6. Error handling

| Situation | Behaviour |
|---|---|
| A file can't be read | its own import-error row with the reason; other files continue |
| A storage write fails | card stays in memory, save state `failed`, banner offers backup |
| IndexedDB unavailable (e.g. `file://` in some browser) | `MemoryStore` with a persistent banner |
| A panel throws | an error boundary per panel; the message offers "Back up workspace" |
| Export of one card fails | listed in the dialog; the rest export |
| Edit raw is invalid | errors inline; nothing applied |
| Second tab | read-only with a notice and "take over" |

The page sets a Content Security Policy that allows only its own files and `blob:` / `data:` URLs (inline for the
offline build), so a stray request fails in the browser instead of sending card data.

## 7. Testing

- **workspace (Vitest, `MemoryStore` and `IdbStore` on `fake-indexeddb`):** import (including duplicates and
  failures), edit / undo / redo, a property that undoing every edit returns the imported card, reject equals
  `alternatives[0]`, finish review, reset, re-upgrade diff and take, export naming and per-card failures,
  backup → restore round trip, migrations, the single-tab lock, the failed-write path. A purity test as in core.
- **core additions:** a fast-check property that `serializeRun(parseRun(c))` returns `c` byte for byte for any
  content, and that editing one line re-emits only that line; argument shapes for every known decorator; diff and
  `takeDiff` round trip (`apply(a, takeDiff(e))` for every entry gives `b`).
- **components (Vitest + Testing Library):** decorator form ↔ raw view sync, review actions, greetings reorder.
- **Playwright, Chromium and Firefox, against both builds** (the static folder served locally, and `ccedit.html`
  opened from `file://`): import a PNG, a V3 JSON and a lorebook; resolve a judgement; edit a field and undo; reload
  and see the edit persisted, or the memory banner where the browser refuses `file://` storage; export JSON, PNG and
  CHARX and validate each download with the core; back up and restore. Every run fails on any request beyond the
  page's own files.
- **No write-back:** a test fails if the built bundle calls `showSaveFilePicker`, `showOpenFilePicker` with write
  access, or `createWritable`.

## 8. Order of work

1. Spike kept as a test: IndexedDB from `file://` in Chromium and Firefox, and the single-file build loading a
   worker-free page with the core.
2. Core: decorators (table, parse, serialize) and diff.
3. Workspace: stores, import, edits and undo, review, original operations, export, backup / restore, lock.
4. Web shell: layout, card list, import, banners, lock notice.
5. Character and Greetings tabs with CodeMirror.
6. Lorebook tab with decorator controls.
7. Review and Problems panels.
8. Raw JSON and Original tabs, re-upgrade diff, export dialog, backup / restore UI.
9. Both builds, Playwright suite, no-network and no-write-back checks, README.

## 9. Open questions

None blocking. The spike (step 1) decides whether either browser needs the memory fallback from `file://`; the design
handles both outcomes.
