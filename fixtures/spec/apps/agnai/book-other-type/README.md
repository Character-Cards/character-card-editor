# book-other-type

A `characterBook` that is an empty array, which is true in JavaScript but not an object: dropped and reported.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 6: `name`, the placeholder, defaults.
3. AGNAI step 7: `[]` is reported; no `character_book`.
4. AGNAI steps 8 and 9: defaults.
5. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
6. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
7. AGNAI step 12: no other fields.

Reported: `/characterBook` (step 7).
