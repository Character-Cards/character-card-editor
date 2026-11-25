# spec-null

A `spec` of `null` is absent (Convention 1), so the file is read.

Steps, in order:
1. ST-WI step 1: `spec` is `null`, which is absent: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 5: `id` 0.
5. ST-WI step 9: `content`.
6. ST-WI step 15: `extensions`, every key from its fallback.

Nothing is reported.
