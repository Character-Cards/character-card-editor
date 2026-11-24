# appd-v1-card

<!-- sections: ../../../specs/v4/SPEC.md -->

A V1 card becomes a V3 card (Appendix D, "A V1 card"). `expected.json` is the V3 card; §13 is not applied.

Steps, in order:
1. The six fields go into `data`.
2. The remaining required fields get their defaults: `""` for `creator_notes`, `system_prompt`,
   `post_history_instructions`, `creator` and `character_version`; `[]` for `alternate_greetings` and `tags`; `{}`
   for `extensions` (§2.3 defaults).
3. The V2 steps: label `chara_card_v3` / `"3.0"`, `group_only_greetings: []`; there is no lorebook.

Notable:
- `<BOT>` and `<USER>` stay as they are: Appendix D doesn't replace them; §13.2 step 7 does (see `appd-v1-to-v4`).
- `creatorcomment`, a top-level field that is not one of the six, has no place in the V3 card; it is dropped and
  reported (Appendix D).
