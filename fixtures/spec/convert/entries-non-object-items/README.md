# entries-non-object-items

<!-- sections: ../../../specs/v4/SPEC.md -->

Items of `entries` that are not objects (§2.3, §13.2 step 2, §13.4 step 2; packages/CHOICES.md, "Non-object items").

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2: the `null` item is dropped without a report.
3. The items `5`, `"x"` and `[1]` are not entries: each is removed and reported `dropped` (§2.3).
4. §13.4 step 1 and step 2: the one object gets its defaults and, having no `id`, the first whole number from its
   place in the input list that nothing keeps. Its place is 4: the list's index, counting the `null` and the three
   removed items ("Step 2, place"). So the entry has `id` 4.

Reported: `/data/character_book/entries/0`, `/1` and `/3`, each `dropped`, rule `§2.3`, at the item's index in the
input. The `null` at `/2` is not reported.

The input fails the V3 schema on purpose; `input-tolerated.md` says why. It is a probe pair for the same rule.
