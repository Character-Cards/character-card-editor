# refuse-scenario-version

A scenario's `schemaVersion` is the string `"1"`; the reader refuses even though it is the second scenario.

Steps, in order:
1. BYAF step 2: each scenario of the list must have `schemaVersion` 1: refused with `unsupported schemaVersion`.

Nothing is reported.
