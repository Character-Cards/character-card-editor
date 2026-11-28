# v3-data-wrong-type

<!-- sections: ../../../specs/v4/SPEC.md -->

A V3 card whose `data` is a string (§13.2 step 1, §2.3; packages/CHOICES.md, "Step 3, schema").

Steps, in order:
1. §13.2 step 1: the label. `note`, a key at the top level, has no place in a V4 card. `data` is no object, so it
   is of the wrong type and read as absent (§2.3): the V4 card's `data` starts empty.
2. §13.2 step 2: each required field of `data` gets its default.

Reported: `/data` (`dropped`, §2.3) and `/note` (`dropped`, §13.2 step 1). A `data` that is missing or `null`
is not reported.

The input fails the V3 schema on purpose; `input-tolerated.md` says why.
