# appd-v2-missing-fields

<!-- sections: ../../../specs/v4/SPEC.md -->

A V2 card that lacks most of the fields V3 requires of `data`, and holds one as `null` (Appendix D, "A V2 card";
packages/CHOICES.md, "Appendix D, schema"). `expected.json` is the V3 card; §13 is not applied.

Steps, in order:
1. `spec` becomes `chara_card_v3` and `spec_version` `"3.0"`; `group_only_greetings` is added as `[]`.
2. The V3 schema pass gives each required field of `data` that is missing its default (§2.3): `""` for the eight
   texts, `[]` for `alternate_greetings` and `{}` for `extensions`. `tags` is `null`, which is read as absent,
   and gets `[]`.

Nothing is reported: a missing field and a `null` hold nothing to lose.

The input fails the V2 schema on purpose; `input-tolerated.md` says why.
