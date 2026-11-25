# constant-selective

`constant` and `selective` as booleans and as other types.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 10: booleans copied; `1` and `"true"` reported; `null` absent.
5. ST-WI step 15: `extensions`, every key from its fallback.

Reported: `/entries/1/constant`, `/entries/1/selective` (step 10).
