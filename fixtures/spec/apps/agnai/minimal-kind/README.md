# minimal-kind

The smallest input: `kind` only. Every field gets its default.

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI step 2: no `name`: `""`.
3. AGNAI step 3: no persona: `[Character not fully loaded]`.
4. AGNAI step 4: `""` each.
5. AGNAI step 5: `""` each.
6. AGNAI step 6: `[]` each.
7. AGNAI step 7: no `character_book`.
8. AGNAI step 8: no entries.
9. AGNAI step 9: no `depth_prompt`; `agnai` `{}`.
10. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
11. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
12. AGNAI step 12: no other fields.

Nothing is reported.
