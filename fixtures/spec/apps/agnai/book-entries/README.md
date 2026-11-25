# book-entries

Memory book entries: `null` and non-object items, defaults, every field of the wrong type, bad keyword items, the V2
settings Agnai doesn't export, and both positions.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 6: `name`, the placeholder, defaults.
3. AGNAI step 7: a book with no `name`; `extensions` `{}`.
4. AGNAI step 8: item 0 (`null`) is skipped; item 1 is reported; item 2 takes `emptyEntry`'s defaults; item 3 is read
   (`weight` `2.0` written `2`, `priority` `-0` written `0`), its `null` and `4` keywords and its `1` second key
   skipped, the non-null ones reported; every field of item 4 is reported; item 5's `position` 0 is not one of the two
   names, and its V2 settings and `extensions` are reported.
5. AGNAI step 9: defaults.
6. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
7. AGNAI step 11: the V3 card; each entry gets `use_regex` `false`.
8. AGNAI step 12: no other fields.

Reported (step 8): item 1; two items of item 3; every field of item 4; six fields of item 5.
