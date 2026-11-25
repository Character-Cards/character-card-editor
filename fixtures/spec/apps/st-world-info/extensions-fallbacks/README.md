# extensions-fallbacks

Step 15's fallbacks: a `null` field takes the fallback where there is one; the three keys without one copy `null`.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 13: `null` position gives `after_char`.
5. ST-WI step 15: entry 0's 28 keys with a fallback take it, `position`, `exclude_recursion` and `display_index` are
   `null`; entry 1's values of other types are copied as they are (Convention 4), unreported.

Nothing is reported.
