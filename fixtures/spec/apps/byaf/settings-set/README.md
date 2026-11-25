# settings-set

Every setting of step 16 that is present is reported, `messages` once at the list.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 16: the character's three fields and the scenario's fourteen are reported; an empty `grammar` is not
   `null`.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/characters~1c1~1character.json/createdAt` (step 16), `/characters~1c1~1character.json/isNSFW` (step 16),
`/characters~1c1~1character.json/updatedAt` (step 16), `/scenarios~1scenario1.json/canDeleteExampleMessages` (step
16), `/scenarios~1scenario1.json/formattingInstructions` (step 16), `/scenarios~1scenario1.json/grammar` (step 16),
`/scenarios~1scenario1.json/messages` (step 16), `/scenarios~1scenario1.json/minP` (step 16),
`/scenarios~1scenario1.json/minPEnabled` (step 16), `/scenarios~1scenario1.json/model` (step 16),
`/scenarios~1scenario1.json/promptTemplate` (step 16), `/scenarios~1scenario1.json/repeatLastN` (step 16),
`/scenarios~1scenario1.json/repeatPenalty` (step 16), `/scenarios~1scenario1.json/temperature` (step 16),
`/scenarios~1scenario1.json/title` (step 16), `/scenarios~1scenario1.json/topK` (step 16),
`/scenarios~1scenario1.json/topP` (step 16).
