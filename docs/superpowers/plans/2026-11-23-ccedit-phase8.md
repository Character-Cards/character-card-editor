# Character Card Editor — Phase 8 (V3.1 round trip, lint off the autosave path, the backlog) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a V4 field the user deleted stay deleted through V4 → V3.1 → V4, keep warning-only lint rules off the autosave path, and clear the phase 4–7 backlog of deferred minors.

**Architecture:** Lift steps that derive a V4 field from a source extension record it in a `derived` list on the object holding the field (card `data.extensions.ccedit.derived`, entry `extensions.ccedit.derived`); `v4AsV3` reads that list to rewrite or drop the source extension. Each `LintRule` declares `maxSeverity`, and `validate(..., { only: "errors" })` runs only rules that can report an error; the workspace summary uses it. The backlog items are small, local, test-first changes in core, workspace, web and CLI.

**Tech Stack:** unchanged from phase 7 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, React 19.3.1, Vite 8.3.6, fflate, @playwright/test 1.65.0). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase8-design.md` ("§" below), building on the main and phase 2–7 specs.

## Global Constraints

- **Originals are never overwritten.** CLI: the `safety.ts` guard on every written path; `--force` rules unchanged. Web: no write-back API. Every CLI test runs through `cliKeeping`.
- **Nothing lost silently.** A dropped source extension (§2) records an `info` change; every refusal or skipped check (§4) says so in a diagnostic, problem or message.
- **No network.** CSPs unchanged; every Playwright test runs under the network guard.
- **Existing behaviour unchanged except where the spec changes it.** A V4 card with no `derived` record converts exactly as today (golden checks); a plain conversion's V3.1 output is byte-identical to today's; the summary's error count is unchanged on the golden corpus and every lint fixture; CLI `validate` output unchanged.
- **Phase 2 editing rules and one editing tab** unchanged.
- **Purity.** `packages/core/src` has no `node:`, `process`, `Buffer` or DOM. Input-keyed assignments use `own()`.
- **Test-first.** Each behaviour change starts with a failing test (record the red run); test-only items add the missing test.
- **Timing tests** use generous bounds (the spec's 1500 ms for `summarize()` on 20,000 entries is the only new wall-clock assertion).
- **Tooling:** ESM, TypeScript 7.0.2 strict, `.ts`/`.tsx` relative imports, exact pins. Web tasks run both builds and `CI=1` Playwright on all four projects. README lines ≤ 120 characters.
- **Never write into `/home/ramccor/repos/chatbot`.**
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Scope: all ledger minors; the V3.1 round-trip fix; lint off the main thread (realised as off the autosave path, §3).
- The npm repository URL waits until the repository has a remote.
- The phase 7 residual (the 1500 ms timing line in `voxta.test.ts`) joins the core backlog (§4.1 item 8).

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Core: `derived` record and V3.1 down-conversion (§2) | core8 |
| 1 | Core and workspace: `maxSeverity`, `only: "errors"`, summary (§3) | core8 |
| 2 | Core backlog (§4.1) | core8 |
| 3 | Workspace backlog (§4.2) | ws8 |
| 4 | Web backlog (§4.3) | web8 |
| 5 | CLI backlog (§4.4), README (§4.5), main §13 phase 8 entry, final verification | cli8 |

## Shared interfaces (binding)

```ts
// packages/core/src/validate/rule.ts (Task 1)
export interface ValidateOptions {
  pending?: readonly string[];
  /** "errors": the schema plus only the rules whose maxSeverity is "error" (the autosave summary). */
  only?: "errors";
}
export interface LintRule {
  id: string;
  /** The highest severity check() can report; a test checks every rule against its fixtures. */
  maxSeverity: Severity;           // Severity from model.ts: "error" | "warning" | "info"
  check(doc: JsonObject, kind: "card" | "lorebook", options: ValidateOptions): Diagnostic[];
  fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
}
// packages/workspace/src/summary.ts (Task 1): summarize() counts errors from validate(card, kind, { only: "errors" }).

// The derived record (Task 0) — plain JSON in the V4 document, sorted and de-duplicated:
//   card:  data.extensions.ccedit.derived: string[]      // "variables"  (from extensions.risuai.defaultVariables)
//   entry: <entry>.extensions.ccedit.derived: string[]   // "decorators" (from the entry's SillyTavern fields, Appendix F)
// v4AsV3 (down/down.ts, down/appendix-f.ts): for each name, write the source extension from the current V4 value;
// when the V4 value is absent, drop the source extension with an info change (messages verbatim from §2).
// The derived list itself is never written to V3.1 output except inside extensions.ccedit.v4 (today's kept-V4 data).
```

## Cross-task agreements (binding)

- All four writers start from master `c8e9371` (plus this plan head). Tasks 0–2 are one writer's stack; Tasks 3, 4 and 5 touch disjoint files from Tasks 0–2 and from each other, except where noted here.
- Task 1 owns `packages/workspace/src/summary.ts`; Task 3 leaves it alone.
- Task 2 owns every lint rule's behaviour change (§4.1 items 2, 5, 6); Task 1 adds only `maxSeverity` to each rule. Task 2's diffs apply on top of Task 1.
- Task 5 owns every README edit and the main §13 phase 8 entry; earlier tasks leave both alone.
- Final verification (Task 5's last step) runs `CI=1 pnpm release-check` on the full stack 0 → 5.

---
