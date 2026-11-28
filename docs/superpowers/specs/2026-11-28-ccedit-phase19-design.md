# Character Card Editor, phase 19: the reference's seventh audit

Status: design, approved 2026-11-27 ("Phase 19 after 18": copy the seventh audit once phase 18 is merged).
Parent specs: the main spec and phases 10–18. Everything there still holds unless this document changes it.

## 1. Goal and scope

ccedit re-copies character-card-specs at 70658ea (seventh audit 12f915a, 70658ea; the specs session holds main there
until the copy is committed) and adopts every rule those commits add that ccedit does not already make. The cross-check
holds it there. The reference now has 645 fixtures (18 new); schemas are unchanged. The phase 18 known limit on
`Binaries.assets` joins it.

**Binding rules carried over:** permissive reading and strict writing, as far as practical; nothing lost silently;
extras on by default keep output schema-valid and never refuse what extras off accepts; extras off follows the
reference exactly, apart from listed `[§1.2 …]` exceptions; a V4 input is read as it is; no network; core purity; zip
limits on every path; nothing quadratic in input size, in time or memory.

## 2. What ccedit adopts

1. **Containers (CHOICES "CHARX, size limit", "PNG chunks", "CHARX, damaged archives").** A CHARX holds at most
   100,000 ZIP entries ("bad ZIP: more than 100000 entries"); a reader keeps at most 100,000 PNG card chunks ("bad PNG:
   more than 100000 card chunks"), both down from 1,000,000; a deflated entry whose packed size passes its declared size
   plus a quarter plus 1,024 bytes is refused ("bad ZIP: <path> has more compressed data than its declared size
   allows"). The writers build both card texts before reading the picture, so a BigInt or non-finite number is
   reported before "not a PNG".
2. **Conversion (CHOICES "Appendix D, schema", "toV3, asset names", "Step 3, schema", "Loss reports").**
   - toV3 fills missing required `data` fields, unreported, in toV4's order.
   - toV3's main renames no longer change what `extensions.asset_info` says: items follow a renamed asset (changed), a
     `variant_of` naming the icon written `main` follows it, an item named `main` that described no icon is dropped;
     the icon written `main` is the first non-variant.
   - toV4 reports a V3 or `lorebook_v3` `data` that is no object at `/data`, dropped, §2.3; an `asset_info` value
     replacing an asset's own `lang` or `variant_of` is reported dropped, §13.3.
   - A string list with more than 1,000,000 bad items is refused before any loss is built, with the budget's error.
3. **V3 export step 10 (CHOICES "V3 export, main names").** A `variant_of` that would come to name another asset than
   in the input is dropped and reported; when an icon is written `main`, every icon's `variant_of` naming its old name
   becomes `main` (changed).
4. **Validation and API (CHOICES "Validation errors").** For a card past 20,000 values, the first error under a map is
   the map's first refused key; null options read as no options; a revoked-Proxy getter never makes a never-throw
   function throw. ccedit's Ajv validators stay as generated; results must equal the reference's.
5. **Binaries.assets (phase 18 known limit).** Building `Binaries.assets` from long file-supplied names stays linear.
   Prefer an internal change that keeps the public shape; if the shape must change, change it once across core, web,
   cli and workspace, with a note in BEYOND-SPEC.
6. **Re-copy and fixtures.** The 18 new fixtures (export refusals and variant_of cases, World Info and Agnai refusals,
   convert cases) and every changed case pass; known lists strict both ways. BYAF fixtures stay out of scope.

**Out of scope:** BYAF; Python-only changes.

## 3. Tests and docs

Focused tests per item, red then green; cost tests for the new caps (just over each cap refused in under 1 s; 3,000
names of 16,400 characters read in under 1 s); README notes the new refusals; BEYOND-SPEC updated (the known limit
removed or restated); main spec §13 phase 19 item; this design gets §6 "Plan rulings".

## 4. Order of work

1. Re-copy 70658ea; list the differences; tell the specs session the copy is committed once reviewed.
2. Containers and writer order.
3. Conversion.
4. V3 export step 10, validation and API.
5. Binaries.assets.
6. Remaining differences, docs, release check.

## 6. Plan rulings

1. Task 2 owns the asset names in the lift's toV3, Task 3 the V3 export's step 10; §2.2 and §2.3 name both.
2. `validate` keeps ccedit's throwing contract: it passes on what a value given in code throws, as the web worker
   relies on; the reference's never throws (BEYOND-SPEC). The revoked-Proxy rule of §2.4 holds for the functions that
   never throw.
3. A `variant_of` naming an asset the export skips comes back naming nothing: V4 ignores it, the reference keeps it.
4. Validation's quadratic `inlined` (the reference's audit7 V1) was fixed in Task 3, which owns `validate`, since §1
   binds "nothing quadratic".
5. The public shape changes once (§2.5): `Binaries.assets` and `FolderFiles` are `ReadonlyMap<string, Uint8Array>`, and
   `NameMap`, `NameSet` and `MAX_ZIP_ENTRIES` are exported, since an object with long keys can't be read in linear
   time. The writers still read the old object form at run time; a key that is not a string is refused (`bad-path`;
   `bad-marker` in the folder writer).
6. The order of a card's binaries depends on the store (`IdbStore` key order, `MemoryStore` insertion order), and with
   it the CHARX member order, the order of losses for files left out, and the names in a case-clash message. It is
   documented, not changed: nothing is lost and the main icon is picked from `data.assets`.
7. The workspace writes backups and the multi-card export with its own `zipEntries`, from a list of members, not
   fflate's object of paths. Past 65,535 members it writes ZIP64's end record, so restore reads the true count; a
   member, an offset or a directory of 4 GiB or more is refused.
8. The CHARX writer keeps refusing more than 65,535 files or 4 GiB, as the reference's `charx.js` does; ccedit reads a
   CHARX of up to 100,000 entries. A backup of more than 100,000 files or more than 2 GiB of files
   (`BACKUP_MAX_EXPANDED`, the limit restore reads with) is refused when it is made (Task 5), so nothing is written
   that can't be restored.
9. A sidecar's pending change ids are kept in a `NameSet` when undo and redo put review state back (Task 5): a crafted
   backup's ids aren't length-capped.
10. Tests that passed alone but timed out under the machine's load (10 to 14 from other sessions) have explicit
    timeouts of at least 20 s (Task 5). The cost tests whose bounds ran within 2 times of their limit under load time
    a run against one 4 times its size instead (`test/helpers/cost.ts`, final fix wave): linear passes under 8 times,
    a quadratic gives about 16, and a loose 20 s guard replaces their absolute bounds.
11. Parked, pre-existing: `{spec: NaN, data}` with no name is refused as "looks like a card's data" where the reference
    returns it unchanged; a value given in code to `liftJson` past the depth limit gets the budget's error, not
    `TOO_DEEP`, which a file can't reach; ccedit's PNG reader words its messages differently from the reference's (the
    codes agree).
12. Parked: character-card-specs `d12645c` (inflater speed-ups ccedit already has, and Python-only changes; no spec,
    schema or fixture change) waits for the next re-copy; phase 19 stays at `70658ea`.
13. User decision carried from phase 18: merging phase 19 needs asking again ("merge on green" was given for phase 18
    only).
14. Final review M3 was fixed though it predates phase 19: Accept all of a step asked the pending array once per change
    (`pendingInStep`, and each decision's undo record), so a lorebook of 50,000 judgements of one step cost their
    number squared. The pending ids go in one `NameSet` per call, as §1's "nothing quadratic" binds. M1 (the decisions
    file's pending ids) and M2 (the multi-card export's output names) are name sets too.
15. Parked (Task 5 review M2): `withDecisionStates` still sets and deletes on its decisions object, keyed by change ids,
    one lookup per undo step. A crafted backup's long keys make each lookup cost their number, but the steps are
    bounded by the history's length.
16. A backup that one card alone puts past 100,000 files or 2 GiB, or whose encoded member name passes 65,535 bytes, is
    refused with a `BackupError` that names the card, not "back up fewer cards" (final review N1, N4).
17. Parked (final re-review R1): two web tests ("typing in Name", "Accept first commits pending typing") flake under
    load. The shared test lock's 500 ms timeout lets a worker stall make the field read-only, so user-event drops keys.
    The test lock can't simply wait longer, because taking the editor role waits that long; a stub lock for UI tests is
    later work. A real user needs a 3 s stall, and then sees the field read-only with drafts kept.
18. Parked (final re-review R2, R3): the lint ratio tests don't assert that their large input is under the 200,000
    character cap; the one-card 2 GiB check counts the whole backup's manifest, so a card within about 30 KB of the
    limit can be refused when it would fit alone.
19. Resolved after phase 20 (items 17 and 18): the test locks read one clock that counts a pause of the test worker as
    at most 100 ms (`apps/web/test/helpers.tsx`, `testNow`; `test-lock-clock.test.tsx` shows a real-time lock reading a
    700 ms pause as a stall and a test lock not), so no stub lock was needed; the lint cost tests check each input
    against the 200,000-character scan cap (`scanned`), and the greeting test gives each pattern its own input within
    it; and a card's own backup limit counts a manifest of its own id.
