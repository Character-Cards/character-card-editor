# appd-v2-asset-names

<!-- sections: ../../../specs/v4/SPEC.md -->

A V2 card with keys V2 doesn't have and V3 defines: two icons, neither named `main`, and an
`extensions.asset_info` that describes them (Appendix D, "A V2 card"; packages/CHOICES.md, "Appendix D, schema" and
"V3 export, main names"). V2 allows any value under a key it doesn't define, so the input is valid. `expected.json`
is the V3 card; §13 is not applied.

Steps, in order:
1. `spec` becomes `chara_card_v3` and `spec_version` `"3.0"`; `group_only_greetings` is added as `[]`.
2. The V3 schema pass: V3 takes two or more icons only when exactly one is named `main`. `portrait` is the first
   icon that isn't a variant (`portrait-de` has a `lang` and a `variant_of`, from item 1), so it is written `main`.
   A rename changes nothing that `asset_info` says, so that the card reads through V3 as it reads when converted
   straight to V4:
   - Item 0 describes `portrait` and gives it `lang: "en"`. It takes the new name and still describes that asset.
   - Item 1's `variant_of` named `portrait`. It is written `main` and still names that asset.
   - Item 2 is named `main`. No icon had that name, so it described none; left as it is, it would come to describe
     the renamed icon and give it `lang: "fr"`. It is dropped.
   - Item 3 describes a background. Nothing of a background is renamed here, and it stays as it is.

Reported by §2.3: `/data/assets/0/name`, `/data/extensions/asset_info/0/name` and
`/data/extensions/asset_info/1/variant_of`, each `changed`, and `/data/extensions/asset_info/2`, `dropped`.
