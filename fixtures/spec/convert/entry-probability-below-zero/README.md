# entry-probability-below-zero

<!-- sections: ../../../specs/v4/SPEC.md -->

SillyTavern's `probability` at and below the bottom of §9.3's range (§13.4 step 6).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 6, per entry, with `useProbability` true:
   - 0: `probability` -5 is a whole number below 0 → `@@probability 0`;
   - 1: 0 → `@@probability 0`;
   - 2: 99 → `@@probability 99`;
   - 3: -0.5 is not a whole number → nothing.
   The settings stay in `extensions`.

Lossless.
