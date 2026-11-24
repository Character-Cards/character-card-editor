# v31-genders-without-tags

<!-- sections: ../../../specs/v4/SPEC.md -->

`extensions.user_pov.genders` on a card with none of the point-of-view tags (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.user_pov` moves to `user_pov`.
3. §13.3: `genders` `["female"]` would give `female pov`; the card has none of the three tags. They say nothing, so
   `genders` is used as given: `["female"]`. The tag `lamplighter` is not one of the three.

Lossless.
