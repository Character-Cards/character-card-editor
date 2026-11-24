# entry-position

<!-- sections: ../../../specs/v4/SPEC.md -->

The entry's `position` field (§13.4 step 3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 3, per entry:
   - 0: `before_char` → `@@position before_char`, written as the run (step 8; there was none);
   - 1: `after_char` → `@@position after_char`, added at the end of the run `@@scan_depth 2` (step 8);
   - 2: the entry already has `@@position after_desc`, so no line is added; `position` is removed;
   - 3: no `position`; nothing;
   - 4: the entry already has `@@depth 2`, a placement decorator, so no line is added; `position` is removed;
   - 5: the entry already has `@@instruct_depth 200`, a placement decorator for a text context, so no line is
     added; `position` is removed.

Reported: the `position` of entries 2, 4 and 5 dropped.
