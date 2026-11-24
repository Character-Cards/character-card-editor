<!-- sections: ../../../specs/v4/SPEC.md -->

`group_only_greetings` is missing, `creator_notes` is `null`, and `tags` and `alternate_greetings` each hold a `null`
item. The V3 schema requires the field and allows no `null` in these places, so the input fails it on purpose: §13.2
step 2 is about such cards (Appendix F.1: SillyTavern's V3 label often lacks `group_only_greetings`).
