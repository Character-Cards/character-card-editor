# lorebook-v3-data-wrong-type

<!-- sections: ../../../specs/v4/SPEC.md -->

A lorebook file whose `data` is a list (end of §13.4, §2.3; packages/CHOICES.md, "Step 3, schema"). A file is
converted as a card's book is.

Steps, in order:
1. The label: `spec` becomes `lorebook_v4`, and `spec_version` `"4.0"` is added. `data` is no object, so it is of
   the wrong type and read as absent (§2.3).
2. The book's required `extensions` and `entries` get their defaults.

Reported: `/data` (`dropped`, §2.3).

The input fails the lorebook schema on purpose; `input-tolerated.md` says why.
