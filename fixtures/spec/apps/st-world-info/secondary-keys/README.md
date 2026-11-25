# secondary-keys

`keysecondary` as a string, an array with bad items, an empty array, a number, and absent.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 7: the string is copied; the array keeps its strings; `[]` stays; the number is reported; absent stays
   absent.
5. ST-WI step 15: `extensions`, every key from its fallback.

Reported: `/entries/1/keysecondary/2`, `/entries/3/keysecondary` (step 7).
