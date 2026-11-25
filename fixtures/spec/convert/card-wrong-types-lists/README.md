# card-wrong-types-lists

<!-- sections: ../../../specs/v4/SPEC.md -->

Wrong types again: text fields that are an object, a boolean and a number, `extensions` that is an array, and
lists with items of the wrong type and `null` items (§2.3, §13.2 step 2; packages/CHOICES.md, "Wrong types").

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2 with §2.3:
   - `creator`, `first_mes` and `character_version` become `""`, and `extensions` becomes `{}`;
   - `tags` (`["a", 5, null, ["b"]]`): the `null` is left out without a report, and `5` and `["b"]` are removed;
   - `alternate_greetings` (`["Hi.", null, 5]`): the `null` becomes `""` (a greeting list), and so does `5`;
   - `group_only_greetings` (`[{"x": 1}, "Yes."]`): the object becomes `""`. The greeting lists keep their length.

Reported, each `dropped` at the removed value's own pointer, counting the `null` item (so the item `["b"]` is
`/data/tags/3`): the four fields, `/data/tags/1`, `/data/tags/3`, `/data/alternate_greetings/2` and
`/data/group_only_greetings/0`. The `null`s are not reported. `tags` has no by-index partner, so its items go.
