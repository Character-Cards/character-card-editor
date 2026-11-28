# refuse-non-finite

`x` holds 1,001 numbers written `1e999`, which JSON's grammar allows and a parser reads as infinity: one more than a
reader reports (packages/CHOICES.md, "Conversion, numbers").

Steps, in order:
1. ST-WI step 1: a world info file. Convention 9: refused with
   `more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them`.

Nothing is reported.
