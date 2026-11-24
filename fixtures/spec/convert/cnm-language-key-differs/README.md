# cnm-language-key-differs

<!-- sections: ../../../specs/v4/SPEC.md -->

`creator_notes_multilingual` without locales, with a key for the card's language whose text differs from
`creator_notes` (§13.2 step 4).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.localizations.language` `pt-BR` becomes `language`; there are no `locales`.
3. §13.2 step 4: the map is removed. Its primary language subtag is `pt`, so the `pt` key is not a locale; its text
   differs from `creator_notes`, so it becomes `creator_notes`. `en` and `fr` become locales holding `creator_notes`.

Reported: the old `creator_notes` dropped (it is replaced; by version 3.0's rule a reader of the map never showed it).
