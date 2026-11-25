# keys

`key` absent, `null`, not an array, and with items of other kinds.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 6: `[]` for 0 and 1; entry 2's string is reported and gives `[]`; entry 3 skips `null` silently and
   reports `3` and `["x"]`.
5. ST-WI step 15: `extensions`, every key from its fallback.

Reported: `/entries/2/key`, `/entries/3/key/2`, `/entries/3/key/4` (step 6).
