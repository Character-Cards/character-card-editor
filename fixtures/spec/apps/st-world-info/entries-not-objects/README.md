# entries-not-objects

Values in `entries` that are not objects: `null` is skipped silently, the others are skipped and reported.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 4: `0` skipped; `1` to `4` skipped and reported.
5. ST-WI step 5: `id` 5.
6. ST-WI step 15: `extensions`, every key from its fallback.

Reported: entries 1 to 4 (step 4).
