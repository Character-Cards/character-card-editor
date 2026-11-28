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
