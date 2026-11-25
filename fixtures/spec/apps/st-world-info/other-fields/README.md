# other-fields

Entry fields the converter doesn't read are reported, except `addMemo`. The entry's key holds `/` and `~`, escaped in
the pointer.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: the entries in the key order of `entries`.
4. ST-WI step 5: `id` 3.
5. ST-WI step 15: `extensions`, every key from its fallback.
6. ST-WI step 16: `characterFilter`, `keys` (a V3 name the world format doesn't use), `notes` and `x~y` are reported;
   `addMemo` and the `null` `empty` are not.

Reported (step 16): `characterFilter`, `keys`, `notes`, `x~y` of entry `a/b~c`.
