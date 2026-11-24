# entry-decorator-run

<!-- sections: ../../../specs/v4/SPEC.md -->

Where the decorators of a V3 entry stand, and where added lines go (§13.4 step 8).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 8, taking the decorators:
   - 0: a leading empty line, `@@depth 2`, an empty line, `@@role user`, then text. The two `@@` lines come before
     the first other line that isn't empty, so both are decorators; they are written as one run at the start. The
     later `@@not_a_decorator` line follows text, so it stays text.
   - 3: `@@myapp_glow 3` and its fallback `@@@scan_depth 4` are taken as they are.
3. §13.4 steps 3, 5 and 6 add lines at the end of the run, in the order of those steps:
   - 1: run `@@scan_depth 3`, then `@@position after_char` (3), `@@additional_keys wheel` (5), `@@probability 40` (6);
   - 2: the `@@depth 2` line comes after text, so the entry has no decorators; `@@position before_char` becomes its
     run;
   - 3: `@@match_full_word` (6) after the fallback line.

Empty lines before and inside the run are dropped, and what follows the run's last line is kept as it was (step
8): entry 0 keeps its empty line before the text.

Lossless.
