# refuse-manifest-two-boms

`manifest.json` starts with two UTF-8 byte order marks. Exactly one is removed (packages/CHOICES.md, "Byte order
mark"), so the text still starts with U+FEFF, which is not JSON.

Steps, in order:
1. BYAF step 2: the manifest is unreadable: refused with `manifest.json is not a JSON object`.

Nothing is reported.
