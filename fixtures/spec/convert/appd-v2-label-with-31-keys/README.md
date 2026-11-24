# appd-v2-label-with-31-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

A card labelled `chara_card_v2` that carries version 3.1's keys (§13.1: a converter reads them on such a card too).

Steps, in order:
1. Appendix D (V2): `chara_card_v3` / `"3.0"`, `group_only_greetings: []`, the entry gets `use_regex: false`.
2. §13.2 step 1: `chara_card_v4` / `"4.0"`.
3. §13.2 step 3 / §13.3: `localizations.language` becomes `language`, `localizations.locales` becomes
   `localizations`, `rating` and `narration` move to `data`; all are removed from `extensions`.
4. §13.2 step 6 / §13.4: the entry is unchanged (it has an `id`, no `position`, no second keys, no decorators).

Lossless.
