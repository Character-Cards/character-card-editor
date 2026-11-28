# refuse-too-many-entries

`entries` holds 50,001 keys, `"0"` to `"50000"`, each with the value `0`: one more than the reader takes
(packages/CHOICES.md, "App readers, entry limit"). The keys are counted, whatever their values.

Steps, in order:
1. ST-WI step 1: a world info file. Convention 9: refused with `more than 50000 lorebook entries`, before any entry
   is converted.

Nothing is reported.
