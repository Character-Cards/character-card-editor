# v31-depth-prompt-negative

<!-- sections: ../../../specs/v4/SPEC.md -->

A negative `depth_prompt.depth` (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3 / §13.3: `extensions.depth_prompt` moves to `depth_prompt`; its `depth` -2 is a whole number, and a
   negative one becomes 0. `prompt` and `role` are unchanged.

Lossless: version 3.1 and V4 both read a negative `depth` as 0.
