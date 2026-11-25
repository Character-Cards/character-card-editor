# name

A `name` that is not a string becomes `""`, which the persona text uses too.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI step 2: `5` is reported; `name` is `""`.
3. AGNAI step 3: `boostyle` with the name `""`: `""` and `calm` joined with ` + `.
4. AGNAI steps 4 to 8: defaults.
5. AGNAI step 9: `agnai.persona`.
6. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
7. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
8. AGNAI step 12: no other fields.

Reported: `/name` (step 2).
