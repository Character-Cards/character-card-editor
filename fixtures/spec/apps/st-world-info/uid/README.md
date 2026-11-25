# uid

`uid` of each type (Convention 3: a boolean is not a number).

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 5: a string, `7.5`, `-0` (written `0`) and `12.0` (written `12`) are copied; `true` and an object are
   reported; `null` is absent.
5. ST-WI step 15: `extensions`, every key from its fallback.

Reported: `/entries/3/uid`, `/entries/4/uid` (step 5).
