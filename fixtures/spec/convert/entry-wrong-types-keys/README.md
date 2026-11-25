# entry-wrong-types-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

Items of `keys` of the wrong type, and booleans and numbers that stand for each other (§13.4 step 1, §2.3;
packages/CHOICES.md, "Step 1").

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2: the `null` key of entry 0 is dropped, without a report.
3. §13.4 step 1:
   - entry 0: in `keys` (`["a", 2, null, "b"]`) the number `2` is removed and the strings stay, so `keys` is
     `["a", "b"]`; the pointer is the item's index in the input, `keys/1`;
   - entry 1: `insertion_order: true` is not a number (a port must not read `true` as 1) and becomes 0,
     `enabled: "false"` is not a boolean and becomes `true`, and `use_regex: 1` is not a boolean and becomes `false`.

Reported: `keys/1` of entry 0, and `enabled`, `insertion_order` and `use_regex` of entry 1, each `dropped`, rule
`§13.4 step 1`.

The input fails the V3 schema on purpose; `input-tolerated.md` says why.
