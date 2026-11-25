# persona-wpp

A `wpp` persona. Attributes are taken in JavaScript's key order (index keys first), a value that is not an array is
read as empty, and items that are not strings are left out.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI step 2: `name`.
3. AGNAI step 3: `wpp`: the opening, one line per attribute in the order `1`, `2`, `mind`, `looks`, `likes`, then
   `}]`; `looks` has no values; `5` and `null` are left out.
4. AGNAI steps 4 to 8: defaults.
5. AGNAI step 9: `extensions.agnai.persona` is the persona as it is.
6. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
7. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
8. AGNAI step 12: no other fields.

Nothing is reported.
