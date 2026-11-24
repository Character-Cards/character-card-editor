# entry-st-author-wins

<!-- sections: ../../../specs/v4/SPEC.md -->

SillyTavern's settings beside a decorator the author already wrote (§13.4 steps 6 and 9).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 6, per entry:
   - 0: the author's `@@depth 1` is a placement decorator → neither `@@depth` nor `@@role` is added;
   - 1: the author's `@@position after_desc` → neither is added;
   - 2: the author's `@@role user`, no placement → `@@depth 5` is added; `@@role` is not (the entry has one);
   - 3: the author's `@@probability 10` → no `@@probability 50`;
   - 4: the author's `@@match_full_word` → no line;
   - 5: the author's `@@end` is a placement decorator → neither `@@depth` nor `@@role` is added;
   - 6: the author's `@@match_partial_word` → no `@@match_full_word`, although the setting is `true`: neither word
     line is added beside either.
3. §13.4 step 9: entry 5's `@@end` becomes `@@depth 0`.

Reported as kept (still in `extensions`, not converted because the author's line won): entry 0 `position`, `depth`,
`role`; entry 1 `position`, `depth`; entry 2 `role`; entry 3 `probability`, `useProbability`; entry 4
`match_whole_words`; entry 5 `position`, `depth`, `role`; entry 6 `match_whole_words`.
