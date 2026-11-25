# placeholders

Backyard's placeholders: exact `{character}` and `{user}` are converted once, left to right; occurrences inside double
braces, or touching a brace, and other letter cases are left alone.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 6: `description`.
7. BYAF step 7: `scenario`.
8. BYAF step 8: `first_mes`.
9. BYAF step 14: in `description`, the first two, the pair `{user}{user}` and `{character}x` are converted;
   `{{user}}`, `{{character}}`, `{user}}`, `{{user}`, `{User}` and `{{char}}` are not; `{user}{character}` gives
   `{{user}}{{char}}`; `{{{user}}}` is left as it is.
10. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Nothing is reported.
