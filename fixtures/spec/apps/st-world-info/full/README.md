# full

A world as SillyTavern's editor saves it: two entries with every field, `originalData`, and the book's name given as
the `name` argument (`options.json`).

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: `name` from the argument, `Saltgate`; `originalData` is ignored.
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 5: `id` from `uid`.
5. ST-WI step 6: `keys` from `key`.
6. ST-WI step 7: `secondary_keys` from `keysecondary`, the empty array included.
7. ST-WI step 8: `comment`.
8. ST-WI step 9: `content`.
9. ST-WI step 10: `constant`, `selective`.
10. ST-WI step 11: `insertion_order` from `order`.
11. ST-WI step 12: `enabled` from `disable` (entry 1 is disabled).
12. ST-WI step 13: entry 0's `position` 0 gives `before_char`, entry 1's 4 `after_char`.
13. ST-WI step 14: `use_regex` `true`.
14. ST-WI step 15: the 31 keys from their fields; entry 0's `role` `null` and `useGroupScoring` `null` take the
    fallbacks `0` and `false`; its `scanDepth`, `caseSensitive` and `matchWholeWords` `null` fall back to `null`.
15. ST-WI step 16: `addMemo` is not reported; entry 0's `characterFilter` is.

Reported: entry 0's `characterFilter` (step 16).
