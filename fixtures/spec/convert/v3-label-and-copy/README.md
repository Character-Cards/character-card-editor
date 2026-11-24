# v3-label-and-copy

<!-- sections: ../../../specs/v4/SPEC.md -->

A plain V3 card with the V3 fields V4 keeps (`nickname`, `source`, the dates, `group_only_greetings`).

Steps, in order:
1. §13.2 step 1: `spec` becomes `chara_card_v4` and `spec_version` `"4.0"`.
2. Every other step has nothing to do; what isn't mentioned is copied as it is, including `x_unknown_field` (a field
   V4 doesn't define, kept by §3.4) and the `null` inside `extensions.myapp` (§2.3 doesn't reach into `extensions`).

Lossless.
