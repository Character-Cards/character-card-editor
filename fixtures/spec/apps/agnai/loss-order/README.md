# loss-order

The loss report's order (Convention 7): by pointer in code-point order, so `/tags/10` comes between `/tags/1` and
`/tags/2`, and U+FF21 before U+1F600 (JavaScript's default sort, by UTF-16 code units, would put U+1F600 first).

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 5: `name`, the placeholder, defaults.
3. AGNAI step 6: the eleven numbers in `tags` are reported; `tags` is `[]`.
4. AGNAI steps 7 to 9: defaults.
5. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
6. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
7. AGNAI step 12: the two keys are reported.

Reported: `/tags/0` to `/tags/10` (step 6) and the two keys (step 12), in code-point order.
