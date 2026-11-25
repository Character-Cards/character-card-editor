# minimal-entry

One entry that is an empty object: every field gets its default.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 5: no `uid`, so no `id`.
5. ST-WI step 6: no `key`, so `keys` `[]`.
6. ST-WI step 7: no `keysecondary`, so no `secondary_keys`.
7. ST-WI step 8: no `comment`.
8. ST-WI step 9: no `content`, so `""`.
9. ST-WI step 10: no `constant` or `selective`.
10. ST-WI step 11: no `order`, so `insertion_order` `100`.
11. ST-WI step 12: no `disable`, so `enabled` `true`.
12. ST-WI step 13: no `position`, so `after_char`.
13. ST-WI step 14: `use_regex` `true`.
14. ST-WI step 15: the 28 keys with a fallback take it; `position`, `exclude_recursion` and `display_index` are
    absent.
15. ST-WI step 16: no other fields.

Nothing is reported.
