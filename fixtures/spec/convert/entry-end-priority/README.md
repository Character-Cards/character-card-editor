# entry-end-priority

<!-- sections: ../../../specs/v4/SPEC.md -->

RisuAI's `@@end` and `@@priority` (§13.4 step 9).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 3: entry 0 has `@@end`, a placement decorator of its own, so its `position` `after_char` adds no
   `@@position`; the field is removed and reported dropped.
3. §13.4 step 9, per entry:
   - 0: `@@end` alone → `@@depth 0`;
   - 1: `@@depth 3`, `@@role user`, then `@@end`: the later `@@end` takes the place of the `@@depth` as `@@depth 0`,
     and its own line goes;
   - 2: `@@end` before `@@depth 3`: the earlier `@@end` is removed;
   - 3: `@@priority 7` is removed and `priority` becomes 7;
   - 4: `@@priority 9` is removed and `priority` becomes 9, replacing the field's 3.

Reported: entry 0's `position` dropped; entry 4's field `priority` (3) dropped.
