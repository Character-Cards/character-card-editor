# Character Card Editor, phase 9: macro tidy and layout lint

Status: design, approved section by section on 2026-11-24.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–8 specs. Everything there still
holds unless this document changes it.

## 1. Goal and scope

- **Macro tidy** (§2): `{{User}}`, `{{ CHAR }}` and broken spellings (`{user}`, `{{char_name}}`) are tidied at upgrade
  and at export, and reported by a lint rule with a quick fix.
- **Layout lint** (§3): five rules for lorebook entries that never fire or fire on everything, example dialogue
  without `<START>`, a card with no greeting, and entries with no text.

**Evidence.** A survey of 1,605 distinct cards (`../SillyTavern/data` and `~/Downloads/Chub`, read only, 2026-11-24)
found: broken `{{char}}`/`{{user}}` spellings in 19 cards; entries with no keys that are not constant in 102 (632
entries; one card has 93 of 95); keys such as `I`, `me`, `it`, `%` in 120; example dialogue without `<START>` in 135;
no greeting at all in 42; empty entries in 122. Case-only spellings (`{{User}}`) were in 69 cards.

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently; no network; core
purity; the phase 2 editing rules.

**User decisions (2026-11-24):** case variants are tidied at upgrade and at export, with a lint quick fix in the
workspace; broken spellings are a judgement at upgrade; near-misses of `char` and `user` (`{{char_name}}`,
`{{har}}`) count as broken; no general "unknown macro" rule.

## 2. Macro tidy

### 2.1 What SillyTavern accepts

SillyTavern's macro registry (`public/scripts/macros/engine/MacroRegistry.js`, checked at SillyTavern 06bde939f) looks
names up in lower case, and its lexer skips whitespace inside the braces. So `{{User}}`, `{{CHAR}}` and `{{ user }}`
all work; they are untidy, not broken. `{{char_name}}`, `{user}`, `{{user}` and `[[char]]` are shown as written.

### 2.2 `tidyMacros`

A core function `tidyMacros(text: string, cardName?: string): { text: string; fixes: MacroFix[] }`, where each
`MacroFix` is `{ at: number; before: string; after: string; kind: "case" | "broken" }` (`at` is the UTF-16 offset in
the input). Only `char` and `user` are ever produced. Text inside Markdown code spans (`` `…` ``) and fenced blocks
(```` ``` ````) is left alone.

- **case:** `{{` optional whitespace, `char` or `user` in any case, optional whitespace `}}`, when it is not already
  exactly `{{char}}`/`{{user}}` → the lower-case form with no whitespace. Whitespace inside the brackets is allowed only
  for the `{{…}}` form: `{ user }` and `[[ char ]]` are left alone.
- **broken**, each → `{{char}}` or `{{user}}`:
  - one brace missing or a wrong bracket, in any case: `{char}`, `{{char}`, `{char}}`, `{{char]`, `{{char}]`,
    `[[char]]`. A single-bracket `[char]` is not included: it is ordinary Markdown or PList text.
  - near-miss names inside `{{…}}`, compared in lower case: `char_name`, `charname`, `character`, `chars`, `user_name`, `username`, `users`,
    `persona_name`; and any name at Damerau–Levenshtein distance 1 from `char` or `user` (`har`, `chr`, `cahr`,
    `uesr`, `use`, `usr`) that is not a SillyTavern macro name (the registry's names and aliases at 06bde939f, kept as a
    constant in core: `chat` is not one, so it counts; `time`, `date`, `random` and so on are never touched).
  - `{{X}}` where X equals the card's `name` case-insensitively (after trimming) → `{{char}}`.
- Fixes never overlap; the text is scanned once, left to right; a 200,000-character text is handled in linear time.

### 2.3 Upgrade

In the existing placeholders step (main §13.2 step 7, beside `<BOT>`/`<CHAR>`/`<USER>`), over the same texts (card
fields, greetings, lorebook entry content, localisations):

- **case** fixes: one `mechanical` change per field: "{{User}} and {{CHAR}} became {{user}} and {{char}}." (the
  message names the spellings found, at most three, then "and N more").
- **broken** fixes: one `judgement` per field, applied provisionally, whose one alternative restores the field as it
  was ("keep as written"); message: "{user} and {{char_name}} look like {{user}} and {{char}}; they were changed."
  `--guesses reject` and rejecting in Review restore the original text.
- Documents that are already V4 are not rewritten at upgrade (as today for `<USER>`); export and lint cover them.
- `system_prompt` and `post_history_instructions` get case fixes only, as in lint (§2.5): creators write about macros
  there.
- Entry content (and its localisations' content) that the SillyTavern entry conversion (Appendix F.1) patches gets
  case fixes only: case fixes run before Appendix F, broken fixes after it and only on texts no judgement patches, so
  no two judgements patch overlapping paths. Lint `macro-spelling` still reports the broken spellings left there.

### 2.4 Export

- Web: the export dialog gets a **Tidy macros** checkbox, on by default, beside the provenance one. CLI `export` gets
  `--tidy-macros yes|no` (default `yes`).
- It applies **case** fixes only, to the written output only: the workspace copy and the original are unchanged. The
  export report lists each field changed ("Tidied macros in /data/first_mes: {{User}} → {{user}}").
- With `--target v31` or `v4+v31`, the V3.1 output is tidied the same way.

### 2.5 Lint `macro-spelling`

- **case** → `info`: "{{User}} works, but is usually written {{user}}." Quick fix: tidy that field's case fixes.
- **broken** → `warning`: "{user} isn't a macro; frontends show it as written. Did you mean {{user}}?" Quick fix:
  apply that field's broken fixes.
- One diagnostic per field and kind, naming the first spelling and "and N more".
- Checked texts: as §2.3; in `system_prompt` and `post_history_instructions` only case spellings are reported.

## 3. Layout lint

Each rule is one file under `validate/rules/`, registered in `RULES`. None reports `error`, so none runs on the
autosave path (phase 8 §3).

1. **`entry-never-triggers`** (`warning`): an enabled entry with no non-blank key, no `@@additional_keys`, not
   `constant`, no `@@activate`, and not `extensions.vectorized`: "This entry has no keys and isn't constant, so it
   never comes into the chat." One quick fix, "Use its name as a key": `keys` becomes `[name]`, else `[comment]`
   (whichever is non-blank first); an entry with neither has no fix. Disabled entries are not reported.
2. **`entry-key-too-common`** (`warning`): one diagnostic per key that matches almost every message: a key (trimmed,
   case-insensitive) in a fixed list of common English words (pronouns, articles, auxiliaries, conjunctions, `you`,
   `yes`, `no`: the list is in the rule file), or a key of exactly one character drawn from Latin, Greek or
   Cyrillic letters, digits, punctuation or symbols other than emoji (two-character keys such as `PC` are not reported
   on length). Letters of any other script (Han, Hiragana, Katakana, Hangul and so on) and emoji (`💟`, `❌`) are never
   reported on length. Entries with `use_regex` are left aside.
   "The key "it" matches almost every message, so this entry comes in nearly all the time." No fix.
3. **`examples-without-start`** (`info`): `mes_example` has non-blank text and no `<START>` anywhere in it (any case,
   inline or doubled counts): "SillyTavern reads example dialogue as blocks that each begin with <START>; this has
   none, so it's read as one block." Quick fix: insert `<START>\n` at the top.
4. **`greeting-empty`** (`info`): `first_mes` is blank and no alternate greeting is non-blank: "The chat starts with no
   message from the character." No fix.
5. **`entry-empty`** (`info`): an entry whose content after its leading decorator run is blank: "This entry adds no
   text when it fires." No fix.

## 4. Tests

- `tidyMacros`: a table of spellings (each case form, each broken form, near-misses, the card-name form, SillyTavern
  macro names left alone, code spans and fences left alone, overlapping candidates), and a 200,000-character text
  under 500 ms.
- Upgrade: a V2 card with case and broken spellings gives one mechanical and one judgement change per field;
  rejecting the judgement restores the text; a V4 input is not rewritten.
- Export: output tidied, workspace copy unchanged, the option off leaves the text as is, V3.1 output tidied; the web
  dialog's checkbox and the CLI flag.
- Each lint rule: firing and quiet fixtures, each quick fix applied, `maxSeverity` respected (the existing fixture
  check).
- The six rules together on a card with a 20,000-entry lorebook stay within the phase 8 §3 bound for the full lint run.
- Corpus check (manual, before merge, not in CI): the survey re-run with the new rules over the two folders; a sample
  of each rule's hits read, aiming at no false positives for the warnings.

## 5. Docs

The main spec's rule table gets the six rows; README's Problems list names them; the export sections (web and CLI)
describe **Tidy macros**; main §13 gets a phase 9 entry.

## 6. Order of work

1. `tidyMacros` and the SillyTavern macro-name constant (§2.1–2.2).
2. Upgrade step (§2.3).
3. Export option, web and CLI (§2.4).
4. `macro-spelling` (§2.5).
5. The five layout rules (§3).
6. Docs, corpus check, final verification (§4–5).

## 7. Open questions

None blocking.

## 8. Plan rulings

- `creator_notes` is not a macro text in V4 (main §10.2), so no class checks it.
- `LintRule.fix` gives one fix per diagnostic: `entry-never-triggers` offers "use its name (else comment) as its key"
  only; an entry with neither has no fix.
- Export with `--format folder` (an editing form) is not tidied.
- The plan fixes the exact messages; the wording in §2–3 is illustrative.
- `entry-key-too-common` flags length only for a one-character key; the word list holds the two-letter English
  words (`go`, `up` among them), so `PC`, `tv`, `PE`, `Jo` and `VF` stay quiet (corpus check).
- `examples-without-start` counts `<START>` anywhere in `mes_example`, as SillyTavern splits on it wherever it stands.
- Upgrade runs case fixes before Appendix F and broken fixes after it, skipping any text a judgement already patches
  (entry content Appendix F.1 converts), so no two judgements overlap (§2.3).
- Upgrade fixes only case in `system_prompt` and `post_history_instructions`, as lint does (§2.3, §2.5).
- Whitespace inside the brackets counts only for the `{{…}}` form; `{ user }` and `[[ char ]]` are not fixed (§2.2).
- `entry-key-too-common` never reports a one-character emoji key (`\p{Extended_Pictographic}`); `+`, `$`, `=` are
  still reported (§3).
