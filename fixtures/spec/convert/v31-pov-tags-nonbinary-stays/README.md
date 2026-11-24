# v31-pov-tags-nonbinary-stays

<!-- sections: ../../../specs/v4/SPEC.md -->

Tags that differ, with `any pov` beside another tag and `nonbinary` in `genders` (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.user_pov` moves to `user_pov`.
3. §13.3: `genders` `["nonbinary", "male"]` would give `male pov`; the card has `female pov` and `Any POV`. They
   differ. `any pov` is ignored beside another of the three; `female pov` gives `female`; `nonbinary` stays as
   `genders` had it. Result: `["female", "nonbinary"]`.

The result lists `female`, `male`, `nonbinary` in that order (§13.3).

Reported: `extensions.user_pov.genders` changed.
