# entry-locales

<!-- sections: ../../../specs/v4/SPEC.md -->

An entry's translations, with second keys under each `selectiveLogic` (§13.4 step 7, with step 5).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `language` `en` moves to `data`.
3. §13.4 step 5: logic 0 → `@@additional_keys oil`; 2 → `@@exclude_keys oil`; 1 → `@@exclude_keys_all oil,wick`;
   3 → one `@@additional_keys` line per key; entry 4 has no `selective`, so nothing.
4. §13.4 step 7: `extensions.localizations` becomes `localizations` and is removed from `extensions`.
   - 0 (logic 0): the locale's `secondary_keys` are renamed `additional_keys`; `keys`, `content`, `name` and
     `comment` are unchanged.
   - 1, 2, 3 (logic 2, 1, 3): the locale's `secondary_keys` are dropped and reported. The `fr` locales of entries 2
     and 3 are left empty.
   - 4 (no logic): renamed `additional_keys`.

Reported: the `fr` `secondary_keys` of entries 1, 2 and 3 dropped.
