# assets-input-index

<!-- sections: ../../../specs/v4/SPEC.md -->

Assets among `null` items, and an `asset_info` item whose `lang` is no language tag: every loss pointer resolves in
the input (packages/CHOICES.md, "Step 3, schema").

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2: the two `null` items of `assets` are read as absent (§2.3), without a report.
3. §13.3: `asset_info` moves to the asset with that `type` and `name`. `variant_of` is set on `smile`. `lang` is
   `"not a tag"`, which V4 refuses: it is not set, and is reported where the input has it.
4. The end of the conversion: the asset `neutral` has an empty `uri`, which V4 refuses, so it is dropped whole; the
   `alt` of `smile` is a number and is dropped.

Reported: `/data/extensions/asset_info/0/lang` (`dropped`, §13.3), and by §2.3 `/data/assets/3` and
`/data/assets/4/alt`, each at the asset's index in the input, which counts the `null` items.
