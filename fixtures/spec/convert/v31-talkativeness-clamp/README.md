# v31-talkativeness-clamp

<!-- sections: ../../../specs/v4/SPEC.md -->

A `talkativeness` above 1 (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3 / §13.3: `extensions.talkativeness` `"1.5"` becomes the number 1.5, and a value above 1 becomes 1.

Lossless: version 3.1 and V4 both read a value above 1 as 1.
