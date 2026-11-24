# appd-v1-to-v4

<!-- sections: ../../../specs/v4/SPEC.md -->

A V1 card converted all the way to V4: Appendix D, then §13.

Steps, in order:
1. Appendix D: the six fields go into `data`, the other required fields get defaults, the V2 steps follow
   (`chara_card_v3`, `group_only_greetings: []`).
2. §13.2 step 1: label `chara_card_v4` / `"4.0"`.
3. §13.2 steps 2 to 6: nothing to do.
4. §13.2 step 7: `<BOT>` and `<Bot>` become `{{char}}`, `<USER>` and `<user>` become `{{user}}`, in `description`,
   `scenario`, `first_mes` and `mes_example`. `<START>` is untouched.

Lossless.
