# numbers-not-finite

<!-- sections: ../../../specs/v4/SPEC.md -->

Numbers that aren't finite (packages/CHOICES.md, "Conversion, numbers"). JSON `1e400` and `-1e400` parse to
infinities, which no card can hold: a writer can't write them and `validate` refuses them. The converter reads each
as absent, as `null` is, and reports it `dropped` at its own pointer (V4 §2.3: a value of the wrong type is read as
absent).

Steps, in order:
1. V4 §2.3: the entry's `extensions.depth` (`1e400`) and the second item of `extensions.x_scores` (`-1e400`) are read
   as `null` and reported.
2. §13.2 step 1: the label.
3. §13.4 step 6: `position` 4 with no depth that is a number gives `@@depth 4`, and `role` 0 gives `@@role system`.
4. The card's `extensions` are copied: `x_scores` keeps its three places, the second now `null`.

Reported: `extensions/depth` of entry 0 and `/data/extensions/x_scores/1`, both `dropped` by §2.3.
