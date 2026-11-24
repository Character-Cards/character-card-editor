# appd-v1-with-data

<!-- sections: ../../../specs/v4/SPEC.md -->

A file with the six V1 fields at the top level and a `data` object as well (Appendix D, last paragraph). A reader
uses `data`. `expected.json` is the V3 card; §13 is not applied.

Steps, in order:
1. `data` is taken as the card's fields; the top-level fields are not read.
2. The V2 steps: label `chara_card_v3` / `"3.0"`, `group_only_greetings: []`.

The top-level `description` differs from `data.description`, so it is dropped and reported (Appendix D). The other
top-level fields equal their `data` values; nothing of them is lost, and they are not reported.
