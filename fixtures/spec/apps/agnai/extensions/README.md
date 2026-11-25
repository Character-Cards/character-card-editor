# extensions

The character's own `extensions`, with `depth_prompt` and `agnai` set over it. `insert` and `voice` are `null`, which
are copied as `null` (Convention 4).

Steps, in order:
1. AGNAI step 1: `kind` is `"character"`: accepted.
2. AGNAI steps 2 to 8: `name`, the placeholder, defaults.
3. AGNAI step 9: `x_app` copied; `depth_prompt` is `insert`, `null`, equal to the old value; `agnai` is `{voice: null,
   sprite}`, not equal to the old `{voice: null}`, which is reported.
4. AGNAI step 10: the V2 card, with the six V1 fields at the top level copied from `data`.
5. AGNAI step 11: the V3 card: `spec`, `spec_version` `3.0`, `group_only_greetings` `[]`.
6. AGNAI step 12: no other fields.

Reported: `/extensions/agnai` (step 9).
