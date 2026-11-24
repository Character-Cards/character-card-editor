# appd-v2-card

<!-- sections: ../../../specs/v4/SPEC.md -->

A V2 card becomes a V3 card (Appendix D, "A V2 card"). `expected.json` is the V3 card; §13 is not applied.

Steps, in order:
1. `spec` becomes `chara_card_v3` and `spec_version` `"3.0"`.
2. `group_only_greetings` is added as `[]`.
3. Each lorebook entry gets `use_regex: false`.
4. Everything else is copied as it is: `selective`, `secondary_keys`, `position`, the entry's and the card's
   `extensions`, the book's `name` and `scan_depth`, and the disabled entry.

Lossless.
