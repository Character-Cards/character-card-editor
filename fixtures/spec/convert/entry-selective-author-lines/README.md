# entry-selective-author-lines

<!-- sections: ../../../specs/v4/SPEC.md -->

Second keys on entries that already have a line of the same name (§13.4 step 5).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 5, per entry:
   - 0: logic 0, the author has `@@additional_keys thunder` → `@@additional_keys rain` is placed before it, so it is
     the entry's first;
   - 1: logic 3, the author has `@@depth 2` then `@@additional_keys thunder` → `@@additional_keys rain` and
     `@@additional_keys hail` are placed before the author's line, in the order of the keys;
   - 2: logic 2, the author has `@@exclude_keys calm, sun` → the keys are added to the end of that line, and the
     whole line is written with `,` and no space: `@@exclude_keys calm,sun,rain,hail`;
   - 3: logic 1, the author has `@@exclude_keys_all calm,sun` → the author's line wins; the keys are dropped and
     reported;
   - 4: logic 1, the author has `@@exclude_keys calm` (another name) → `@@exclude_keys_all rain` is added at the end.

Reported: entry 3 `secondary_keys` dropped.
