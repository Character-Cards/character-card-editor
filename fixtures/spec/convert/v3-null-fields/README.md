# v3-null-fields

<!-- sections: ../../../specs/v4/SPEC.md -->

`null` in fields that V4 defines (§13.2 step 2, §2.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2: `language: null` and `appearance: null` are dropped. (Both are fields V4 defines; V3 doesn't, so the
   V3 card is still valid with them.) `extensions.myapp.colour: null` stays: the rule doesn't reach into
   `extensions`.

Not reported: a `null` is read as absent, so dropping it loses nothing.

A missing required field, and `null` in a required field or a list, are in `v3-missing-fields`.
