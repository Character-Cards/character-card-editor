# Character Card Editor, phase 16: the reference's fourth audit and the third audit's lows

Status: design, approved 2026-11-27 ("Start phase 16 now").
Parent specs: the main spec and phases 10–15. Everything there still holds unless this document changes it.

## 1. Goal and scope

ccedit re-copies character-card-specs at 6db1481 (fourth audit fc93362, third-audit lows 6db1481; the specs session
holds main there until the copy is done) and adopts every rule those commits add that ccedit does not already make.
The cross-check holds it there. Three phase 15 follow-ups join it.

**Binding rules carried over:** permissive reading and strict writing, as far as practical; nothing lost silently;
extras on by default keep output schema-valid; extras off follows the reference exactly, apart from listed `[§1.2 …]`
exceptions; no network; core purity; zip limits on every path; nothing quadratic in input size.

## 2. What ccedit adopts

1. **Asset paths, round two (CHOICES "CHARX, asset paths").** In `packages/core/src/asset-path.ts` and everywhere it is
   used (writers, the card folder writer, read notes, export step 10): `CONIN$` and `CONOUT$` are device names; the
   characters `<>"|?*;` are refused; `assetPathKey` is `NFC(lower(upper(NFC(path))))` (é/É and ς/σ are one file); a
   new `folderClash` refuses a path used both as a file and as a folder (`a` and `a/b.png`; `card.json/x.png`);
   `unsafeEmbeddedUri` checks the uri as given and trimmed.
2. **Reading limits (CHOICES "App readers, entry limit", "CHARX, damaged archives", "CHARX, size limit", Known limits
   "Longest PNG text").** World Info and Agnai imports refuse more than 50,000 lorebook entries ("more than 50000
   lorebook entries"); a CHARX with more than 1,000,000 directory entries is refused ("bad ZIP: more than 1000000
   entries"); a ZIP64 extra field too short or outside the file, and a deflate stream with no final block, are
   refused (check ccedit already does; the new container fixtures decide); a PNG tEXt chunk longer than the longest JS
   string gets no text and is skipped.
3. **Conversion (CHOICES "Step 3, schema", "V2", "V1 with data").** toV4: an `assets` that isn't a list is dropped and
   reported at `/data/assets`; an item that isn't an object is dropped and reported at its index. toV3 (ccedit's
   `v4AsV3`): a `use_regex` present but not boolean becomes `false`, reported dropped, rule "Appendix D". V1 with
   `data`: missing or wrong-typed required fields of `data` get their defaults, the wrong-typed ones reported dropped at
   `/data/<field>`. Extras-on repairs still run first; originals kept.
4. **Writers (CHOICES "JSON", "Writing, numbers").** Writers refuse a value that isn't an object ("a card is a JSON
   object"), any BigInt and a boxed number (including a cross-realm boxed NaN) with WriteError, matching the
   reference's messages. Fixes the phase 15 BigInt follow-up.
5. **Phase 15 follow-ups.** A staleness test for `validate/v4-parts.generated.ts` (compare parts against a runtime
   compile on sample values); generate only the parts the code uses if that shrinks the file; with extras on, a
   `creator_notes_multilingual` key such as `fr_FR` is renamed by the tag repair before step 4 drops anything (repairs
   first), unless the cross-check shows the reference result must differ — then it stays and is listed.
6. **Re-copy and fixtures.** New convert, container and write cases pass; known lists stay strict both ways.

**Out of scope:** BYAF; Python-only changes; the reference's CI and Dependabot changes.

## 3. Tests and docs

Focused tests per item, red then green; spec suites and cross-check strict; README notes new user-visible refusals
(entry limit, archive entry limit, the new path rules); BEYOND-SPEC updated; main spec §13 gets a phase 16 item; this
design gets a §6 "Plan rulings" at the end.

## 4. Order of work

1. Re-copy 6db1481; list the differences.
2. Asset paths round two.
3. Reading limits.
4. Conversion and writers.
5. Follow-ups, docs, release check.

## 6. Plan rulings

1. `;` is not refused in asset paths: the vendored code and CHOICES refuse only <>"|?*; the specs note's ";" was punctuation.
2. Phase 16 stays at 6db1481; the reference's dcf1632 (fifth audit) goes to the next re-copy, since re-copying mid-phase would move every task's baseline.
3. use_regex coercion is in Appendix D (V2→V3); V4→V3 export already matched exportV3's "V3X step 12".
4. A boxed finite number is written as its number; only a boxed non-finite number is refused, as the reference does.
