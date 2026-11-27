# Character Card Editor, phase 17: the reference's fifth audit

Status: design, approved 2026-11-27 ("yes, start phase 17").
Parent specs: the main spec and phases 10–16. Everything there still holds unless this document changes it.

## 1. Goal and scope

ccedit re-copies character-card-specs at the commit the specs session names when its tree is clean (dcf1632, the
fifth audit's critical and high findings, or a later commit if it lands first; the specs session holds main until
the copy is done) and adopts every rule it adds that ccedit does not already make. The cross-check holds it there.
A few phase 16 follow-ups join it.

**Binding rules carried over:** permissive reading and strict writing, as far as practical; nothing lost silently;
extras on by default keep output schema-valid; extras off follows the reference exactly, apart from listed `[§1.2 …]`
exceptions; a V4 input is read as it is; no network; core purity; zip limits on every path; nothing quadratic.

## 2. What ccedit adopts

1. **Costs bounded by length (CHOICES "Validation, numbers", "Conversion, numbers", "Validation errors").**
   - Non-finite numbers: the input is refused also when the pointers to them total more than 1,000,000 characters
     (UTF-16 units; each token counts its length plus 1), with the reference's new message "more than 1000 numbers
     that are not finite, or more than 1000000 characters of paths to them" (`MAX_NON_FINITE_CHARS`). Applies in
     `packages/core/src/finite.ts` everywhere phase 15 applied the count.
   - Validation, full mode: errors are listed while pointer plus message text stays within 1,000,000 characters;
     past that a final item "more errors are not listed: their text passes 1000000 characters"; a single pointer longer
     than that becomes "an error at a pointer longer than 1000000 characters" at the root.
   - Code-point comparison without copying strings (the reference's `compareCodePoints`), used by validate and the
     loss sort.
2. **Asset checks (CHOICES "CHARX, asset paths").** ccedit's `folderClash` matches the reference's
   `folderClashes(paths)`: sort-based, the later path of each file/folder pair marked; each asset read once in the
   writers (the reference's `checkedAssets`); the folder-clash error raised after the per-asset checks, so the first
   problem reported matches the reference. Phase 16 follow-up joins: the folder writer names every clash, not only
   those its generic check misses.
3. **Conversion inputs not changed.** toV3/toV4 never change the caller's V1-with-data card; ccedit already works on a
   clone (phase 16 review) — a test pins it for every converter entry point.
4. **App readers (CHOICES "App readers, entry limit").** Whatever the new commit adds for ccedit's readers (World Info,
   Agnai); BYAF stays out of scope.
5. **Phase 16 follow-ups.** Generated-file headers name `tools/gen-validators.mjs`; the `refuses()` helper in
   charx-paths tests asserts the plain mismatch; the folder refusal test checks the path is named.
6. **Re-copy and fixtures.** New cases pass; known lists strict both ways.

**Out of scope:** BYAF; Python-only changes.

## 3. Tests and docs

Focused tests per item, red then green; timing tests for the length caps (an input just over each cap is refused in
under 1 s without building the paths); README notes the new refusals; BEYOND-SPEC updated; main spec §13 phase 17
item; this design gets §6 "Plan rulings".

## 4. Order of work

1. Re-copy; list the differences.
2. Length caps (non-finite paths, validation text, code-point compare).
3. Asset checks and phase 16 follow-ups.
4. Remaining differences, docs, release check.

## 6. Plan rulings

1. ccedit's compareCodePoints follows CHOICES' code-point order even where the reference's dcf1632 function disagrees (strings with lone surrogates only); a test pins the reference's current result; reported upstream.
2. A folder clash may be reported from both ends (the generic check names the folder end, folderClashes the later path); both are actionable; "once" means once per path.
3. Every root diagnostic uses `/`, including phase 15's too-many-non-finite error, which had used "".
