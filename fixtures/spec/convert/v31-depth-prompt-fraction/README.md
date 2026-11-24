# v31-depth-prompt-fraction

<!-- sections: ../../../specs/v4/SPEC.md -->

A `depth_prompt.depth` that is not a whole number (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3 / §13.3: `extensions.depth_prompt` moves to `depth_prompt`; its `depth` 2.7 is rounded down to 2
   (§2.3). It is not negative, so it stays 2. `role` stays absent.

Reported: `depth` changed. Version 3.1 read a `depth` that is not a whole number as the default, 4; V4 reads 2.
