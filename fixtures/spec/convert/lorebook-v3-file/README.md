# lorebook-v3-file

<!-- sections: ../../../specs/v4/SPEC.md -->

A lorebook file labelled `lorebook_v3` (end of §13.4). `expected.json` is a `lorebook_v4` file.

Steps, in order:
1. The label: `spec` becomes `lorebook_v4`, and `spec_version` `"4.0"` is added (§8).
2. §13.4 for each entry:
   - entry 0: step 3, `position` `before_char` → `@@position before_char`;
   - entry 1: step 2, no `id` → its index, 1, which no entry has; step 5, logic 2 → `@@exclude_keys night` at the
     end of the run; step 9, `@@end` → `@@depth 0` where it stands.
3. The book's `name`, `description` and `scan_depth` are copied.

Lossless.
