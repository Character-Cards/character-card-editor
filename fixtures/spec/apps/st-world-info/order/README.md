# order

`order` with number edge cases (Convention 3) and other types.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 11: `100.0` is written `100`, `-0` `0`; `false` and `"5"` give `100` and are reported; `null` and absent
   give `100`.
5. ST-WI step 15: `extensions`, every key from its fallback.

Reported: `/entries/3/order`, `/entries/4/order` (step 11).
