# other-fields

Top-level fields `exportCharacter` doesn't write are reported; the bookkeeping fields and a `null` field are not.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 9: `name`, the placeholder, defaults.
3. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
4. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
5. AGNAI step 12: seven named fields and `x/y` reported; `_id`, `userId`, `createdAt`, `updatedAt`, `deletedAt`,
   `avatar`, `folder`, `favorite` and `unset` not.

Reported (step 12): the seven named fields and `/x~1y`.
