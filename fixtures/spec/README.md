# Fixtures

<!-- sections: ../specs/v4/SPEC.md -->

This folder holds the test fixtures for the character card specifications. Every fixture is synthetic, written for
this repository. None is taken from a real character or a real user.

Choices the reference libraries make where the fixtures are silent are listed in
[packages/CHOICES.md](../packages/CHOICES.md).

## Layout

```
fixtures/
  valid/<version>/*.json            cards that must validate against their version's schema
  invalid/<version>/*.json          cards that must fail validation
  invalid/<version>/*.expect.json   the expected failure for the card beside it
  convert/<case>/                   a conversion case: input, expected output and loss report
  containers/sources/*.json         recipes that build container files
  containers/*.png, *.charx, *.json built container files (generated; do not edit by hand)
  containers/*.expect.json          what a reader should find in a built container
  write/charx-paths.json            the asset paths a CHARX writer refuses and accepts
  apps/<reader>/<case>/             an app reader case: an application's file, the V3 output and the loss report
  apps/detect.json                  what detectApp returns for a set of inputs
```

## Version folders

The folder names under `valid/` and `invalid/` are these keys:

| Folder        | Schema                       |
|---------------|------------------------------|
| `v1`          | `schemas/v1/card.schema.json` |
| `v2`          | `schemas/v2/card.schema.json` |
| `v3`          | `schemas/v3/card.schema.json` |
| `v3-lorebook` | `schemas/v3/lorebook.schema.json` |
| `v3.1`        | `schemas/v3.1/card.schema.json` |
| `v4`          | `schemas/v4/card.schema.json` |
| `v4-lorebook` | `schemas/v4/lorebook.schema.json` |

Any other folder name is reported as an error.

## Invalid cases

Each file in `invalid/<version>/` needs an `.expect.json` file beside it, named with the same stem:

```json
{"reason": "name is required", "section": "data", "match": "'name' is a required property"}
```

- `reason` says in plain words why the card is invalid.
- `section` says which part of the card the problem is in.
- `match` is a substring that must appear in one of the validator's error messages. It is for this repository's own
  checker, which uses the pinned `jsonschema`'s wording. Other validators word errors differently, so a library's
  test asserts only that the file fails, not the message.
- `reader_accepts` is optional. `"reader_accepts": true` marks a legacy form that the schema rejects, because a
  conforming writer never writes it, but that a reader *MUST* still accept (V4 §3.6, §7.3). A library that reads
  cards must accept these files.

Everything in `invalid/` means "a conforming writer never produces this": the schemas describe what a writer
writes, not what a reader tolerates.

The checker fails the case if the card validates, if `match` appears in none of the errors, or if the expect file is
missing a field.

## Conversion cases

A conversion case lives in `convert/<case>/` and has four files:

- `input.json`: the card before conversion. It must validate against its own version's schema.
- `expected.json`: the card after conversion. It must validate against its own version's schema.
- `losses.json`: the report of what the conversion did to each part of the input.
- `README.md`: a short note on which conversion step the case tests.

`input.json` is a V1, V2, V3 or 3.1 card, or a `lorebook_v3` file. `expected.json` is the V3 card for a case that
stops at Appendix D, and the V4 card (or `lorebook_v4` file) for the others; each case's `README.md` lists the steps
it applies, in order.

A case whose input is a card as applications write it, and fails its schema on purpose, also has
`input-tolerated.md`, saying why. The checker then doesn't validate `input.json`; it still validates `expected.json`.

The loss report is a JSON array, sorted by `pointer`, then by `kind`, then by `rule`, each compared by Unicode code
point ([packages/CHOICES.md](../packages/CHOICES.md#the-loss-report)). That is Python's string order, not
JavaScript's default `sort` (UTF-16 code units, which puts a character above U+FFFF before one from U+E000 to
U+FFFF); and indices compare as text, so `/x/10` comes before `/x/2`. The checker verifies the order. Each entry has
exactly three fields:

- `pointer`: a JSON Pointer (RFC 6901) into the input card, such as `/data/character_book/entries/0/extensions/foo`.
  It must resolve in `input.json`.
- `kind`: one of:
  - `dropped`: the input value is gone from the output.
  - `kept`: the input value is still present in the output, but only inside `extensions`, unconverted.
  - `changed`: the input value is carried over with a different meaning that the specification states.
- `rule`: the specification section and step that governs the entry, such as `§13.4 step 5` or `Appendix D`.

An empty array (`[]`) means the conversion is lossless. The reference libraries produce exactly this shape.

What a report lists is a convention of the reference libraries, defined here (V4 §2.6). The specification says in
places that a converter reports something (§13.4 steps 4, 5 and 7, Appendix D); beyond those, a report lists an
input value whose meaning doesn't reach the output, and leaves out what is carried over:

- **Not listed:** a value moved to its V4 form (a 3.1 key, second keys that become decorator lines, a `position`
  that becomes `@@position`); a `null` dropped by V4 §2.3, which is read as absent, so nothing is lost; a missing
  field given its default; an empty `secondary_keys`; a value that both versions read the same way after it is made
  valid (a `talkativeness` of 1.5 becoming 1); and the other keys of `extensions`, which are kept as they are (§3.4)
  and are another application's data.
- **`dropped`:** a value gone from the output that nothing in the output stands for. For example a `position`
  removed with no line added for it; second keys dropped by §13.4 step 5 or 7; `creator_notes_multilingual` on a
  card with locales; an `asset_info` item that matches no asset; a field replaced by a decorator's value
  (`@@priority`) or by the text of `creator_notes_multilingual`; a V1 card's other top-level fields.
- **`changed`:** a value carried over with a different meaning that the specification states: a regular-expression
  key that §13.4 step 4 turns into plain text; a `rating` that the `nsfw` tag raises; `genders` that point-of-view
  tags override; a `depth_prompt.depth` that version 3.1 read as the default and V4 rounds down.
- **`kept`:** one of SillyTavern's entry settings that has a V4 form or a placement (V4 Appendix F.1), and that the
  conversion leaves in `extensions` unconverted: because the entry's own decorator won (§13.4 step 6), because its
  placement has no V4 equivalent (`extensions.position` 2, 3, 5, 6 or 7), or because §13.4 leaves it to a converter
  that follows Appendix F (`delay`, `exclude_recursion`, `prevent_recursion`). Its rule is `§13.4 step 6`.

The cases follow the specification's base path: where it says a converter *MAY* do more (read point-of-view tags on
a card without `user_pov`, follow Appendix F), they don't.

Example:

```json
[
  {"pointer": "/data/character_book/entries/0/extensions/position", "kind": "kept", "rule": "§13.4 step 6"},
  {"pointer": "/data/character_book/entries/0/secondary_keys", "kind": "dropped", "rule": "§13.4 step 5"}
]
```

## Container cases

A container case has a recipe in `containers/sources/<name>.json` and, after the build, a file
`containers/<name>.png` or `containers/<name>.charx`. The recipe shapes are:

```
{"kind": "png", "cards": {key: card, ...},
 "chunks": [{"keyword": "chara" | "ccv3" | "ccv4" | ..., "card": key, "compressed": false}, ...]}

{"kind": "charx" | "jpeg-charx", "cards": {key: card}, "card": key,
 "assets": ["assets/icon/images/main.png", ...]}

{"kind": "json", "cards": {key: card}, "card": key}
```

A recipe may also have `"raw": {key: base64}`. The bytes of that key are the card's JSON text, used in place of
`cards[key]` written as JSON: for what a JSON writer never writes, such as invalid UTF-8 or a byte order mark. When
the key is also in `cards`, that card is what a reader finds, and the checker verifies it: the bytes, repaired as
`packages/CHOICES.md` says ("JSON bytes", "Byte order mark"), must parse to it. A key that is only in `raw` is a file
that no reader can read.

Each `card` value names a key in `cards`. The builder produces the same bytes on every run and on every zlib version.
Do not edit the built files; change the recipe and rebuild.

Each container also has `containers/<name>.expect.json`:

```json
{"reads": "a", "via": "chara", "why": "the only card chunk in the file", "basis": "spec"}
```

- `reads` is the card key a correct reader should take, or `null` when it should take none.
- `via` is the chunk keyword the reader should use, or `card.json` for a CHARX file, or `null`.
- `why` says in plain words why the reader should choose that card.
- `warnings` is optional: the `warnings` of the `read` result, a list of texts like
  `invalid UTF-8 replaced in ccv3` ("Warnings" in `packages/CHOICES.md`). Absent or empty means none. It must be
  present exactly when the bytes of the card read had invalid UTF-8. `detect_warnings` is optional too: the same
  for `detect`, which lists a warning for every source whose text it repaired, read or not.
- `basis` says what decides the case, and is required: `spec` (the specification's text decides it), `inferred` (the
  specification implies it) or `convention` (outside the specification: how applications are observed to behave).
  A library *MUST* pass the `spec` cases. The reference libraries also follow the `inferred` and `convention` cases,
  as their own convention.

## App reader cases

An app reader case is the oracle for the readers of
[references/app-readers.md](../references/app-readers.md): every reference library must give exactly its output
and its loss report. It lives in `apps/<reader>/<case>/`, where `<reader>` is one of:

| Folder          | Reader | Input | Output in `expected.json` |
|-----------------|--------|-------|---------------------------|
| `st-world-info` | ST-WI  | `input.json`, a SillyTavern world info file | a `lorebook_v3` file |
| `agnai`         | AGNAI  | `input.json`, an Agnai character export | a V3 card |
| `byaf`          | BYAF   | `input.byaf`, a Backyard archive, built from `input.recipe.json` | a JSON array of V3 cards |

Each case has these files:

- the input. `input.json` is read as JSON text and never rewritten, so a case may hold what only the text can show:
  duplicate keys, `-0`, `100.0`. A BYAF case has `input.recipe.json` and the `input.byaf` it builds (see below).
- `options.json` (ST-WI only, optional): the reader's arguments, `{"name": ...}`, the book's name that SillyTavern
  takes from the file name.
- `expected.json`: the output, which must validate against `schemas/v3/lorebook.schema.json` or
  `schemas/v3/card.schema.json`. When the reader refuses the input, it is `{"error": "<message>"}` instead, with
  one of the messages the reference names for that reader, and `losses.json` is `[]`. (The library's result then
  has `error` set; ST-WI and AGNAI give the input back unchanged as `card`, BYAF an empty `cards`.)
- `warnings.json` (optional, BYAF only): the `warnings` of the result, a non-empty array of
  `invalid UTF-8 replaced in <entry name>` (packages/CHOICES.md, "JSON bytes" and "Warnings"), one for each JSON entry
  that was read with an invalid byte replaced, in the order the reader reads them. Absent means the result has no
  `warnings`. A refusal has none. The other readers' cases are text, which can't hold invalid UTF-8.
- `losses.json`: the loss report, in the format of [conversion cases](#conversion-cases), with these differences:
  `kind` is always `dropped`, `rule` is `ST-WI step N`, `AGNAI step N` or `BYAF step N` for the case's own reader,
  and no item is repeated. Each `pointer` must resolve in the input. For BYAF the input is the archive read as one
  object: each entry name is a key (one pointer token, so `characters/c1/character.json` is
  `/characters~1c1~1character.json`), and a JSON entry's value is its parsed content.
- `README.md`: what the case tests, and the reference steps applied, in order.

A BYAF recipe has the shape:

```
{"kind": "byaf", "entries": [{"name": "manifest.json", "json": value},
                             {"name": "...", "text": "raw text, written as UTF-8"},
                             {"name": "...", "base64": "raw bytes"},
                             {"name": "characters/c1/images/a.png", "picture": true}, ...]}

{"kind": "byaf", "raw_base64": "..."}     bytes that are not a ZIP archive
```

The entries are written in order, stored, with JSON values written compactly and each picture as the builder's
1×1 PNG. `text` and `base64` entries hold what a JSON value can't: broken JSON, a byte order mark, invalid UTF-8.
The checker rebuilds every recipe and fails a case whose `input.byaf` differs from it.

### The `detectApp` table

`apps/detect.json` pins what `detectApp` returns
([references/app-readers.md](../references/app-readers.md#telling-the-inputs-apart)):

```
{"cases": [{"file": "byaf/full/input.byaf", "expect": "byaf", "why": "..."},
           {"text": "not a card", "expect": null, "why": "..."},
           {"json": {"spec": null, "entries": {}}, "expect": "st-world-info", "why": "..."}, ...]}
```

Each row has exactly one input: `file`, a path relative to `apps/` whose bytes are the input; `text`, a string
passed as JSON text; or `json`, a parsed JSON value (never a string, which would be text). `expect` is
`"st-world-info"`, `"agnai"`, `"byaf"` or `null`, and `why` says why. The checker tests the table's shape, that each
file exists under `apps/`, and that no input repeats; each library runs the rows.

## Write cases

`write/charx-paths.json` is a table for the CHARX writer, `[{"path": ..., "refused": true|false}, ...]`. See
[`write/README.md`](write/README.md). The checker recomputes each `refused` from the rule in
`packages/CHOICES.md` ("CHARX, asset paths").

## Adding a case

1. Pick the folder for the case (`valid/`, `invalid/`, `convert/`, `containers/`, `apps/` or `write/`) and add the files
   described above.
2. Install the development requirements once: `pip install -r requirements-dev.txt`.
3. Rebuild the container files and BYAF archives if you changed a recipe:
   `python3 scripts/make-container-fixtures.py`.
4. Check the fixtures: `python3 scripts/check-fixtures.py`.
5. Check that the built containers match their recipes: `python3 scripts/make-container-fixtures.py --check`.

Both `check-fixtures.py` and `make-container-fixtures.py --check` run in continuous integration.
