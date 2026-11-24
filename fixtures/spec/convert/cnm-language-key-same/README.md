# cnm-language-key-same

<!-- sections: ../../../specs/v4/SPEC.md -->

`creator_notes_multilingual` without locales, with a key for the card's language whose text equals `creator_notes`
(§13.2 step 4).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.localizations.language` `de` becomes `language`.
3. §13.2 step 4: the map is removed. The `de` key is the card's language and its text equals `creator_notes`, so
   nothing changes for it. `en` becomes a locale holding `creator_notes`.

Lossless.
