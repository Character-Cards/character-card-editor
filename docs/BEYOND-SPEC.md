# What ccedit does beyond the spec

ccedit's core follows character-card-specs (commit `6574236`; "spec §" means its `specs/v4/SPEC.md`). The spec's
conversion rules (§13) are the base path: what every converter must do. This page lists what ccedit adds to it or
does differently. The spec's `fixtures/` (vendored in `fixtures/spec/`) test the base path.

`report.specLosses`, and so `ccedit upgrade --loss-report`, always describes the base path, even where the extras
below convert more, so the reports stay comparable with the spec's `losses.json` files. It covers V1–V4 cards and
lorebooks only: for another application's format (World Info, Agnaistic, RisuAI, Voxta) it is `[]`, since its pointers
would point into the V2 or V3 shape ccedit first reads that file as, not into the input.

## The extras

With `extras` on, which is the default for `liftFile`, `liftJson`, the command line and the web editor, ccedit makes
these readings. Passing `extras: false` to the core runs the base path alone. Each extra that changes a value is
recorded as a change in ccedit's own report (a judgement where the reading may be wrong), never in `specLosses`.

- **SillyTavern settings written as numeric text.** The spec's step 6 reads SillyTavern's settings when they are
  numbers. With extras on, ccedit also reads them written as text (`selectiveLogic`, `extensions.position` `"4"`,
  depth, role, probability) as Appendix F judgements.
- **The remaining Appendix F judgements.** The SillyTavern and RisuAI settings that Appendix F lets a converter read
  but the spec does not require, each shown as a judgement you can reject.
- **Point-of-view tags.** A tag such as `male pov` read into a missing `user_pov` (a judgement). An existing
  `user_pov` is still compared with the tags, as §13.3 says, with extras off too.
- **Macro tidy.** Case spellings of macros (`{{User}}`) written in their usual form, and broken spellings
  (`{user}`, `{{user}`, `[[char]]`) rewritten as a judgement.

## `extensions.ccedit`

ccedit keeps its own records under `extensions.ccedit`, which the spec leaves to extension authors: the provenance
of a converted card (`source`: the original's sha256, file name, form and converter version), the originals of
values a step dropped (`original`, so nothing is lost silently), the V4 fields a V3.1 copy has no place for (`v4`),
and the lists that stop a deleted field coming back through V3.1 (`derived`). The spec fixtures are compared with
every `ccedit` key removed. `--no-provenance` leaves out `source`.

## Stricter parsing

Where the spec's text is looser than ccedit's reader, ccedit refuses the odd spelling rather than guess:

- `talkativeness` as text must be a plain number: `"1_000"` is not read as `1000`.
- `@@priority` takes ASCII digits only: a number written in other scripts' digits is not read as a priority.

## CHARX after JPEG data

A CHARX archive that follows JPEG data (a picture with the archive appended) is read from the first `PK` signature
after the picture. That is the spec fixtures' convention.
