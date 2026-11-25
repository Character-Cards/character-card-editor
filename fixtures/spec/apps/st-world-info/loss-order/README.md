# loss-order

The loss report's order (Convention 7): by pointer in code-point order, so `/entries/10` comes before `/entries/2`,
and U+E000 before U+1F600 (JavaScript's default sort, by UTF-16 code units, would put U+1F600 first).

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: `2`, `10`, then U+E000 and U+1F600 in the order they appear.
4. ST-WI step 15: `extensions`, every key from its fallback.
5. ST-WI step 16: each entry's `x` is reported.

Reported (step 16): `x` of each entry, in code-point order of the pointers.
