# 03 React portal modules (`apps/ui`)

[Diagram index](README.md)

React and TypeScript built with Vite. `apps/ui/scripts/package.mjs` stages the build into the
chart. `apps/ui/server.mjs` is a static-only server with no API proxy. The browser calls the
portal API on the same host, and the Gateway routes those paths to `platform-setup`.

Arrows are static imports from `apps/ui/src`. Only the main screens are shown; the folder has
about 80 files.

```mermaid
flowchart TB
  main[main.tsx<br/>router and shell]
  subgraph design[Design shells]
    console[console/ui.tsx + tokens]
    cc[cc/ConsoleHome, JumpTo]
    ss[ss/Studio]
    pb[pb/PipelineHome]
  end
  subgraph screens[Screens]
    landing[Landing]
    create[CreateProject]
    workspace[Workspace<br/>one project's branches]
    deploy[ProjectDeployment]
    infra[Infrastructure]
    saassub[SaasSubscriptions]
    saaspkg[SaasPackages]
    others[ProjectCreators, Trials, Notifications,<br/>ProjectSubscriptions, ProductionSftp]
  end
  subgraph branch[Branch panels used by Workspace]
    builds[Builds / BuildLogs]
    backups[Backups / BackupDialog / SftpUpload]
    monitor[Monitor]
    shell[Shell]
    logs[OdooLogs, Mails, AuditLogs]
    status[ProjectStatus, Settings, BranchActions]
  end
  subgraph data[Data and API helpers]
    projects[projects.ts]
    remote[useRemote.ts]
    bhist[branch-history.ts]
    mdata[monitor-data.ts, backup-data.ts, infrastructure-data.ts]
    shsess[shell-session.ts + terminal-assets]
    demo[demo*.ts<br/>offline demo data]
  end
  api[[Portal API on the same host<br/>platform-setup]]

  main --> design
  main --> landing
  main --> create
  main --> workspace
  main --> deploy
  main --> infra
  main --> saassub
  main --> saaspkg
  main --> others
  main --> projects
  main --> demo
  workspace --> builds
  workspace --> backups
  workspace --> monitor
  workspace --> shell
  workspace --> logs
  workspace --> status
  saassub --> shell
  saassub --> monitor
  infra --> monitor
  builds --> bhist
  backups --> mdata
  monitor --> mdata
  shell --> shsess
  builds --> remote
  backups --> remote
  monitor --> remote
  infra --> remote
  remote -- fetch --> api
  create -- POST /api/projects --> api
  shsess -- WebSocket /api/project-shell/socket --> api
```

## Sources

| Item | Source |
| --- | --- |
| Static server, no API proxy | `apps/ui/server.mjs` line 4 |
| Packaging into the chart | `apps/ui/scripts/package.mjs`, `apps/ui/chart/templates/preview.yaml` |
| Screen imports | `apps/ui/src/main.tsx`, `Workspace.tsx`, `Infrastructure.tsx`, `SaasSubscriptions.tsx`, `Backups.tsx`, `Builds.tsx`, `Shell.tsx` |
| `POST /api/projects`, `GET /api/projects` | `apps/ui/README.md`, `apps/ui/src/create-project.ts`, `apps/ui/src/projects.ts` |
| Shell socket route | `docs/handover/01-system-overview.md` (route `/api/project-shell/socket`), `apps/ui/src/shell-session.ts` |
