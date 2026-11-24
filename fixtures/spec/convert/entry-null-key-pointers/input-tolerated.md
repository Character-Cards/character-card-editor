<!-- sections: ../../../specs/v4/SPEC.md -->

The lorebook holds a `null` entry, and the entry's `keys` a `null` item. The V3 schema allows neither, so the input
fails it on purpose: §13.2 step 2 reads each `null` as absent, and the loss report still points into the input.
