# placeholders

<!-- sections: ../../../specs/v4/SPEC.md -->

`<BOT>`, `<CHAR>` and `<USER>` in any letter case (§13.2 step 7, §10.2).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `depth_prompt` and the `fr` locale move to `data`.
3. §13.2 step 6: the entry is converted (nothing to change).
4. §13.2 step 7: the tokens become `{{char}}` and `{{user}}` in the texts where V4 replaces macros: the §5.2 and
   §5.3 fields (`description`, `personality`, `scenario`, `mes_example`, `system_prompt`,
   `post_history_instructions`, `depth_prompt.prompt`, `first_mes`, `alternate_greetings`, `group_only_greetings`),
   lorebook `content`, and the locale's `description`.

Untouched: `<BOTS>` and `<START>` (not the exact tokens), `creator_notes` and the locale's `creator_notes`, the tag
`<BOT>` and the entry key `<BOT>` (not texts where macros are replaced).

Lossless.
