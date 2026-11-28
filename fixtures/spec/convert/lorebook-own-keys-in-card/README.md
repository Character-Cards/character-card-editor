# lorebook-own-keys-in-card

<!-- sections: ../../../specs/v4/SPEC.md -->

A V3 card whose `character_book` has keys named `character_book` and `assets` (§13.2 step 6, §13.4; packages/CHOICES.md,
"A lorebook's own keys"). V4 gives a lorebook neither, so they are the book's own keys and are kept as they are
(§3.4), though V4 would refuse both values in a card's `data`: a `character_book` that is text, and an `assets` with
an item that is no object and an asset whose `type` is empty.

Steps, in order:
1. The label: `spec` becomes `chara_card_v4`, and `spec_version` `"4.0"` (§13.2 step 1).
2. The book has no entries to convert (§13.4); its own `character_book` and `assets` are copied.

Lossless.
