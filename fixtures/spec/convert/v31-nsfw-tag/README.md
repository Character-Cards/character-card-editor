# v31-nsfw-tag

<!-- sections: ../../../specs/v4/SPEC.md -->

The `nsfw` tag beside `extensions.rating` (§13.3).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `extensions.rating` (`mature`) moves to `rating`.
3. §13.3: the card has the tag `NSFW` (any letter case), so `rating` becomes `adult`, whatever `extensions.rating`
   said. The tag stays.

Reported: `extensions.rating` changed (`mature` is carried over as `adult`).
