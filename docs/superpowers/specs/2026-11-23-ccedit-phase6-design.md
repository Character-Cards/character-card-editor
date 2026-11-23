# Character Card Editor, phase 6: sort, folder import and full-size pictures

Status: design, approved on 2026-11-23.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §"), `2026-11-22-ccedit-phase2-web-design.md`
("phase 2 §") and the phase 3–5 specs. Everything there still holds unless this document changes it.

## 1. Goal and scope

Three small additions to the web editor, from a comparison with ST-CardGen (a card generator with a card library):

- **Sort** the card list (§2).
- **Import a folder** of cards, read-only (§3).
- **View a picture full size** (§4).

**Binding rules carried over unchanged:** originals are never overwritten (no write-back API: `showSaveFilePicker`,
`createWritable`, `showDirectoryPicker`, read-write `showOpenFilePicker`); no network use with card data; one editing
tab at a time and every phase 2 editing rule (controls disabled read-only, failures shown through `useRun`).

**User decisions (2026-11-23):** these three features, from the ST-CardGen comparison; AI generation, a library that
moves or deletes files, and V2-only output are out.

Out of scope: packing a phase 5 card folder in the browser (§3 skips them), thumbnails larger than today's.

## 2. Sort the card list

- A **Sort** select beside the search box (`apps/web/src/list/CardList.tsx`): *Last edited* (newest first; the
  default, today's effective order), *Name* (A–Z), *Creator* (A–Z, cards with no creator last), *Problems* (most errors
  first, then most pending judgements), *Source form*.
- `sortSummaries(list, key)` in `apps/web/src/list/filter.ts` sorts `CardSummary` values only — no card is loaded —
  with `localeCompare(…, undefined, { sensitivity: "base", numeric: true })` for text, and ties broken by name, then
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
  (cards already imported stay). Duplicates (same sha256) and failures are reported per file exactly as today.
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

## 5. Error handling

| Situation | Behaviour |
|---|---|
| Storage unavailable for the sort choice | default order; nothing shown |
| A folder file can't be read | that file fails with its reason; the import goes on |
| The browser gives no directory entries for a drop | the dropped item is reported as "not a file or folder this browser can read" |
| Cancel during a folder import | stops before the next batch; the summary says how many were imported |
| Storage may be too small | confirm before starting |
| A picture that won't decode | the dialog says "This picture can't be shown" with its file size |

## 6. Testing

- Unit: `sortSummaries` for every key, ties and the composition with `filterSummaries`; the folder file selector
  (extensions, dot paths, card-folder subtrees) as a pure function over relative paths.
- Component (Testing Library): the Sort select and its persistence (including throwing storage); Import folder with a
  faked `webkitdirectory` FileList (batches, progress, Cancel, summary, read-only); the picture dialog (fit/100%, sizes,
  Escape, focus return, read-only).
- Playwright (Chromium, Firefox; both builds; network guard on): sort by name; import a fixture folder holding cards, a
  `.DS_Store` and a phase 5 card folder via `setInputFiles` on the directory input, and check the summary; open a
  picture full size and close it.

## 7. Order of work

1. Sort (filter.ts, CardList, persistence).
2. Folder import (selector, batching, progress/Cancel, drop of folders, storage check).
3. Full-size picture dialog (list thumbnail, Assets tab).
4. Playwright, README, main §13 phase 6 entry, final verification.

## 8. Open questions

None blocking.
