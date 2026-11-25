# png-chunks-removed

<!-- sections: ../../../../specs/v4/SPEC.md -->

The given picture already holds card chunks of every text kind, and chunks that must stay. The card chunks and the `chara-ext-asset_` chunks (`tEXt`, `zTXt` or `iTXt`) are removed, every other chunk stays in its place, then `ccv4` and `ccv3` are written just before `IEND` (R13).
