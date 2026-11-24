# v31-pov-tags-any-alone

<!-- sections: ../../../specs/v4/SPEC.md -->

`any pov` alone, differing from `genders` (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.user_pov` moves to `user_pov`.
3. §13.3: `genders` `["nonbinary", "female"]` would give `female pov`; the card has only `any pov`. They differ, and
   `any pov` alone gives an empty list, `nonbinary` included: `genders` becomes `[]`.

Reported: `extensions.user_pov.genders` changed.
