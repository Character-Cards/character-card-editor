# Character Card Editor, phase 15: the reference's audit rounds

Status: design, approved in outline 2026-11-26 ("start the design now"; tasks start after the 7-day usage reset).
Parent specs: the main spec and phases 10–14. Everything there still holds unless this document changes it.

## 1. Goal and scope

ccedit re-copies character-card-specs at the reference's head when the tasks start (0435b11 at the time of writing;
the audits' commits so far: first audit 1582131, 995d6ec, 07a0e96, 6887551, 20aea26, cda6bd4, eaebb60, 5a09935; second
audit b2a980f, a146a00, c6ba2b3, c70732e, 44fb1c1, 6eef9b1, 845cfbc; third audit 0ddb408, 0435b11) and adopts every rule
those audits added that ccedit does not already make. The cross-check (phases 11–12) holds it there.

**Already in ccedit (no work):** zip overlap and oversize refusal; BOM kept in member names; the base64 and fingerprint
trims in linear time; a second key holding a line end dropped (Step 5, line ends); the 8 MiB card cap and step 9 in one
pass (master 9a50ae4); an empty IEND with a wrong CRC read; ZIP64 NaN sizes refused (phase 11).

**Binding rules carried over:** permissive reading and strict writing, as far as practical (the user's principle);
nothing lost silently; extras on by default keep output schema-valid; extras off follows the reference exactly, apart
from the listed exceptions; no network; core purity; zip limits apply on every path.

## 2. What ccedit adopts

1. **Asset paths (CHOICES "CHARX, asset paths").** Every writer (JSON, PNG, CHARX, and the V3 export's) refuses a card
   whose asset path or `embeded:` URI the reference's rule refuses: `:` anywhere; any Cc/Cf character (controls, bidi
   marks, zero-width, U+FEFF); a lone surrogate; a segment ending in `.` or a space; Windows device names; a path whose
   NFKC form fails the rule; two paths equal after NFC and A–Z folding; `embeded:` not followed by `//` and an accepted
   path without `%`. On read, such an asset is kept and marked unsafe (a loss-free note in the report). Export step 10
   skips such an asset and reports it dropped. Tested against `fixtures/write/charx-paths.json`.
2. **Numbers (CHOICES "Validation, numbers", "Writing, numbers", "Conversion, numbers").** A non-finite number
   (NaN, ±Infinity, JSON `1e400`) is read as absent and reported dropped at its pointer in conversion, export and app
   imports; more than 1,000 refuse the input; validation reports each as an error; writers refuse them. The walk keeps
   a parent link per object and builds paths only for bad numbers, and returns the input itself when nothing changes
   (the reference's b2a980f regression). A huge depth is written as digits.
3. **Schema drops (CHOICES "Step 3, schema", M4 and c6ba2b3).** On the extras-off path, values the V4 schema refuses are
   dropped and reported as the reference does (3.1 keys, locales, `creator_notes_multilingual` tags, entry locales, a
   card's own keys with V4 names, assets or entries whose required field is refused, an entry id `""`). With extras on,
   ccedit's existing repairs (phases 11 and 14) still apply first; what the repairs can't fix is dropped the same way,
   so extras-on output stays schema-valid. The `[§1.2 V4 repair]` known entries this makes equal are removed.
4. **Reading limits.** A CHARX card file over the cap is not inflated (declared size checked first); PNG: only the first
   tEXt chunk of each card keyword is parsed (later ones listed); validation stops collecting errors past 20,000 values.
5. **Re-copy and fixtures.** The new convert, export, container and write cases pass; the cross-check and its known list
   are updated (entries removed where the reference now agrees; new exceptions only with a ruling).

**Out of scope:** BYAF (ccedit has no BYAF importer); the reference's Python-only changes.

## 3. Tests and docs

Each item has focused tests (red then green) against the vendored library; the spec suites and the cross-check stay
strict; `docs/BEYOND-SPEC.md` loses the exceptions that become aligned and lists any new ones; main spec §13 gets a
phase 15 entry; README notes the user-visible refusals (unsafe asset paths on write, non-finite numbers).

## 4. Order of work

1. Re-copy at the reference's head; list today's differences.
2. Asset-path rule (read marks, writers refuse, export step 10).
3. Numbers (safe walk, conversion, validation, writers, depth digits).
4. Schema drops (extras off), with extras-on repairs first.
5. Reading limits, docs, release check.

## 5. Open questions

None blocking. If the reference changes again before the tasks start, the head at that time is used.

## 6. Plan rulings

Controller rulings made while the plan ran:

1. Task 0 copied 0435b11 (specs session confirmed clean and dist rebuilt).
2. The 10 test.fails in choices-conversion/choices-losses were rewritten to the drop behaviour by Task 3.
3. Task 2's timing test uses the reference's b2a980f shape (1,000,000 leaves, ~2 MB) instead of the plan's impossible "2 KB".
4. A V4 input is read as it is, not passed through the schema drop pass; "every lifted fixture schema-valid" applies to converted cards.
