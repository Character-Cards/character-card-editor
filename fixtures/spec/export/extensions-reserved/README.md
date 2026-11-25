# extensions-reserved

<!-- sections: ../../../specs/v4/SPEC.md -->

On a V4 card these are the application's own data, and a V3 reader would take them for 3.1's keys. The card has no field for them, so nothing is written under them and spec_version stays 3.0.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the eight reserved names are removed and reported, the application's own keys are copied, nulls included
5. V3X step 15: nothing 3.1 has is written: spec_version 3.0
