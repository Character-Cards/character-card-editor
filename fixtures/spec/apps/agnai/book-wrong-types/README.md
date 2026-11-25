# book-wrong-types

Every book field of the wrong type, and a key the book doesn't read.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 6: `name`, the placeholder, defaults.
3. AGNAI step 7: each field of the wrong type is absent (or `[]`, `{}`) and reported; `is_creation` is reported;
   `kind`, `_id`, `userId` and the `null` `notes` are not.
4. AGNAI step 8: no entries.
5. AGNAI step 9: defaults.
6. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
7. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
8. AGNAI step 12: no other fields.

Reported (step 7): the seven book fields and `is_creation`.
