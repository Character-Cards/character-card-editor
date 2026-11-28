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
     notes are counted under their own limits, twice the spec budget's (§6 ruling 2).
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

## 6. Plan rulings

1. A `variant_of: "main"` that names no asset is dropped by Task 2 in the lift (toV3) and by Task 3 in the V3 export;
   §2.2 and §2.3 name both.
2. With extras on, the repair notes have their own count, apart from the spec losses, under twice the spec budget's
   limits: 2,000,000 changes and 32,000,000 characters of change paths. A change that records the original of a value
   already counted as a spec loss does not count again, so the counter holds only the repairs the extras steps add on
   their own (re-review R1). The spec losses keep the reference's limits and message; the change counter has ccedit's
   own, "more than 2000000 repair notes, or more than 32000000 characters of their pointers". Extras on accepts every
   file extras off accepts; the exception, reachable only with a value given in code past the 8 MiB card cap, is more
   than 2,000,000 repair-only changes (R3). The same limits hold wherever changes are counted (the standalone lorebook
   export). A World Info file's and an Agnai character's dropped values count as the reference's losses, at their
   pointers into the file, extras on or off.
3. World Info and Agnai characters are checked for depth before the item limits, as the reference's app readers check
   them; the converters count the items first.
4. A bare V2 lorebook (and an Agnai memory book) is held to 50,000 entries, as a World Info import is; the reference
   converts neither.
5. The remaining maps keyed on file-supplied text (`original`, `placeAssetInfo`, the V3 assets used) moved to Task 4.
6. The V3 export's item limits and loss budget moved to Task 3, which throws `WriteError` for them.
7. The card export does not count its changes toward the budget, since each change pairs with a counted spec loss or is
   bounded by the item limits; the standalone lorebook export, where nothing pairs them, counts its changes (Task 5).
8. The folder writer holds only the binaries a card URI names to the `embeded://` rule; orphan binaries keep the
   asset-path rule, so the folder never refuses what the CHARX writer writes.
9. JSON depth measured on the text (§2.4) moved from Task 3 to Task 5.
10. For JSON text, the depth is measured on the text before anything else, as the reference's read does (it finds no
    card), so a too-deep card past an item limit is refused as too deep; the items-first order holds for a value given
    in code (Task 5; a Task 2 test updated).
11. A PNG reader keeps no object for a chunk that is no card or asset chunk (`readCardChunks`, the picture copied from
    the file's bytes); `readPng` and `readChunks` still return every chunk for the CLI's picture and the writers.
12. A directory entry's declared size doesn't count toward the archive's expansion limit, as in the reference.
13. fflate is a dev dependency of the core: the CLI bundle holds only @noble/hashes and the ported decoder, and its
    notice names only them.
14. `Binaries.assets` stays a plain object keyed on URIs, slow on very long names (3,000 of 16,400 characters read in
    6.5 s); changing it changes a public type, so it is a phase 19 candidate.
15. The PNG writer's `bad-png` refusal wraps a damaged picture's `bad-crc`; consumers read the message only, so it
    stays.
16. User decision, "once per path is fine": a folder clash may be reported from both ends, once per path, confirming
    phase 17 ruling 2; it holds for later folder writer changes.
17. User decision: the seventh audit (character-card-specs `70658ea`) goes to phase 19, after phase 18 merges; the specs
    session was told not to hold main.
18. User decision, "merge on green": after a clean final review and a passing release check, phase 18 is fast-forwarded
    without asking, then the specs session is messaged for phase 19.
19. The item limits and the depth of the value hold only the payload that is read (final fix wave): a too-deep payload
    in a PNG or CHARX is read as one that doesn't parse, as the reference reads it, so a V4 file is read as V4 whatever
    its ignored V3 companion holds; when none parses and one is too deep, the file is refused as too deep.
20. Every import that carries lorebook entries is held to 50,000 with the reference's text, before anything is built for
    an entry (final fix wave): RisuAI lorebooks and modules, Voxta books and a character's linked books together, an
    AICC card's worldbook and embedded original. An Agnai text-generation card carries none.
21. A workspace backup is restored with the core's zip reader and its limits, at most 1,000,000 entries and 2 GiB
    declared in all (a backup holds every card's files, and one asset may be 512 MiB); the workspace keeps fflate to
    write zips (final fix wave).
22. Backup restore reads each distinct manifest id once and ignores later repeats, a permissive reading of ccedit's own
    format; restore has no notes channel, so the repeats go unreported (re-review R2).
