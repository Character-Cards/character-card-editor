# manifest-lists

The manifest's lists: a second character path, scenario paths that are invalid, missing, unreadable or not strings, an
author with extra keys, and a key the manifest schema doesn't define.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the second character path is reported; of the scenarios, `null` is skipped, items 1 (not under
   `scenarios/`), 2 (missing), 3 (not JSON), 4 (a number) and 6 (in a sub-folder) are reported, and item 5 is the
   list; the author's `backyardURL` and `x~y` are reported, its `null` `note` is not; `exportedBy` is reported.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario. (`scenario1.json`, the only one).
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 7: `scenario`.
7. BYAF step 13: `creator` `fixtures`.
8. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/manifest.json/author/backyardURL` (step 2), `/manifest.json/author/x~0y` (step 2),
`/manifest.json/characters/1` (step 2), `/manifest.json/exportedBy` (step 2), `/manifest.json/scenarios/1` (step 2),
`/manifest.json/scenarios/2` (step 2), `/manifest.json/scenarios/3` (step 2), `/manifest.json/scenarios/4` (step 2),
`/manifest.json/scenarios/6` (step 2).
