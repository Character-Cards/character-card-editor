# lists

`alternateGreetings` with items of other kinds, and `tags` that is not an array.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 5: `name`, the placeholder, defaults.
3. AGNAI step 6: `null` skipped, `3` reported; `tags` gives `[]` and is reported.
4. AGNAI steps 7 to 9: defaults.
5. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
6. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
7. AGNAI step 12: no other fields.

Reported: `/alternateGreetings/2`, `/tags` (step 6).
