# entry-selective-logic

<!-- sections: ../../../specs/v4/SPEC.md -->

Each `selectiveLogic` value, and the forms of `secondary_keys` (§13.4 step 5).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 5, per entry (`selective` on, second keys `rain`, `hail` unless stated):
   - 0: logic absent → `@@additional_keys rain,hail`;
   - 1: logic 0 → `@@additional_keys rain,hail`;
   - 2: logic 1 → `@@exclude_keys_all rain,hail`;
   - 3: logic 2 → `@@exclude_keys rain,hail`;
   - 4: logic 3 → `@@additional_keys rain` and `@@additional_keys hail`, in that order;
   - 5: logic 7 is not in the table and is read as absent → `@@additional_keys rain,hail`;
   - 6: `secondary_keys` is one string, `rain, sleet\snow`, split at commas → `rain` and `sleet\snow`; the
     backslash is written `\\`;
   - 7: keys `Rusk, Toven` and `a\b` → `Rusk\, Toven` and `a\\b`;
   - 8: `selective: false` → nothing added, second keys dropped;
   - 9: `selective: true` with no second keys → nothing added;
   - 10: second keys without `selective` → nothing added, second keys dropped.
   `selective` and `secondary_keys` are removed from every entry; `selectiveLogic` stays in `extensions`.

The keys of a line are joined with `,` and no space, and keys split from a string are trimmed (step 5).

Reported: entries 8 and 10 `secondary_keys` dropped.
