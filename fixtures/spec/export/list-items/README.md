# list-items

<!-- sections: ../../../specs/v4/SPEC.md -->

Greeting items keep their index so that the locales' greetings stay aligned.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: items that are not strings: skipped in tags and source, `""` in the greeting lists; null items are not reported
4. V3X step 4: the card's extensions
5. V3X step 15: nothing 3.1 has is written: spec_version 3.0
