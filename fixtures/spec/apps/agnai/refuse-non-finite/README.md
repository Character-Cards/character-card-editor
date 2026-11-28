# refuse-non-finite

`x` holds 1,001 numbers written `1e999`, which JSON's grammar allows and a parser reads as infinity: one more than a
reader reports (packages/CHOICES.md, "Conversion, numbers").

Steps, in order:
1. AGNAI step 1: an Agnai character. Convention 9: refused with
   `more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them`.

Nothing is reported.
