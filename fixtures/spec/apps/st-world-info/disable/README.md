# disable

`enabled` is the JavaScript negation of `disable`, for every kind of value. Nothing is reported.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 12: absent, `false`, `0`, `-0`, `""` and `null` give `true`; `true`, `1`, `"false"`, `[]`, `{}` and
   `0.5` give `false`.
5. ST-WI step 15: `extensions`, every key from its fallback.

Nothing is reported.
