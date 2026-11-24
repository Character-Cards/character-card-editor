# entry-st-settings

<!-- sections: ../../../specs/v4/SPEC.md -->

SillyTavern's settings of an entry that V4 has a decorator for (§13.4 step 6), with step 3 beside them.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 3: entries 0, 1, 10, 12, 13 and 14 have `extensions.position` 4, so no `@@position` is added and `position` is
   removed (reported dropped). Entry 11 (`extensions.position` 2) gets `@@position after_char` from its field.
3. §13.4 step 6, per entry, lines in the order depth, role, probability, word matching:
   - 0: position 4, depth 2, role 1 → `@@depth 2`, `@@role user`;
   - 1: position 4, no depth or role → `@@depth 4`, `@@role system`;
   - 2: position 4, depth 0, role 2 → `@@depth 0`, `@@role assistant`;
   - 3: position 4, depth 6, role 5 → `@@depth 6` and no `@@role`;
   - 4: `useProbability` true, `probability` 25 → `@@probability 25`;
   - 5: probability 100 → nothing;
   - 6: `useProbability` false → nothing;
   - 7: `match_whole_words` true → `@@match_full_word`;
   - 8: false → `@@match_partial_word`;
   - 9: null → nothing;
   - 10: all three → `@@depth 3`, `@@role system`, `@@probability 60`, `@@match_partial_word`;
   - 11: position 2 has no V4 equivalent → nothing;
   - 12: position 4, depth 2.7, role `null` → `@@depth 2` (rounded down), `@@role system` (`null` is absent);
   - 13: position 4, depth -3, role 1 → `@@depth 0` (a negative depth becomes 0), `@@role user`;
   - 14: position 4, depth `"deep"`, no role → `@@depth 4` (not a number), `@@role system`.
   The settings stay in `extensions`.

Reported: `position` of entries 0, 1, 10, 12, 13 and 14 dropped; entry 11's `extensions.position` kept (its placement, the top
of the author's note, is not converted).
