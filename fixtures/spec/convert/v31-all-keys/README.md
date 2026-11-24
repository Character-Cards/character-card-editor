# v31-all-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

A 3.1 card with each of version 3.1's keys (§13.3 table).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3 / §13.3, each key moved to `data` and removed from `extensions`:
   - `localizations.language` → `language`; `localizations.locales` → `localizations`, each locale unchanged (the
     `de` locale is for display only and is kept);
   - `asset_info` → `lang` and `variant_of` on the asset with that `type` and `name` (`main-fr` becomes a variant
     of `main`; `quay` gets `lang` only);
   - `narration`, `user_pov`, `depth_prompt`, `rating`, `license` → the fields of the same name;
   - `talkativeness` `"0.7"` → the number `0.7`.
3. §13.3, point-of-view tags: `genders` `["female", "nonbinary"]` gives the tag `female pov`, and the card has
   exactly that tag (compared without regard to case), so `genders` is used. The tag stays a tag.
4. `extensions.myapp` stays.

Lossless.
