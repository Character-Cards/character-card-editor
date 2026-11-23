# Intentional differences between the TS converter and card_v4.py

The golden test compares the TS lift (with `appendixF: false`) to `v3_as_v4` after removing `ccedit` from every
`extensions` object. These are the only differences it allows:

1. **`extensions.ccedit`.** The TS converter keeps what it drops under `extensions.ccedit.original` of the object it
   came from (spec: "Nothing lost silently"). Python drops those values.
2. **Appendix F.** Python implements §13 only. The TS Appendix F steps are off in this suite and covered by their own
   unit tests.

Known edge cases, outside the corpus, where the two can't agree because of JSON number parsing: an entry `id`
written `5.0` is a float in Python (so not kept as an id) but the integer 5 in JavaScript (kept).

Other known divergences, kept out of the corpus. In both the TS side is deliberately stricter and records a loss:

3. **`talkativeness` written `"1_000"`.** Python's `float()` accepts underscores; the TS parser does not.
4. **`@@priority` with non-ASCII digits.** Python's `int()` accepts them; the TS parser accepts ASCII digits only.

V1 cards (a bare object with no `spec`) are not in the corpus: `v3_as_v4` does not reject them but reads none of their
fields and returns an empty card, so there is nothing meaningful to compare. Task 6 unit tests cover V1.
