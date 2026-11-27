# Character Card Editor, phase 18: the reference's fifth-audit lows and sixth audit

Status: design, approved 2026-11-27 ("Wait for the sixth audit": one phase copies both once the sixth audit is merged).
Parent specs: the main spec and phases 10–17. Everything there still holds unless this document changes it.

## 1. Goal and scope

ccedit re-copies character-card-specs at cbab27a (fifth audit mediums and lows b6ebf74; sixth audit 5bb6220, 9565fc1,
cbab27a; the specs session holds main there until the copy is committed) and adopts every rule those commits add that
ccedit does not already make. The cross-check holds it there. The reference now has 627 fixtures; schemas are unchanged.

**Binding rules carried over:** permissive reading and strict writing, as far as practical; nothing lost silently;
extras on by default keep output schema-valid; extras off follows the reference exactly, apart from listed `[§1.2 …]`
exceptions; a V4 input is read as it is; no network; core purity; zip limits on every path; nothing quadratic in input
size, in time or memory.

## 2. What ccedit adopts

1. **Containers (CHOICES "CHARX, damaged archives", "PNG chunks").**
   - CHARX entries are inflated by a decoder that refuses what zlib refuses (bad stored-block length, incomplete code,
     length symbol 286, …), so ccedit and the reference agree on the damaged-archive fixtures. ccedit ports the
     reference's MIT decoder into core (attributed), replacing fflate's `Inflate` on the read path; zip limits still
     apply as it streams. fflate stays for writing if ccedit writes with it.
   - PNG reading keeps at most 1,000,000 card chunks and, counted apart, 100,000 asset chunks, checked before anything
     is built for a chunk; an over-long keyword is no keyword.
   - PNG writing removes card chunks in any letter case; refuses a picture of more than 1,000,000 chunks or whose first
     chunk is not a 13-byte IHDR.
   - Reading marks an asset under a card file past `maxCardBytes`.
2. **Conversion (CHOICES "Appendix D, schema", "Step 3, schema", "Conversion, item limits", "Loss reports",
   "Validation, patterns").**
   - V1/V2 → V3 (ccedit's lift, extras off) makes the reference's hand-made V3 schema pass: lists read item by item, an
     entry missing required fields gets the §13.4 step 1 defaults, a lorebook without `extensions`/`entries` gets them
     unreported, `creator_notes_multilingual` read key by key, `source` dropped whole for a bad non-null item, a null
     read as absent and unreported.
   - toV4 drops a lorebook of the wrong type and defaults its `entries` and `extensions`; reports an asset at its input
     index, an `asset_info` `lang` that is no tag at `/data/extensions/asset_info/N/lang`, and a wrong-type
     `localizations` that step 4 replaces at `/data/localizations`.
   - A language tag longer than 255 characters is no tag (validate, accepts, toV4).
   - Converters and the V3 export refuse more than 50,000 lorebook entries or 50,000 assets, before depth and
     non-finite checks and before anything is built per item.
   - Loss budget: more than 1,000,000 losses or 16,000,000 characters of loss pointers refuses the input, with the
     reference's message, everywhere ccedit converts or imports (World Info, Agnai included). With extras on, repair
     notes count toward the same budget.
3. **V3 export (CHOICES "V3 export, main names").** Exactly one `main` icon; extra backgrounds named `main` become
   `main2`, `main3`, … reported changed, skipping names a `variant_of` uses; a `variant_of: "main"` that named no asset
   is dropped (also in toV3). The export checks the card before its URIs, and the CHARX writer the asset paths before
   the card's URIs.
4. **Paths and validation (CHOICES "CHARX, asset paths", "Validation errors").** The 8.3 names of the card files
   (`card~1.jso`-style) and `#` in an `embeded://` path are refused; path trims use index loops, never regexes that
   backtrack; validate's uniqueItems short path for genders/targets starts past 100 items; JSON depth measured on the
   text where ccedit parses text; the writers take bytes as the readers do (the reference's `bytesView`), within the
   brand check phase 17 added.
5. **Cost of the walks.** ccedit's depth, non-finite, clone and deep-equal walks keep one frame per level and no
   per-object entries (no `Map`/`Set` per object, arrays copied at their length), with the reference's fallbacks for
   shared or cyclic values; results unchanged. Names from a file are kept in a structure that does not hash long
   strings quadratically (the reference's `NameMap`/`NameSet`) wherever ccedit keys a map on file-supplied names.
6. **compareCodePoints.** The reference's fix for lone surrogates makes it agree with ccedit; the test pinning the old
   reference result flips to an equality test and phase 17 ruling 1 is closed.
7. **Re-copy and fixtures.** The seven new fixtures and every changed case pass; known lists strict both ways.

**Out of scope:** BYAF; Python-only changes; the reference's CI changes.

## 3. Tests and docs

Focused tests per item, red then green; cost tests for the budgets and walks (an input just over each cap is refused in
under 1 s; a walk of 20,000 nested objects allocates no per-object entries); README notes the new refusals; BEYOND-SPEC
updated; main spec §13 phase 18 item; this design gets §6 "Plan rulings".

## 4. Order of work

1. Re-copy cbab27a; list the differences; tell the specs session the copy is committed.
2. Containers.
3. Conversion.
4. V3 export, paths and validation.
5. Walks and name maps.
6. Remaining differences, docs, release check.
