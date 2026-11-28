# refuse-loss-budget

One entry, under a key of 16,000 characters (`k` repeated), with 1,001 fields the reader doesn't read, `x0` to
`x1000`. Each would be reported `dropped` at a pointer that repeats the key, so the report would hold more than
16,000,000 characters of pointers (packages/CHOICES.md, "Loss reports").

Steps, in order:
1. ST-WI step 1: a world info file.
2. ST-WI step 16: the fields nothing reads are reported, until the report is past its budget. Convention 9: refused
   with `more than 1000000 losses, or more than 16000000 characters of loss pointers`.

Nothing is reported.
