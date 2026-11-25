# full

A native export with every field, a memory book with one entry, the bookkeeping fields and the fields
`exportCharacter` doesn't write.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI step 2: `name`.
3. AGNAI step 3: the `wpp` persona text.
4. AGNAI step 4: `first_mes`, `scenario`, `mes_example`; `personality` `""`.
5. AGNAI step 5: `creator_notes` from `description`, and the other four.
6. AGNAI step 6: `alternate_greetings`, `tags`.
7. AGNAI step 7: the book; `kind`, `_id` and `userId` are not reported.
8. AGNAI step 8: the entry; its V2 settings `probability`, `useProbability`, `selectiveLogic` and `excludeRecursion`
   are reported.
9. AGNAI step 9: `x_app` copied, `depth_prompt` from `insert`, `agnai` with the five fields.
10. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
11. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
12. AGNAI step 12: the seven fields Agnai doesn't export are reported; `userId`, `createdAt`, `updatedAt`, `avatar`,
    `favorite` and `folder` are bookkeeping.

Reported: the entry's four V2 settings (step 8), and `culture`, `imagePresetId`, `imageProviderId`, `imageSettings`,
`prefill`, `visualType`, `voiceDisabled` (step 12).
