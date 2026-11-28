# lorebook-own-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

A `lorebook_v3` file whose `data` has keys named `character_book` and `assets` (end of §13.4; packages/CHOICES.md,
"A lorebook's own keys"). V4 gives a lorebook neither, so they are the book's own keys and are kept as they are
(§3.4): `character_book: {}` gets no `entries` or `extensions`, and `assets: "cover.png"`, which a card's `data`
could not hold, is not dropped.

Steps, in order:
1. The label: `spec` becomes `lorebook_v4`, and `spec_version` `"4.0"` is added (§8).
2. §13.4 for the one entry: it already has its `use_regex`, `enabled`, `insertion_order` and `id`.
3. The book's `name` and its own `character_book` and `assets` are copied.

Lossless.
