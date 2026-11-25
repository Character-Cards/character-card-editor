# top-level-keys

Top-level keys besides `entries`: `originalData` is ignored, a `null` key is absent, the others are reported. The
`name` argument is not a string, so the book has no name.

Steps, in order:
1. ST-WI step 1: a JSON object with an `entries` object and no `spec`: accepted.
2. ST-WI step 2: the `name` argument is `5`, not a string, so no `name`; `name`, `description` and `a/b` are reported,
   `originalData` and the `null` `skipped` are not.
3. ST-WI step 3: no entries.

Reported: `/a~1b`, `/description`, `/name` (step 2).
