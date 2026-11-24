# v31-pov-tags-without-user-pov

<!-- sections: ../../../specs/v4/SPEC.md -->

A point-of-view tag on a card without `extensions.user_pov` (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.3: on a card without `user_pov`, a converter *MAY* read the tags. This case takes the base path and doesn't:
   no `user_pov` is added. The tag stays.

Lossless.
