# refuse-manifest-too-deep

`manifest.json` is nested 1,001 levels deep.

Steps, in order:
1. BYAF step 1: nested too deeply, so unreadable; step 2: refused with `manifest.json is not a JSON object`.

Nothing is reported.
