# refuse-too-many-images

The character's `images` holds 50,001 items, all `0`: one more than the assets a card may hold (packages/CHOICES.md,
"App readers, entry limit"). The items are counted, usable or not, and none names a picture. In the recipe the list
is on one line.

Steps, in order:
1. BYAF steps 1 to 3: a readable archive, manifest and character, version 1.
2. BYAF step 10: no `loreItems`, which would be looked at first.
3. BYAF step 11, Convention 9: refused with `more than 50000 assets`, before any item is looked at.

Nothing is reported.
