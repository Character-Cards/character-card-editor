# entry-ids

<!-- sections: ../../../specs/v4/SPEC.md -->

Entries without an `id`, and two with the same one (§13.4 step 2).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 2, in the order of the list:
   - entry 0 (`5`) keeps its `id`;
   - entry 1 has none;
   - entry 2 has `5`, which entry 0 has, so it needs a new one;
   - entry 3 keeps `"1"`.

Of the entries that share an `id`, the first keeps it. A new `id` uses the default step 2 names: the first whole
number, counting up from the entry's place in the list, that no entry keeps (compared as text) and that hasn't
been given already.

Entry 1's index, 1, is taken by entry 3's `"1"`, so it gets `2`. Entry 2's index, 2, is now taken, so it gets `3`.

Lossless.
