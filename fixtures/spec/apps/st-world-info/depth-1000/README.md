# depth-1000

An input nested exactly 1,000 levels deep is read. The deep value is in a field the steps don't read.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 15: `extensions`, every key from its fallback.
5. ST-WI step 16: `x` is reported.

Reported: `/entries/0/x` (step 16).
