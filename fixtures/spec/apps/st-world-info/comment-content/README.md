# comment-content

`comment` and `content` of other types.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 8: entry 1's `comment` is reported.
5. ST-WI step 9: entry 1's `content` gives `""` and is reported; `null` gives `""` silently.
6. ST-WI step 15: `extensions`, every key from its fallback.

Reported: `/entries/1/comment` (step 8), `/entries/1/content` (step 9).
