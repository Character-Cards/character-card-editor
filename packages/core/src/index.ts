export { CORE_VERSION } from "./version.ts";
export * from "./json.ts";
export * from "./patch.ts";
export * from "./model.ts";
export { Recorder, keepOriginal, ownNamespace } from "./recorder.ts";
export * from "./text.ts";
export * from "./decorators.ts";
export * from "./decorator-table.ts";
export * from "./decorator-run.ts";
export * from "./errors.ts";
export * from "./container/png.ts";
export * from "./container/unpack.ts";
export * from "./container/rpack.ts";
export * from "./container/risum.ts";
export * from "./container/voxpkg.ts";
export * from "./detect.ts";
export { appendixD } from "./lift/card.ts";
export { liftJson, readsDirectly, type LiftOptions, type LiftResult } from "./lift/lift.ts";
export { readPov, povTags, liftedNotes } from "./lift/pov.ts";
export * from "./assets.ts";
export { liftFile, liftFileItems, applyGuesses, type LiftedFile, type LiftedItem, type SourceInfo, type PayloadSummary } from "./lift/file.ts";
export { quickFix, validate, RULES, type LintRule, type ValidateOptions } from "./validate/index.ts";
export * from "./diff.ts";
export * from "./names.ts";
export { NameMap, NameSet } from "./name-map.ts";
export { blankCard, blankLorebook } from "./blank.ts";
export * from "./decisions.ts";
export { freshEntryId } from "./lift/entry.ts";
export { v4AsV3, type DownOptions, type DownResult } from "./down/down.ts";
export {
  authoredProvenance, checkTarget, defaultTarget, planCard, provenanceOf, writeCard, writeV4,
  type CardPlan, type OutputFormat, type Provenance, type Target, type WriteCardOptions, type Written, type WriteOptions,
} from "./write/write.ts";
export { splitPattern, patternProblem, isPatternForm } from "./validate/pattern.ts";
export { entryBaseText, entryBaseHash, baseField, cardBaseHash } from "./base-hash.ts";
export {
  FOLDER_META, FolderError, folderDigest, packFolder, unpackCard,
  type FolderContainer, type FolderFiles, type FolderMeta, type FolderProblem, type FolderProblemCode,
} from "./folder/index.ts";
export * from "./macro-tidy.ts";
export * from "./pictures.ts";
