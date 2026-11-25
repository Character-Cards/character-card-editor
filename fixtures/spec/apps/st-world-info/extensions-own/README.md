# extensions-own

An entry's own `extensions`: copied first, then the 31 keys set over it. A key overwritten with an equal value
(Convention 3) is not reported; one overwritten with a different value, or removed, is.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 15, part 1: entry 0's own keys are copied; entry 1's string is reported; entry 2's `null` is absent.
5. ST-WI step 15, part 2: entry 0: `depth` 4 and `4.0`, `role` `0.0` and 0, `triggers` `[]` and `[]`, `probability`
   `null` and the fallback `null` are equal; `group` `"old"` becomes `""`, `match_whole_words` `true` becomes `null`,
   and `position` 1 is removed (no `position` field), each reported. Entry 3: `selectiveLogic` is equal;
   `useProbability` 1 is not equal to `true` (Convention 3) and is reported.

Reported (step 15): entry 0's `group`, `match_whole_words` and `position`; entry 1's `extensions`; entry 3's
`useProbability`.
