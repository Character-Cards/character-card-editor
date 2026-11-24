# entry-missing-defaults

<!-- sections: ../../../specs/v4/SPEC.md -->

Entries without `use_regex`, `enabled` or `insertion_order` (§13.4 step 1). The input fails the V3 schema on
purpose; `input-tolerated.md` says why.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 1: `use_regex` missing becomes `false`, `enabled` missing becomes `true` (entry 0; entry 1 keeps its
   `false`), and `insertion_order` missing becomes 0.

Lossless.
