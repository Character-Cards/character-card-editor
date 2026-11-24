<!-- sections: ../../../specs/v4/SPEC.md -->

The entries lack `use_regex`, and one lacks `enabled`; both lack `insertion_order`. The V3 schema requires all three,
so the input fails it on purpose: §13.4 step 1 is about such entries (Appendix F.1: a book SillyTavern made from a V2
card has no `use_regex`).
