# 09 Flow: Staging → Production promotion

[Diagram index](README.md)

Promotion is a Git merge only. The portal never copies a Staging or Development database
into Production. After the merge, the Production branch's own pipeline
([08](08-flow-project-build.md)) builds the new commit, with its checks, backups and rollout.

```mermaid
flowchart TB
  user([Project user: Merge in BranchActions]) --> m[project-merge.mjs<br/>mergeBranchCode]
  m --> g1{Source is Production?}
  g1 -- yes --> refuse1[Refused: Production is never a merge source]
  g1 -- no --> g2{Target is PRD?}
  g2 -- yes --> g3{PRD Ready on its commit,<br/>Staging source Ready on its commit,<br/>or Development checks passed for the exact commit}
  g2 -- no, Staging or Development --> g4{Source passed and<br/>target has no build or rollout running}
  g3 -- no --> refuse2[409 with reason]
  g4 -- no --> refuse2
  g3 -- yes --> merge[GitHub merge via installation token<br/>merged-by trailer: project-history.mjs]
  g4 -- yes --> merge
  merge --> push[Push on the target branch]
  push --> pipe[Target pipeline: check → pre-update backup → upgrade → rollout]
  note[Databases are never copied:<br/>Production data stays in Production]
  pipe --- note
```

The opposite direction is a separate, one-way flow. A Staging build may take a fresh,
neutralized copy *of* Production data on Rebuild, or on every build when configured that way.
Production sessions, Connect tickets and host do not carry over.

## Sources

| Item | Source |
| --- | --- |
| Merge gates and the "Git only" rule | `apps/portal/chart/app/project-merge.mjs` header comment and `mergeBranchCode` |
| Merge trailer | `apps/portal/chart/app/project-history.mjs` (`mergedByTrailer`) |
| UI trigger | `apps/ui/src/BranchActions.tsx`, `apps/ui/src/branch-actions.ts` |
| Fresh Staging copy | `apps/portal/chart/app/builds.mjs` (Fresh Staging data, neutralization comments), `docs/ENVIRONMENT-LIFECYCLE.md` |
| Policy | `AGENTS.md` (Production promotion merges code only) |
