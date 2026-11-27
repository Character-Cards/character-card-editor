# appd-v2-list-items

<!-- sections: ../../../specs/v4/SPEC.md -->

A V2 card with keys V2 doesn't have and V3 defines, holding items V3 refuses (Appendix D, "A V2 card";
packages/CHOICES.md, "Appendix D, schema"). V2 allows any value under a key it doesn't define, so the input is valid.
`expected.json` is the V3 card; §13 is not applied.

Steps, in order:
1. `spec` becomes `chara_card_v3` and `spec_version` `"3.0"`.
2. The V3 schema pass reads each list item by item, as `toV4` does (§2.3, §13.2 step 2), so that the card keeps
   through V3 what it keeps when converted straight to V4:
   - `group_only_greetings` (`["Evening, all.", null, "Lamps are lit.", 5]`): the `null` and the `5` become `""`. A
     greeting keeps its place, since a locale's greetings follow the list by index (§6.2).
   - `source` (`["https://example.com/mirel", null]`): the `null` is left out.
   - `nickname` is `null`, which is read as absent.
   - `creator_notes_multilingual`: the key `de` is `null` and is left out; the key `french` is not two letters, which
     V3 requires, and is dropped. `fr` stays.

Reported, each `dropped` by §2.3: `/data/group_only_greetings/3`, at the item's index in the input, and
`/data/creator_notes_multilingual/french`. The `null`s are read as absent and are not reported.
