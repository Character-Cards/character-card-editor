# lorebook-v3-wrong-types

<!-- sections: ../../../specs/v4/SPEC.md -->

A lorebook file with wrong types (end of §13.4; packages/CHOICES.md, "Non-object items" and "Step 1"). A file is
converted as a card's book is.

Steps, in order:
1. The label: `spec` becomes `lorebook_v4`, and `spec_version` `"4.0"` is added.
2. §13.4 for each entry: the item `"x"` is not an entry and is removed, reported `dropped` at `/data/entries/0`
   (§2.3). In the other entry `keys` (`"k"`) is not an array and becomes `[]`, reported `dropped` at
   `/data/entries/1/keys`; `use_regex`, `enabled` and `insertion_order` are missing and take their defaults. Its `id`
   7 is kept.

The input fails the lorebook schema on purpose; `input-tolerated.md` says why.
