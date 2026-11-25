# spec-null

A `spec` of `null` is absent (Convention 1), so the character is read.

Steps, in order:
1. AGNAI step 1: `spec` is `null`, which is absent; `kind` is `"character"`: accepted.
2. AGNAI step 2: `name`.
3. AGNAI step 3: the placeholder.
4. AGNAI steps 4 to 9: defaults.
5. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
6. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
7. AGNAI step 12: no other fields.

Nothing is reported.
