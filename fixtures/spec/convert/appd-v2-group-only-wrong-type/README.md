# appd-v2-group-only-wrong-type

<!-- sections: ../../../specs/v4/SPEC.md -->

A V2 card with a `group_only_greetings` that V2 doesn't have (Appendix D, "A V2 card"; packages/CHOICES.md, "V2").
`expected.json` is the V3 card; §13 is not applied.

Steps, in order:
1. `spec` becomes `chara_card_v3` and `spec_version` `"3.0"`.
2. `group_only_greetings` is `5`, not an array. It becomes `[]`, and the 5 is reported `dropped`, rule `Appendix D`, at `/data/group_only_greetings`.

Reported: `/data/group_only_greetings`, `dropped`, rule `Appendix D`.
