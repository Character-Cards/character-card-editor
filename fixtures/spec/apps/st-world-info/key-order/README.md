# key-order

Entry order follows JavaScript's key order (Convention 5): canonical array indices first, in numeric order, then the
other keys in the order they first appear. `"b"` and `"2"` appear twice: the last value wins, at the place of the
first. The input is raw JSON text with the duplicates.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `lorebook_v3` wrapper, `extensions` `{}`, no `name` (no argument).
3. ST-WI step 3: `0`, `2`, `10`, `4294967294` (index keys), then `b`, `01`, `-0`, `4294967295` (above the largest
   index), `1.0`, ` 1`, `a`; `b` and `2` take their last values.
4. ST-WI step 5: `id` from each `uid`.
5. ST-WI step 9: `content`.
6. ST-WI step 15: `extensions`, every key from its fallback.

Nothing is reported.
