# Write fixtures

<!-- sections: ../../specs/v4/SPEC.md -->

`charx-paths.json` is a table for the CHARX writer (packages/CHOICES.md, "CHARX, asset paths"):

```
[{"path": "a/../../b.png", "refused": true}, {"path": "a/card.json", "refused": false}, ...]
```

`path` is an asset's path, the part of its `uri` after `embeded://`. `refused` says whether `writeCharx` throws
`CardError` for it (and writes nothing). A path is refused when it has a `\`, has an empty, `.` or `..` segment
(so a leading or trailing `/`, and `//`, too), is empty, or is `card.json` or `card_v4.json` at the root, compared
without regard to case. `check-fixtures.py` recomputes each `refused` from that rule. A library test builds a card
with one asset of each path and checks that the writer refuses exactly the paths marked `true`.
