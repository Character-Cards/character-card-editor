# card-wrong-types

<!-- sections: ../../../specs/v4/SPEC.md -->

Required fields of the wrong type (§2.3, §13.2 step 2; packages/CHOICES.md, "Wrong types").

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2 with §2.3: a value of the wrong type is read as absent, so the field takes its default. `name` (5)
   and `description` (an array) become `""`; `tags` and `group_only_greetings` (strings) become `[]`; in
   `alternate_greetings` (`["a", 5]`) the item `5` becomes `""` and `"a"` stays: a greeting keeps its place, because
   a locale's greetings follow the base greetings by index (§6.2).

Reported, each `dropped` and each at the removed value's own pointer: `/data/name`, `/data/description`,
`/data/tags`, `/data/group_only_greetings`, and `/data/alternate_greetings/1` (the item, not the list).

The input fails the V3 schema on purpose; `input-tolerated.md` says why. It is a probe pair for the same rule.
