# Character Card Editor, phase 13: imports from AICC (aicharactercards.com)

Status: design, approved 2026-11-25.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §"), the phase 2–12 specs, and in particular
`2026-11-23-ccedit-phase7-design.md` ("phase 7 §"), whose pattern for other applications' formats this phase follows.
Everything there still holds unless this document changes it. Phase 13 does not depend on phase 12 and can be built
before or after it.

## 1. Goal and scope

aicharactercards.com ("AICC") writes PNG cards whose `ccv3` and `chara` chunks hold, base64-encoded, a JSON document
in AICC's own format (`"spec": "aicc_card"`, `"spec_version": "1.0"`) rather than a V2 or V3 card. ccedit reads the
chunks and parses the JSON, then refuses it: "The file's JSON is not a character card or a lorebook." Phase 13 makes
these files import.

Evidence: 22 `.aicc.png` files in the owner's local download folder, all `aicc_card` 1.0, all with identical `ccv3`
and `chara` chunks. 13 of them carry the full V2/V3 card they were made from under `imported_from.original`; 9 do not.
They stay out of the repo (third-party content); §6 builds fixtures modelled on them.

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently (every key reaches
the V4 document, an `extensions` entry, or a recorded `loss`); no network; core purity.

**Out of scope:** writing AICC files (ccedit reads AICC, it never exports it); AICC JSON files outside a PNG are read
by the same detection, but no AICC container other than PNG is known or handled.

**User decisions (2026-11-25):** when an embedded original is present, build the card from it and raise a judgement
for each field the AICC document changes in substance (§4); for cards without one, fold AICC's split fields into the
card's text fields as judgements whose alternative keeps them in `extensions.aicc` only (§3).

## 2. The AICC document

As observed in all 22 files (every key present in every file unless a count is given):

```
spec: "aicc_card", spec_version: "1.0", id: uuid, aicc_id: uuid, aicc_version: {id, number}
imported_from? (13): {format: "chara_card_v2" | "chara_card_v3", source: "json", original: <a V2/V3 card>}
org? (13): {folder_id, tags[], favorite, collection_ids[], notes}
data:
  name, general_description, appearance, background_history, world_setting_context   (strings)
  personality: {core: string, behavior_rules: string[], speech_style: {tone, verbosity, format, patterns: string[]}}
  dialogue: {greetings: string[], dialogue_examples: string[], group_only_greetings: string[]}
  prompts: {system_prompt, post_history_instructions, depth_prompt: {text, depth, role}? (20)}
  world: {worldbook_name, worldbook_entries: V2 lorebook entries[]}
  metadata: {card_format: "AICC-Chat", char_ui_name, creator, notes, version, tags[],
             features? {aicc-site-card-id, card_type, spoiler_mode}, image_prompt_prefix?, image_negative_prefix?}
```

The PNG also carries `aicc_id` and `aicc-site-id` text chunks and an XMP `iTXt` chunk; these are not card chunks and
stay in the image as every other non-card chunk does today.

What AICC changes when it converts a V2/V3 card (all 13 files with an original, compared field by field):

- `metadata.notes`: AICC's own upload line is rewritten ("This card was uploaded to https://aicharactercards.com,
  please come back and rate…" becomes "This character was uploaded to aicharactercards.com", sometimes with "and was
  created with Rin Card Forge."), and a blank line may be added before it.
- `dialogue_examples`: the original `mes_example` split at `<START>`, markers removed, each part trimmed.
- `worldbook_entries`: entry fields rewritten lossily: `name` moved to `comment`, `id` renumbered, `priority`,
  `probability`, `case_sensitive` and `selectiveLogic` dropped from the entry's top level, and `position` changed
  (`after_char` became `before_char` in the one file whose book had `after_char` entries). Keys and content are
  unchanged.
- Description, personality, scenario, greetings, system prompt and post-history instructions are copied unchanged;
  `appearance` and `background_history` are empty.

## 3. The converter: `aiccCardAsV3`

A new lift step `packages/core/src/lift/aicc.ts`, `aiccCardAsV3(json, rec)`, registered in `lift.ts` beside
`voxtaCharacterAsV3` (`"aicc-card": (json, rec) => ({ read: aiccCardAsV3(json, rec), form: "v3" })`), turns the
AICC document into the V3 card shape (phase 7 §2.3); the existing steps then upgrade it to V4. Like the Voxta step, it
writes V4-only fields (`appearance`, `nickname`) straight into the V3 data, which the V3 lift keeps. Wrong-typed values are
read as absent with a `loss` change, as everywhere (main §11).

| AICC | V3 card (`data.`) | Change |
|---|---|---|
| `name` | `name` | — |
| `general_description` | `description` | — |
| `appearance` | `appearance` | — |
| `background_history` (non-empty) | appended to `description` after a blank line | judgement; alternative: `extensions.aicc` only |
| `personality.core` | `personality` | — |
| `personality.behavior_rules` (non-empty) | appended to `personality` as `Behaviour rules:` and one `- ` line each | judgement; alternative: `extensions.aicc` only |
| `personality.speech_style` (any part non-empty) | appended to `personality` as `Speech style:` and a `- Tone: …`, `- Verbosity: …`, `- Format: …` line for each non-empty part, then one `- ` line per pattern | judgement; alternative: `extensions.aicc` only |
| `world_setting_context` | `scenario` | — |
| `dialogue.greetings[0]` / the rest | `first_mes` / `alternate_greetings` | — |
| `dialogue.group_only_greetings` | `group_only_greetings` | — |
| `dialogue.dialogue_examples` | `mes_example`: each item as `<START>\n` + item, joined with `\n` | mechanical |
| `prompts.system_prompt`, `prompts.post_history_instructions` | same names | — |
| `prompts.depth_prompt` with non-empty `text` | `extensions.depth_prompt` `{prompt: text, depth, role}` | — |
| `prompts.depth_prompt` with empty `text` | `extensions.aicc.depth_prompt` | — |
| `world.worldbook_entries` (non-empty) | `character_book: {name: worldbook_name, entries}` | — |
| `metadata.creator`, `notes`, `version`, `tags` | `creator`, `creator_notes`, `character_version`, `tags` | — |
| `metadata.char_ui_name` (non-empty) | `nickname` (V4) | judgement; alternative: `extensions.aicc` only |

Every other key goes to `extensions.aicc` under its own name, keeping its path below `data` (`id`, `aicc_id`,
`aicc_version`, `org`, `imported_from` without `original` (§4), `metadata.card_format`, `metadata.features`,
`metadata.image_prompt_prefix`, `metadata.image_negative_prefix`, and any key not listed in §2). A folded or moved
value whose judgement is rejected is written to `extensions.aicc` at its own path. Unknown keys are kept, never
dropped.

The background fold and the nickname are one judgement each. Behaviour rules and speech style both rewrite
`personality`, so they are folded by ONE judgement ("AICC's behaviour rules and speech style were added to the
personality"); two judgements patching the same field would undo each other when both are rejected. A fold onto an empty target field writes the folded text alone, with no label for
background and with its label for rules and speech style.

The step records one `mechanical` change: "Read as an AICC card" (no original) or "Read as an AICC card; built from
the V2/V3 card it embeds" (§4).

## 4. Cards that embed their original

When `imported_from.original` is an object that `detect()` reads as a V2 or V3 card (forms `v2`, `v3`, `v3+3.1`,
`v2-labelled+3.1`; a V1 original has no `data.extensions` to keep the AICC document in and falls back as below):

1. The original is lifted through the ordinary path for its form, exactly as if it had been imported on its own.
2. `aiccCardAsV3` runs on the AICC document as well, with a recorder whose changes are discarded, giving the AICC
   reading of the card.
3. The two are compared field by field after the normalisations below. Each field that still differs becomes one
   judgement: "AICC's copy of ‹field› differs from the original it embeds", whose default keeps the original's value
   and whose alternative takes AICC's.
4. The AICC document, with `imported_from.original` removed, goes to `extensions.aicc`, so the original isn't stored
   twice.

Normalisations, which undo only what §2 lists AICC as doing on its own:

- **Creator notes:** on both sides, lines containing `aicharactercards.com` are removed, runs of blank lines collapse
  to one, and the result is trimmed.
- **Examples:** the original's `mes_example` is split at `<START>` (case-insensitive), markers removed, each part
  trimmed, empty parts dropped; compared with AICC's list, each item trimmed.
- **Greetings:** AICC's list compared with `[first_mes, ...alternate_greetings]` with empty strings dropped.
- **Lorebook:** entries compared in order by `keys`, `secondary_keys` and `content` only. A difference is an `info`
  change, not a judgement: AICC's entries aren't in V4 shape, so they can't be offered as the alternative; they stay
  in `extensions.aicc.data.world`.
- **Greetings** that differ are one judgement at `/data/first_mes` whose alternative sets both `first_mes` and
  `alternate_greetings`.
- **Description and personality:** compared with AICC's `general_description` and `personality.core`. AICC fields
  that have no counterpart in the original (`appearance`, `background_history`, `behavior_rules`, `speech_style`,
  `char_ui_name`) count as differing when non-empty, and their judgement's alternative applies the §3 fold.
- **All other mapped fields:** compared as strings after trimming; tags as sets.

When `imported_from.original` is present but is not an object, or `detect()` refuses it, the card is built from the
AICC document by §3 alone, the original is kept in `extensions.aicc.imported_from.original`, and an `info` change says
"The original card AICC embeds couldn't be read; built from AICC's copy instead".

## 5. Detection and the rest of ccedit

- `SourceForm` gains `aicc-card` (a card). `detect()` adds `case "aicc_card"` to its spec switch. A `spec_version`
  that isn't 1.x is still read, with an `info` change naming the version.
- The PNG reader is unchanged: it already prefers `ccv3` and decodes it; detection does the rest.
- `specLosses` is `[]` for this form, as for phase 7's forms.
- **Web:** nothing changes: the list and the "Source form" sort show the form name (`aicc-card`), as for every
  other form.
- **CLI:** nothing changes: `inspect` prints `form aicc-card`, and the first recorded change says whether the card was
  built from the embedded original.
- Re-upgrade and Download original work from the stored PNG as for every form.

## 6. Error handling

| Situation | Behaviour |
|---|---|
| `spec_version` not 1.x | read by §3/§4; `info` change naming the version |
| `imported_from.original` unreadable | §3 alone; original kept in `extensions.aicc`; `info` change |
| `data` missing or not an object | `ReadError("no-card", "This AICC file has no card data.")` |
| A wrong-typed value anywhere | read as absent; `loss` change; kept under `extensions.ccedit.original` (main §11) |
| `ccv3` and `chara` chunks hold different documents | `ccv3` wins, as today; no new rule |

## 7. Testing

- **Fixtures**, hand-built under `fixtures/apps/aicc/` with invented text, shaped like the real files:
  - `no-original.aicc.png`: every §3 field non-empty, including rules, speech style, background, `char_ui_name`, a
    non-empty depth prompt and a two-entry worldbook;
  - `original-unchanged.aicc.png`: an embedded V3 card and an AICC copy that differs only as §2 lists (rewritten
    upload line, split examples, a book whose entry was `after_char` with `position: before_char`);
  - `original-edited.aicc.png`: as above, plus a changed description and an added greeting in the AICC copy;
  - `original-broken.aicc.png`: `imported_from.original` a string.
- **Core:** detection of `aicc-card` and every existing form unchanged; each §3 row; the fold texts and their
  judgements, accepted and rejected; §4: `original-unchanged` produces no judgements and keeps the original's
  `after_char`, `original-edited` produces exactly two; the fallback; a property that every key of a generated AICC
  document reaches the card or `extensions.aicc`.
- **CLI:** `inspect` and `upgrade` on each fixture.
- **Playwright** (both browsers, both builds, network guard): import `no-original.aicc.png` and
  `original-edited.aicc.png`; both are listed, and the second shows its judgements in the Review panel.
- **Local check, not committed:** a script under `tools/` taking a folder argument runs `upgrade` over every
  `.aicc.png` in it and reports any failure; run against the owner's 22 files before the phase is called done.

## 8. Order of work

1. Core: `aicc-card` form, detection, fixtures.
2. Core: `aiccCardAsV3` and its judgements (§3).
3. Core: embedded originals, comparison and normalisations (§4).
4. Playwright; README (supported formats); main §13 phase 13 entry; the local
   check over the real files; final verification.

## 9. Open questions

None blocking. AICC's format is undocumented; if a public description appears, or a file with a `spec_version` other
than 1.0, the mapping should be rechecked against it.
