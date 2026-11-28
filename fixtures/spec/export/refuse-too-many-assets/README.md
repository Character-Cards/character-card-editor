# refuse-too-many-assets

<!-- sections: ../../../specs/v4/SPEC.md -->

`data.assets` holds 50,001 items, one more than the export takes (packages/CHOICES.md, "Conversion, item limits").
They are all `0`: an item counts whatever it is. The card has no lorebook, whose entries would be counted first.

Steps, in order:
1. V3X step 1: more than 50,000 assets: refused, `more than 50000 assets`, the input given back, no losses
