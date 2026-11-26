# v31-schema-drops

<!-- sections: ../../../specs/v4/SPEC.md -->

3.1 keys whose values V4's schema refuses for their field (packages/CHOICES.md, "Step 3, schema"). Each is read as
absent and reported `dropped` by §13.3, as a value of the wrong type is, so the output is a valid V4 card.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.3, the moved 3.1 keys:
   - `user_pov` names `male` twice: V4's `genders` holds each at most once, so `user_pov` is dropped;
   The other keys move as in `v31-all-keys`.

Reported: `extensions/user_pov`, `dropped` by §13.3. (A locale tag that is no language tag, a `depth_prompt.role`
V4 doesn't name and a `license` without `id` can't be in a valid 3.1 input; the unit tests cover them.)
