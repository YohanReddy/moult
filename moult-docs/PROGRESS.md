# Progress

Update at every milestone. Be accurate, not optimistic.

## Status
- Current phase: Phase 0 (design spec) complete, **awaiting review**. Phase 1 not started.
- Last quality gate run: 2026-12-18 (Phase 0 subset, see gate log)

## Completed functionality
- Next.js 16.5 app scaffolded at the repo root (App Router, TypeScript strict, Turbopack, Tailwind 4, `cacheComponents` and `partialPrefetching` on).
- Design tokens: `src/lib/tokens/tokens.css` (light and dark), mapped into a reset Tailwind theme in `src/app/globals.css`. Spec in `DESIGN.md`.
- Design system primitives in `src/components/ui`: button, input, textarea, label, field hint and error, select, checkbox, switch, dialog, confirm dialog, dropdown menu, command menu, table, badge, toast, skeleton, empty state, card, tabs (underline and segmented), tooltip, kbd.
- `/dev/design` kitchen sink with every primitive in its states, light and dark (development only, 404 elsewhere).
- Reference screens (development only, content from `src/app/dev/reference/fixtures.ts`):
  - `/dev/reference/updates`: app shell (sidebar, workspace switcher, command menu on Cmd/Ctrl+K, mobile nav sheet), updates list with status tabs, search, product filter, bulk selection bar, row menus, empty state, mobile list layout.
  - `/dev/reference/site` and `/dev/reference/site/[slug]`: default public theme feed with product filter (URL param) and update page with headings, list, callouts, code blocks, older/newer navigation, related updates.
- ESLint rule rejecting hex colors and arbitrary Tailwind values outside `src/lib/tokens`.
- Playwright spec `e2e/phase-0.spec.ts`: screenshots at 1440 and 390 in light and dark, axe on every page, interaction checks.

## Current implementation
Phase 0 is presentation only. No database, auth, or server logic exists. The reference screens render fixture content and their actions (publish, archive, delete) only show toasts; they exist to review the design, and live under `/dev`, which 404s outside development. Shell, site and prose components (`src/components/app-shell`, `src/components/site`) are written to be reused in Phase 1.

## Outstanding work
1. Review of Phase 0 (`DESIGN.md`, `/dev/design`, screenshots in `screenshots/phase-0/`).
2. Phase 1 per `prompts/phase-0-1.md`.

## Architectural decisions
- D15 UI dependencies, D16 token enforcement (`docs/decisions.md`).

## Known limitations
- Theme toggle on dev pages does not persist. User preference storage comes with Phase 1 accounts.
- Sidebar links other than Updates point to anchors on the reference page; those sections do not exist yet.
- Playwright's bundled Chromium (revision 1259) is not installed on this machine. The run used a cached older headless shell via `PW_CHROMIUM_PATH`. Run `pnpm exec playwright install chromium` to use the bundled browser.
- Grep gate conflict: CLAUDE.md bans the word `placeholder` in `src/`, but the HTML `placeholder` attribute and Radix `data-[placeholder]` state are legitimate. The Phase 0 gate excluded those uses; Phase 1 should encode that exclusion in a script.
- Not yet run: Vitest (no unit code exists), Lighthouse CI (needs a production build of the real public routes, which arrive in Phase 1; `/dev` routes 404 in production).

## Gate log
| Date | Milestone | typecheck | lint | unit | e2e | a11y | Lighthouse | Notes |
|---|---|---|---|---|---|---|---|---|
| 2026-12-18 | Phase 0 | pass | pass | n/a | 19/19 pass | 0 serious/critical, all pages, light and dark | not run | Screenshots reviewed at 1440 and 390 |
