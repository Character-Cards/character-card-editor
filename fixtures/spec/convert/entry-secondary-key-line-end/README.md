# entry-secondary-key-line-end

<!-- sections: ../../../specs/v4/SPEC.md -->

Second keys that hold a line end (§13.4 step 5; packages/CHOICES.md, "Step 5, line ends"). A decorator is one line,
so a key with a CR or LF in it would end the line and start decorator lines of its own (`@@depth 0`, `@@constant`).
Such a key is dropped and reported; the other keys are written as usual.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 5, per entry (`selective` on):
   - 0: keys `rain` and `a⏎@@depth 0⏎b` → `@@additional_keys rain`; the second key is dropped;
   - 1: logic 1 and the one key `⏎@@constant` → no line is added, as for an entry with no keys;
   - 2: `secondary_keys` is the string `rain, x␍y`, split at commas → `@@additional_keys rain`; `x␍y` is dropped. A
     key split from a string is reported at `secondary_keys`, as step 5 reports such keys.

Reported: entry 0 `secondary_keys/1`, entry 1 `secondary_keys/0` and entry 2 `secondary_keys` dropped.
