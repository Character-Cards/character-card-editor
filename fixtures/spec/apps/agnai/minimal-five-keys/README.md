# minimal-five-keys

No `kind`, but all five keys Agnai's importer tests with `in`, each `null`: accepted, and every field defaults.

Steps, in order:
1. AGNAI step 1: the five keys are present (`null` counts): accepted.
2. AGNAI step 2: `null` name: `""`.
3. AGNAI step 3: `null` persona: the placeholder.
4. AGNAI step 4: `null` values: `""`, unreported.
5. AGNAI steps 5 to 8: defaults.
6. AGNAI step 9: `agnai.persona` is `null`, copied as it is (Convention 4).
7. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
8. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
9. AGNAI step 12: no other fields.

Nothing is reported.
