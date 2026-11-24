# v31-pov-tags-differ

<!-- sections: ../../../specs/v4/SPEC.md -->

Point-of-view tags that differ from `extensions.user_pov.genders` (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.user_pov` moves to `user_pov`.
3. §13.3: `genders` `["female"]` would give `female pov`; the card has `Male POV`. They differ, so the tags give the
   `male`/`female` part: `["male"]`. `role` is not affected. The tag stays.

Reported: `extensions.user_pov.genders` changed.
