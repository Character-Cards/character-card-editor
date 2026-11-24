# entry-regex-plain-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

`use_regex: true` with plain keys, and an entry that mixes a regular expression and a plain key (§13.4 steps 4
and 5).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.4 step 4, per entry:
   - 0: plain keys only → `use_regex` becomes `false`;
   - 1: `/eel(s)?/i` beside `otter` → `false`; `/eel(s)?/i` is now plain text and is reported changed;
   - 2: regular expressions only → stays `true`;
   - 3: `selective` is `false`, so the plain second key `knot` isn't counted → stays `true`;
   - 4: `selective` is `true`, and the second key `mast` is plain → `false`; `/sail/i` and `/wind/i` are now plain
     text, both reported changed;
   - 5: every key and second key is a regular expression → stays `true`.
3. §13.4 step 5:
   - 3: `selective` is `false`, so its second keys are dropped;
   - 4: `use_regex` is now `false`, so `@@additional_keys /wind/i,mast` is added (logic absent);
   - 5: `use_regex` is `true`, so its second keys are dropped.

Reported: entry 1 `keys/0` changed; entry 3 `secondary_keys` dropped; entry 4 `keys/0` and `secondary_keys/0`
changed; entry 5 `secondary_keys` dropped.
