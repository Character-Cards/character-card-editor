# entry-wrong-types

<!-- sections: ../../../specs/v4/SPEC.md -->

Entry fields of the wrong type take V4's defaults (§13.4 step 1, §2.3; packages/CHOICES.md, "Step 1").

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 1: each wrong-typed field is read as missing and takes its default:
   - `keys` (`"x"`, not an array) becomes `[]`;
   - `content` (`5`) becomes `""`;
   - `use_regex` (`"yes"`, not a boolean) becomes `false`;
   - `enabled` (`0`, not a boolean) becomes `true`;
   - `insertion_order` (`"3"`, not a number) becomes 0.

Reported, each `dropped`, rule `§13.4 step 1`, at the field's own pointer. (A `content` that is not a string was
already reported; the other four fields were copied before.) The `id` 1 is kept.

The input fails the V3 schema on purpose; `input-tolerated.md` says why. It is a probe pair for the same rule.
