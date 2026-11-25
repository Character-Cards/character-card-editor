# full

An archive as Backyard writes it: an author, a character with lore, two pictures and every field, two scenarios with
settings, a background and a chat. Placeholders are converted.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: version 1; one character, two scenarios; `author.backyardURL` reported.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: `scenario1.json` is used, `scenario2.json` reported as a whole.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 6: `description` from `persona`.
7. BYAF step 7: `scenario` from `narrative`.
8. BYAF step 8: `first_mes` from the first message.
9. BYAF step 9: the two examples joined with `\n`.
10. BYAF step 10: two lore items, `insertion_order` 0 and 1.
11. BYAF step 11: `portrait.png` is the `main` icon, `rain.jpg` `image2`; both labels reported.
12. BYAF step 12: the background asset.
13. BYAF step 13: `creator` `fixtures`.
14. BYAF step 14: `{character}` and `{user}` become `{{char}}` and `{{user}}`.
15. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.
16. BYAF step 16: the character's `isNSFW` and timestamps, and the first scenario's settings, `title`, `model` and
    `messages`, reported; `promptTemplate` and `grammar` are `null`.

Reported: `/characters~1c1~1character.json/createdAt` (step 16), `/characters~1c1~1character.json/images/0/label`
(step 11), `/characters~1c1~1character.json/images/1/label` (step 11), `/characters~1c1~1character.json/isNSFW` (step
16), `/characters~1c1~1character.json/updatedAt` (step 16), `/manifest.json/author/backyardURL` (step 2),
`/scenarios~1scenario1.json/canDeleteExampleMessages` (step 16), `/scenarios~1scenario1.json/formattingInstructions`
(step 16), `/scenarios~1scenario1.json/messages` (step 16), `/scenarios~1scenario1.json/minP` (step 16),
`/scenarios~1scenario1.json/minPEnabled` (step 16), `/scenarios~1scenario1.json/model` (step 16),
`/scenarios~1scenario1.json/repeatLastN` (step 16), `/scenarios~1scenario1.json/repeatPenalty` (step 16),
`/scenarios~1scenario1.json/temperature` (step 16), `/scenarios~1scenario1.json/title` (step 16),
`/scenarios~1scenario1.json/topK` (step 16), `/scenarios~1scenario1.json/topP` (step 16), `/scenarios~1scenario2.json`
(step 4).
