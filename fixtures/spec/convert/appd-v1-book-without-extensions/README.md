# appd-v1-book-without-extensions

<!-- sections: ../../../specs/v4/SPEC.md -->

A file with the six V1 fields at the top level and a `data` object whose lorebook has no `extensions`, and whose
entries lack fields V3 requires (Appendix D, last paragraph; packages/CHOICES.md, "Appendix D, schema"). The V1 schema
says nothing of `data`, so the input is valid. `expected.json` is the V3 card; §13 is not applied.

Steps, in order:
1. `data` is taken as the card's fields. The top-level fields equal their `data` values, so nothing is reported.
2. The V2 steps: label `chara_card_v3` / `"3.0"`, `group_only_greetings: []`, and `use_regex: false` on each entry.
3. The V3 schema pass. The lorebook gets `extensions: {}`. Each entry gets the fields V3 requires and it lacks, as
   §13.4 step 1 gives them for V4: `enabled: true`, `insertion_order: 0`, `extensions: {}`, and for the empty entry
   `keys: []` and `content: ""` too.

Lossless: a missing field given its default is not reported (§2.3). Both entries stay, as they do in `toV4`.
