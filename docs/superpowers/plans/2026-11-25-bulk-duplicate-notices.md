# Bulk imports: no per-file "already in the workspace" notices

Spec: the approved in-chat design of 2026-11-25 (bounded change), recorded in Task 1's spec edit below. Parent:
`docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md` §3.

**User decision (2026-11-25):** in bulk imports, duplicates are not listed one by one; the summary count is the
report. One- or two-file imports and pasted JSON keep the per-file notice with its Show button. Failures stay listed
per file in every import. No setting or checkbox.

## Global Constraints

- Web app only: `apps/web/src/list/ImportZone.tsx`. Nothing in `packages/core` or `packages/workspace` changes.
- "Bulk" means every import that goes through `inBatches` (a picked or dropped folder, or three or more picked or
  dropped loose files). The single-call path (`run`: one or two files, paste) is "small".
- The summary text (`folderSummary` in `apps/web/src/list/folder.ts`) is unchanged, including its duplicate count.
- Failure notices, card-folder notices and info notices are unchanged in every path.

### Task 1: Bulk imports stop listing duplicates

**Files:**
- Modify: `apps/web/src/list/ImportZone.tsx`
- Modify: `apps/web/test/folder-import.test.tsx`
- Modify: `docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md`

**Steps:**
1. Test first, in `apps/web/test/folder-import.test.tsx`: in the existing test whose summary is
   `"Imported 2 cards; 1 already in the workspace; 1 failed; 4 other files skipped"`, replace the assertion that
   `lib/dup.json`'s notice matches `/is already in the workspace/` with assertions that the "Import problems" list
   has no item containing `lib/dup.json` and no item containing `is already in the workspace`; the summary, the
   card-folder and the broken-file assertions stay. Add one test: three loose files picked through the Import button
   (the `inBatches` path), one of them already in the workspace → summary `"Imported 2 cards; 1 already in the
   workspace; 0 failed"` (whatever `folderSummary` produces for loose files; read it, don't guess) and no duplicate
   notice. Run them and see them fail.
2. In `ImportZone.tsx`, give `importBatch` an option (for example `{ listDuplicates: boolean }`) and build duplicate
   notices only when it is true. `run` passes true; `inBatches` passes false. The returned `ImportResult` is
   unchanged, so `inBatches`' tally still counts duplicates.
3. Leave the single-file and multi-item duplicate tests as they are (`apps/web/test/App.test.tsx` line ~46,
   `apps/web/test/items.test.tsx` lines ~51–54): they go through `run` and must still pass unchanged.
4. In the phase 6 spec §3, "How." bullet, replace "Duplicates (same sha256) and failures are reported per file
   exactly as today." with "Failures are reported per file as before; duplicates (same sha256) are counted in the
   summary only, not listed per file (2026-11-25). A one- or two-file import or a paste still lists a duplicate with
   its Show button."
5. Run `npx vitest run apps/web/test` and `pnpm typecheck`; both pass. Commit:
   `feat(web): bulk imports count duplicates in the summary instead of listing each`.

**Acceptance Criteria:**
- A folder import or a 3+ file import adds no "is already in the workspace" notice; its summary still counts them.
- A one- or two-file import and a paste still show the duplicate notice with Show.
- Failure and card-folder notices unchanged in every path.
- All web unit tests and the typecheck pass.

**Verify:** `npx vitest run apps/web/test && pnpm typecheck`
