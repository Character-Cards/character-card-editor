# Picture and Voice tabs: design

Date: 2026-12-04. Follows character-card-specs `10ce81a` (vendored in `aaa2f30`): V4 `picture_prompt` gained
`emotions` and per-family `engines` (SPEC.md §5.6, Appendix G; packages/CHOICES.md "Picture prompts").

## Goal

Let an author edit every part of `data.appearance`, `data.picture_prompt` and `data.voice` in the web editor,
without Raw JSON, see which prompt a picture application would choose, and get advice where a card departs from
§5.6's SHOULDs.

## Scope

In: two new editor tabs, a core helper that chooses a picture prompt, four advice-level lint rules, tests.
Out: hashing model files, translating weights between families, joining prompts, any change to lift or down
conversion, any change to the workspace API.

## 1. Tabs

`EditorTab` gains `"picture"` and `"voice"`. `CARD_TABS` order: Character, Greetings, Lorebook, Assets, Scripts,
Variables, Locales, Meta & rating, **Picture**, **Voice**, Raw JSON, Original. A lorebook file shows neither.

### Picture tab (`apps/web/src/editor/PictureTab.tsx`)

1. **Appearance**: the prose field, moved unchanged from the Meta tab (`/data/appearance`).
2. **For any model**: `positive` ("Draw"), `negative` ("Avoid") and **Expressions** (`emotions`).
3. **Engines**: one collapsible card per key of `engines`, in the card's key order. "Add engine" offers the
   Appendix G keys (each with its description and fallback), keys already present disabled, then "Custom…", which
   takes a lowercase name. Each card holds:
   - **Key**: renamed on commit; empty or taken is an inline error and is not committed. Renaming keeps the
     entry's position.
   - **Draw**, **Avoid**, **Expressions**: as at the top level, for this family.
   - **Model file**: `model.name`, `model.sha256`, `model.url`. Emptying all three removes `model`.
   - **LoRAs**: a list of `name`, `sha256`, `url`, `weight` (number); add, remove, move up/down. Emptying the
     list removes `loras`.
   - **Seed**: a whole number; empty removes it.
   - **Settings**: `SettingsRows` over every other key of the entry.
   - **Remove engine**. Removing the last engine removes `engines`.
4. **Preview**: see §3.

An entry that is not an object (schema-invalid) shows as one JSON row the author can fix or remove; it is never
dropped by an edit elsewhere.

### Voice tab (`apps/web/src/editor/VoiceTab.tsx`)

- `gender`, `age`, `pitch`, `pace` (selects, as today), `accent`, `description`: moved from the Meta tab.
- **Engines**: one card per key of `voice.engines`: key (renamed as above, any non-empty name), `SettingsRows`
  over the whole entry, remove. "Add engine" takes a name. A hint quotes §5.6: numbers for pitch or speed belong
  under an engine, and `pitch`/`pace` are not filled in from one engine's numbers.

### Meta tab

Keeps rating, content warnings, characters_adult, licence, user_pov, narration and the kept-original view. Loses
appearance, picture prompt and voice.

### Routing (`apps/web/src/state/selection.ts`)

`/data/appearance` and `/data/picture_prompt…` go to `picture`; `/data/voice…` to `voice`. Every field carries a
`data-path` so `fieldElement` focuses the deepest one (an engine card, a LoRA, a setting row).

### Shared components

- **`NamedMap`** (`apps/web/src/editor/NamedMap.tsx`): ordered name → text rows with add, rename, remove. The
  buffered name input and its checks (empty, taken) move here out of `VariablesTab`, which then uses it. Used for
  Expressions with an "Add" menu listing the eight §7.5 names not yet used, then "Custom…".
- **`SettingsRows`** (`apps/web/src/editor/SettingsRows.tsx`): ordered name → JSON value rows. A value is shown
  as text and read on commit: a finite number, else `true`/`false`, else text. A per-row "text" toggle keeps a value
  such as `5` as the string `"5"`; a string that would read as a number or boolean shows with the toggle on. An
  object, array or `null` shows as JSON text and must parse to be committed (inline error otherwise). Takes a set
  of reserved names it does not show and refuses as new names; for picture engines: `positive`, `negative`,
  `emotions`, `model`, `loras`, `seed`.

### Edits

Each commit is one undoable change built from the fresh card, as the existing fields do (`commit`/`setIn`,
buffered inputs registered for flush and discard, read-only respected). An edit replaces only the value it
names; sibling and unknown keys stay. A rename or reorder rebuilds the parent object with the same key order and
one new key. A container left empty by an edit (`emotions`, `engines`, `model`, `loras`, `picture_prompt`,
`voice`, `voice.engines`) is removed. A value of the wrong type is shown as found (text, or JSON) and is
replaced only when the author edits it.

## 2. Core

### `packages/core/src/pictures.ts`

Exported from `@ccedit/core`:

- `choosePicturePrompt(card: unknown, options?: { family?, sha256?, emotion? }): PictureChoice`, with
  `PictureChoice` as in the reference (`positive`, `negative`, `emotionText`, `source`, `engine`, `exact`, `model`,
  `seed`, `loras`, `settings`).
- `FAMILY_FALLBACK` (pony→sdxl, illustrious→sdxl, noobai→illustrious).
- `PICTURE_FAMILIES`: the Appendix G keys in table order, each with a one-line description and its fallback.
- `EMOTION_NAMES` (Appendix B readings) and `STANDARD_EMOTIONS` (the eight of §7.5).

Rules, as packages/CHOICES.md "Picture prompts": a file match wins over the family; the hash is trimmed and
lowercased, must be 10–64 hex characters, and matches a 64-character `sha256` it starts, any case; the first
matching entry in key order wins. The family is trimmed and lowercased and its chain followed to the first key
the card has; an unknown family is looked up as itself. A value that is not a non-empty string is absent: entry,
then top level, then `appearance` for `positive`. An entry that is not an object is skipped. An expression name
is trimmed and lowercased and looked up in the entry, then the top level, then its Appendix B reading in the
entry, then the top level. `seed` (whole, 0 to 2⁵³−1), `loras` (object items) and settings are returned only on a
file match; `model` for any chosen entry. Everything returned is a copy; the card is never changed.

This is an addition to core's exports; nothing changes for annwyl-workshop.

### Lint rules (`packages/core/src/validate/rules/`), registered in `lint.ts`, `maxSeverity: "info"`

| Rule | Fires when | Path | specRef |
|---|---|---|---|
| `picture-top-level-syntax` | top-level `positive`, `negative` or an `emotions` value holds a weight (`(x:1.2)`, `{x}`, `[x]`, `1.2::x::`), a quality or score tag (`masterpiece`, `best quality`, `high quality`, `score_9`, `score_8_up`…), or `<lora:…>`; one diagnostic per text, naming the first thing found | that text | §5.6 |
| `picture-engine-key` | a `picture_prompt.engines` key has an uppercase letter, or ends in a model file extension (`.safetensors`, `.ckpt`, `.pt`, `.gguf`); suggests the Appendix G key it lowercases to, or that a key names a family and `model` names the file | `/data/picture_prompt/engines/<key>` | §5.6, App. G |
| `expression-name` | a key of top-level or engine `emotions` is none of the eight; says its Appendix B reading if it has one, else that applications showing only the eight read it as `neutral` | that expression | §5.6, §7.5 |
| `lora-without-file` | a LoRA item has `weight` but none of `name`, `sha256`, `url` | that LoRA | §5.6 |

Schema errors (types, `sha256` pattern, `https://`, seed range) are not repeated.

## 3. Preview (`apps/web/src/editor/PicturePreview.tsx`)

Inside the Picture tab, collapsed by default. Inputs: family (a select of Appendix G keys, the card's own engine
keys, and free text), sha256 (whole or first 10+ characters), expression (the eight plus the card's own names, or
free text). Calls `choosePicturePrompt` on the current card and shows `positive`, `negative` and the expression
text, each labelled with its source ("engine sdxl", "top level", "appearance", or "nothing"), and, when `exact`,
the seed, LoRAs and settings. A hash under 10 hex characters shows "no file is matched by fewer than 10
characters". Read-only; it never edits the card.

## 4. Testing

- **Core**: `choosePicturePrompt` against every case of `fixtures/spec/pictures/choose.json`; a fast-check
  property comparing it with the vendored reference (`test/helpers/reference.ts`) on generated cards and options;
  each lint rule with cases that fire and cases that don't; `fixtures/spec/valid/v4/full.json` gets no
  diagnostic from the four rules.
- **Web** (vitest + testing-library, as `meta-variables.test.tsx`): each field writes its path as one undo step;
  unknown keys survive; renames that collide or are empty are refused; reorder of LoRAs; `SettingsRows` keeps
  number, boolean, text-toggled and JSON values, and refuses JSON that doesn't parse; emptied containers are
  removed; a non-object engine entry is shown and kept; the preview shows pony falling back to sdxl and an exact
  match's seed; `tabForPath` routes picture and voice paths; Variables still behaves after the `NamedMap` move.
- **E2E** (Playwright): add an sdxl engine with a model, a LoRA, a seed and a setting, export V4, re-import, and
  find every value.

## 5. Done when

`pnpm release-check` passes, the Meta tab no longer holds the moved fields, and no `picture_prompt` or `voice`
value needs Raw JSON to edit.
