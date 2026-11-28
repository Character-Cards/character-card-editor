# refuse-too-many-entries

<!-- sections: ../../../specs/v4/SPEC.md -->

`data.character_book.entries` holds 50,001 items, one more than the export takes (packages/CHOICES.md, "Conversion,
item limits"). They are all `null`: a `null` item counts.

Steps, in order:
1. V3X step 1: more than 50,000 lorebook entries: refused, `more than 50000 lorebook entries`, the input given back,
   no losses
