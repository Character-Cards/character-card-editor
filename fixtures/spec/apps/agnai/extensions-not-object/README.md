# extensions-not-object

An `extensions` that is not an object is reported; `insert` becomes `depth_prompt`.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 8: `name`, the placeholder, defaults.
3. AGNAI step 9: the array is reported; `depth_prompt` and `agnai.appearance` are set.
4. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
5. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
6. AGNAI step 12: no other fields.

Reported: `/extensions` (step 9).
