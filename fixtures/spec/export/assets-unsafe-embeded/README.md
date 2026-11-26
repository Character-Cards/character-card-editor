# assets-unsafe-embeded

<!-- sections: ../../../specs/v4/SPEC.md -->

An `embeded://` URI whose path the core's CHARX writer refuses (packages/CHOICES.md, "CHARX, asset paths") names a
file outside the archive's folder to whoever resolves it, so the asset is skipped as a malformed one is.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: the URIs `embeded://../../evil.png`, `embeded:///etc/passwd`, `embeded://C:/x.png` and
   `embeded://a\b.png` are skipped and reported; the two assets with ordinary paths are kept, in order
6. V3X step 15: nothing 3.1 has is written: spec_version 3.0
