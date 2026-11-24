# assets-risu-asset

<!-- sections: ../../../specs/v4/SPEC.md -->

`x-risu-asset` assets with `asset_info` items that name that type (§13.2 steps 3 and 5).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3 / §13.3: each `asset_info` item gives `lang` and `variant_of` to the asset with that `type` and
   `name`. The items name `x-risu-asset`, and match the two assets, which still have that type (step 3 comes before
   step 5). The item for `emotion`/`happy` matches no asset; it is ignored, and `asset_info` is removed.
3. §13.2 step 5: both `x-risu-asset` assets become `inline`.

Reported: the unmatched `asset_info` item dropped.

Not covered: assets in PNG chunks (`__asset:` URIs). They need a container, not a JSON fixture.
