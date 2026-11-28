# refuse-non-finite

<!-- sections: ../../../specs/v4/SPEC.md -->

`data.extensions.x` holds 1,001 numbers written `1e999`, which JSON's grammar allows and a parser reads as infinity:
one more than the export reports (packages/CHOICES.md, "Conversion, numbers").

Steps, in order:
1. V3X step 1: a V4 card with more than 1,000 numbers that are not finite: refused,
   `more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them`, the input given
   back, no losses
