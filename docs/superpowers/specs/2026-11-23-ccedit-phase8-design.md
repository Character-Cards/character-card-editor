# Character Card Editor, phase 8: V3.1 round trip, lint off the autosave path, and the backlog

Status: design, approved section by section on 2026-11-23.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–7 specs. Everything there still
holds unless this document changes it. The backlog items come from the phase 4–6 review ledgers (kept outside the
repository); each is restated here so this document stands alone.

## 1. Goal and scope

- **V3.1 round trip** (§2): the phase 4 known limitation — a deleted V4 field that the upgrade derived from a source
  extension comes back after V4 → V3.1 → V4.
- **Lint off the autosave path** (§3): the workspace summary stops running warning-only rules.
- **The backlog** (§4): every deferred minor from phases 4–6 not already fixed, grouped by area.

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently; no network; one
editing tab and the phase 2 editing rules; core purity.

**User decisions (2026-11-23):** all ledger minors; the V3.1 round-trip fix; lint off the main thread. The npm
repository URL waits until the repository has a remote.

## 2. V3.1 round trip

- **Record.** A lift step that builds a V4 field from a source extension names it in a `derived` list on the object
  that holds the field, so the record moves with that object: the card's `data.extensions.ccedit.derived` gets
  `"variables"` (built from `extensions.risuai.defaultVariables`); a lorebook entry's `extensions.ccedit.derived` gets
  `"decorators"` (its leading decorator run, built from the entry's SillyTavern extension fields, Appendix F). Each
  list is sorted and de-duplicated; entry reordering and id renames need no bookkeeping.
- **Down-conversion.** For each name in a `derived` list, `v4AsV3` writes the V3.1 source extension from the current
  V4 value; when the V4 value is now absent (deleted by the user: no `variables`, or an entry with no leading decorator
  run), the source extension is dropped with an `info` change ("variables removed in V4; RisuAI's defaultVariables not
  written", "decorators removed in V4; SillyTavern settings not written"). Objects with no `derived` entry — fields
  never lifted (Appendix F off, a rejected judgement) — keep today's behaviour: the source extension is carried
  unchanged. `derived` itself is a ccedit record and is not written to V3.1 output except under
  `extensions.ccedit.v4` as today's kept-V4 data.
- **Older cards.** A V4 card with no `derived` record behaves exactly as today.
- **Limit.** An entry whose own decorator lines conflict with its SillyTavern settings gets no record (the author's
  run wins), so a decorator removed from such an entry comes back in V3.1 as today.
- **Foreign records.** Only the lift makes a `derived` record: one found in a file that is not a V4 card is dropped
  with an `info` change and kept under `extensions.ccedit.original`.
- **Tests.** The two mutation exclusions in `roundtrip-v31.test.ts` are removed (the property now covers deleting
  `variables` and removing entry decorators); golden checks that a plain conversion's V3.1 output is unchanged; an entry's
  `derived` survives reordering the entries.

## 3. Lint off the autosave path

- Each `LintRule` declares `maxSeverity: Severity` (`"error" | "warning" | "info"`), the highest it can report; a
  test checks each rule's diagnostics never exceed it.
- `validate(doc, kind, { only: "errors" })` runs the schema and only rules whose `maxSeverity` is `"error"`.
- The workspace `summarize()` (autosave) uses `{ only: "errors" }`; the Problems panel keeps running every rule in the
  validation Worker; CLI `validate` unchanged.
- Tests: the summary's error count is unchanged on the golden corpus and on every lint fixture; `summarize()` on a
  card with a 20,000-entry lorebook finishes under 1500 ms.

## 4. The backlog

Each behaviour change is test-first; test-only items add the missing test.

### 4.1 Core

1. `baseNameFor`: the 80-code-point cut never separates a base letter from its combining marks; a leading standalone
   combining mark is dropped.
2. `unresolved-judgement`: the `#1` rule is stated once in its regex; a deleted real key ending `#n` (n ≥ 2) no longer
   points the warning at a sibling key.
3. `kept-v4` `inOwnNamespace`: `*` matches only a list index (`/^\d+$/`), not any segment.
4. Card folders: unknown keys in `ccedit-folder.json` or its `source` are a `bad-meta` problem; a text marker may not
   target `picture.png`, `card.json`, `book.json`, `ccedit-folder.json` or anything under `assets/` (`bad-marker`);
   `packFolder` rebuilds `binaries.assets` in the order unpack wrote them (recorded in `ccedit-folder.json`), so CHARX
   bytes are stable; `packFolder` reports an on-disk path containing a control character (`bad-marker`).
5. `remote-image-link`: a `>` inside a quoted attribute before `src` no longer ends the tag scan.
6. `repeated-text`: a total budget of 2,000,000 characters across all places; past it, remaining places are not
   checked and one `info` diagnostic says so.
7. Tests: World Info entries without `uid` whose keys collide (`"7"`/`"007"`) are renamed and recorded; a V1-like object
   with a string `name` and an empty `entries` object detects as `st-world-info` (the accepted rule), losing nothing.
8. Phase 7 residual: the 1500 ms wall-clock assertion in `packages/core/test/voxta.test.ts` (the 10k-collision test)
   goes; `final-wave.test.ts` already covers that work with a 5000 ms bound.

### 4.2 Workspace

1. `#hasOriginal` renamed `#requireOriginal`; `backup()` computes `originOf` once.
2. Restore: a format-1 backup ignores a record's `origin` (reads as imported); `extractedFrom` is accepted only when
   `origin` is `"extracted"` (otherwise that card fails with a reason).
3. Undo: the both-steps-replace-the-picture fallback never undoes a step another pending undo has claimed (it returns
   `false` with a notice instead of silently doing nothing); redo entries are counted once in the history budget; an
   undo with nothing to undo returns `false` without waiting for the queue when no operation is queued.
4. Tests: read-only `createBlank` / `extractLorebook` leave the store unchanged; a non-array `entries` gives
   `ExtractError("no-entries")`; the reload-during-write test asserts `WorkspaceError`.

### 4.3 Web

1. Export dialog: Export stays disabled until the embedded-icon check has settled; `ExtractError` messages come from a
   static map, not a per-render instance; a failed reload is not cached for the dialog's life (the next toggle
   retries); tests for the PNG-forced fallback and an embedded-icon PNG export.
2. Validation client: timeouts no longer chain (one shared deadline per replacement Worker; queued requests fail
   together if it also hangs). Apply decisions: `busy` cleared in `finally`. Scripts tab: no ref write during render
   (keys assigned in an effect or a reducer).
3. PWA: a failed install deletes the partial `ccedit-<hash>` cache it created.
4. Picture dialog: the focus return target is captured from the click that opened it (Safari and Firefox on macOS
   don't focus clicked buttons), falling back to the list row by card id when the virtual row has unmounted; the bytes
   refresh if the card's picture changes while open.
5. Folder import: progress ("Reading the folder… N files") and Cancel while a dropped folder is walked.
6. Tests: Book-name typing is flushed before Extract; component tests for sort by problems and source form; a fixed
   per-import test clock in `sort.test.tsx`; `vi.spyOn(URL, …)` instead of mutating the global in `picture.test.tsx`.

### 4.4 CLI

1. Packaging: `--version` is defined at bundle time from `packages/cli/package.json` (`version.ts` no longer a bump
   point; the equality test with `CORE_VERSION` stays); `pack-smoke` removes its temp folder on failure too and sets
   an old mtime on the input before running; the bundle finds licence texts through package resolution, not a
   `../core/node_modules` path.
2. Folders: a folder target that is a link to a directory holding an input refuses the whole run (as other
   output-holds-input cases); each temp subdirectory is `lstat`-checked before writing into it; `..` in an operand is
   resolved on the real path; the "filled" wording becomes "an existing empty folder is replaced".
3. `diff`: folder read problems are reported before `packFolder` runs (no duplicates); any non-`FolderError` from
   `packFolder` exits 2 with its message; the unused `FileChange` export goes.
4. Tests: `--image` reached through a symlink and a hard link is refused as an input; the `not-a-file` problem code
   (a FIFO); the order of refused operands in the summary; `diff`'s code-point cut, embedded assets (`assets/`,
   `assets/__asset/`) and lorebook-vs-lorebook entry matching.

### 4.5 Docs

README lines are 120 characters or fewer.

### 4.6 Left as designed (stated, not changed)

- Two folders with the same name in different places share `--force` provenance (phase 5 §4, as `export`'s file-name
  rule).
- `remote-image-link` caps its scans at 200 characters of alt text and 1000 of tag body (the trade-off that fixed the
  7.5 s adversarial case).
- `Uint8Array.fromBase64` is within the supported browsers (current and previous Chrome, Edge and Firefox).

## 5. Order of work

1. Core: `derived` record and down-conversion (§2).
2. Core and workspace: `maxSeverity`, `only: "errors"`, summary (§3).
3. Core backlog (§4.1).
4. Workspace backlog (§4.2).
5. Web backlog (§4.3).
6. CLI backlog (§4.4), README (§4.5), main §13 phase 8 entry, final verification.

## 6. Open questions

None blocking.
