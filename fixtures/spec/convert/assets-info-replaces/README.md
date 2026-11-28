# assets-info-replaces

<!-- sections: ../../../specs/v4/SPEC.md -->

`asset_info` items for assets that have a `lang` or `variant_of` of their own (§13.3; packages/CHOICES.md,
"A 3.1 key over a V3 field"). V3 allows an asset keys of its own, and these two have V4 names.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2: the `null` item of `assets` is read as absent (§2.3), without a report.
3. §13.3: each `asset_info` item's `lang` and `variant_of` go to the asset with that `type` and `name`.
   - Item 0 gives `smile` `lang: "en"` and `variant_of: "calm"`. The asset had `"fr"` and `"neutral"`: the moved
     key wins, and each value it replaces is reported where the input has it, on the asset, at the asset's index in
     the input (which counts the `null` item).
   - Item 1 gives `wave` the `lang` it has already: nothing is lost.
   - Item 2 names `smile` again, with `lang: "de"`. It replaces the `"en"` item 0 gave, which is reported on item 0.

Reported, each `dropped` by §13.3: `/data/assets/4/lang`, `/data/assets/4/variant_of` and
`/data/extensions/asset_info/0/lang`.

The input fails the 3.1 schema on purpose; `input-tolerated.md` says why.
