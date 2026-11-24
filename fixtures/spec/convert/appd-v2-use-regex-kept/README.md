# appd-v2-use-regex-kept

<!-- sections: ../../../specs/v4/SPEC.md -->

A V2 card whose lorebook entry already has `use_regex: true`, with keys that are all of the form `/pattern/flags`.
Applications write the field on V2 cards, though the V2 document does not define it.

Steps, in order:
1. Appendix D (V2): `chara_card_v3` / `"3.0"`, `group_only_greetings: []`. The entry has a `use_regex`, so it gets
   none and keeps `true`.
2. §13.2 step 1: `chara_card_v4` / `"4.0"`.
3. §13.4 step 4: every key is of the form `/pattern/flags`, so `use_regex` stays `true`.

Lossless.
