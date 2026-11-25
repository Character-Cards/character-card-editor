# position

`position`: only the number 0 gives `before_char`. The value itself is kept in `extensions.position`.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 13: `0`, `-0` and `0.0` give `before_char`; `"0"`, `false`, `""`, `[]`, 1, 4, absent and `null` give
   `after_char`.
5. ST-WI step 15: `extensions.position` is the field as it is (`-0` and `0.0` are written `0`; `null` stays `null`;
   absent leaves it out).

Nothing is reported.
