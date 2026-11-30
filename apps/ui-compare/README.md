# Design system comparison prototype

Throwaway prototype, not deployed and not part of the portal build. It renders one representative
Projects home screen (header, summary cards, project table with PRD/STG states, GitHub warning,
capacity card) twice with the same sample data: Ant Design (`antd.html`) and shadcn/ui-style
components on Tailwind (`shadcn.html`). Add `?lang=ar` for Arabic right-to-left and `?theme=dark`.

    npm ci && npm run dev     # then open /antd.html and /shadcn.html

Screenshots are in the project files folder `design-system-compare/`.

## Adoption notes (current portal: apps/ui)
- React 19 + TypeScript + Vite 8, hand-written CSS (tokens in src/console/tokens.css), no UI library.
- Static bundle budget is 280 KiB total (apps/ui/scripts/package.mjs).
- Ant Design in this prototype: about 1 MB JS (about 320 KB gzip) including React; the portal alone
  would exceed the budget, so the budget and its ConfigMap/Helm size limits must be revisited. RTL and
  dark mode come from ConfigProvider with almost no code. Every screen would be rewritten to its components.
- shadcn/ui + Tailwind: about 240 KB JS (75 KB gzip) including React plus 17 KB CSS, fits the budget.
  Components are copied into the repo, so they can be adopted one screen at a time next to the
  existing CSS. RTL uses logical utilities (ms-, ps-, start-); dark mode is a token swap.

## Project detail screen (English only)
`detail-antd.html` and `detail-shadcn.html` show the Branches tab of a project: header, summary tiles,
tabs, branch list, PRD actions and the commit history. Add `?theme=dark` for dark mode.

`detail-carbon.html` is the same screen in IBM Carbon (`@carbon/react`, Sass). Size, unoptimised:
about 195 KB React chunk + 152 KB Carbon JS (about 108 KB gzip together) and 1.2 MB CSS (114 KB gzip)
because the whole stylesheet is imported; per-component style imports would shrink it. IBM Plex fonts
are extra. Carbon keeps its own blue and square look unless heavily themed.
