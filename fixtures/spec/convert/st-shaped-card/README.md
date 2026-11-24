# st-shaped-card

<!-- sections: ../../../specs/v4/SPEC.md -->

A card as SillyTavern exports it (Appendix F.1): labelled `chara_card_v3` / `"3.0"` though it carries version 3.1's
`talkativeness` and `depth_prompt` (§13.1: recognised by their presence), every entry with `use_regex: true` and
plain keys, and SillyTavern's settings in each entry's `extensions`.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.talkativeness` `"0.5"` → `talkativeness` 0.5; `extensions.depth_prompt` →
   `depth_prompt` (copied as it is, empty `prompt` included). `fav` and `world` stay in `extensions`.
3. §13.4, per entry:
   - step 3: entries 1 to 4 get `@@position before_char` / `after_char` from their field; entry 0 (position 4) gets
     none, and its `position` is reported dropped;
   - step 4: every entry has plain keys → `use_regex` becomes `false`;
   - step 5: logic 0 → `@@additional_keys night,late`; 1 → `@@exclude_keys_all free,waive`; 2 →
     `@@exclude_keys calm`; 3 → `@@additional_keys song`, `@@additional_keys tune`; `null` (entry 4, not in the
     table) → `@@additional_keys signal`;
   - step 6: entry 0 → `@@depth 2`, `@@role user`, `@@probability 40`, `@@match_full_word`; entry 1 →
     `@@match_partial_word` (probability 100 adds nothing); entry 2 → nothing (`useProbability` false); entry 3 →
     the author's `@@probability 20` wins over the setting's 70;
   - step 8: entry 0's `@@dont_activate` and entry 3's `@@probability 20` are the runs the lines are added to.

Reported: entry 0 `position` dropped; entry 3 `probability` and `useProbability` kept (the author's line won);
entry 4 `delay`, `exclude_recursion` and `prevent_recursion` kept (Appendix F.1 gives V4 forms for them, which §13.4
leaves to a converter that follows the appendix).
