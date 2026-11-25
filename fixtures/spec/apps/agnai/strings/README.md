# strings

The text fields of steps 4 and 5 with values that are not strings.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI step 2: `name`.
3. AGNAI step 3: the placeholder.
4. AGNAI step 4: `greeting`, `scenario` and `sampleChat` give `""` and are reported; `personality` is `""` whatever
   the input holds.
5. AGNAI step 5: the five fields give `""` and are reported.
6. AGNAI steps 6 to 9: defaults.
7. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
8. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
9. AGNAI step 12: `personality` is not a field Agnai reads: reported.

Reported: the eight fields (steps 4 and 5) and `/personality` (step 12).
