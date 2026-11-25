# entry-extensions-localizations

<!-- sections: ../../../specs/v4/SPEC.md -->

The application's own key and the translations share one name in V3; the translations win.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: one entry
6. V3X step 12: the entry's own `extensions.localizations` is reported and removed
7. V3X step 13: the entry's real `localizations` are written under that name
8. V3X step 15: a 3.1 key is written: spec_version 3.1
