# entry-null-key-pointers

<!-- sections: ../../../specs/v4/SPEC.md -->

A loss pointer into an entry whose place in the list and whose keys moved when `null`s were dropped (§13.2 step 2,
§13.4 step 4). The input fails the V3 schema on purpose; `input-tolerated.md` says why.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2: the `null` entry and the `null` key are read as absent and dropped. The entry becomes the book's
   first, and its keys are `otter` and `/eel(s)?/i`.
3. §13.4 step 4: `use_regex` is `true` and `otter` is plain, so `use_regex` becomes `false`, and `/eel(s)?/i` is
   now plain text, reported changed.

Reported: `/data/character_book/entries/1/keys/2` changed. The pointer indexes the input, where the entry is item 1
and the key item 2, not the output, where they are items 0 and 1.
