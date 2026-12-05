# How to build and test this project
<!-- Keep under ~60 lines. Only commands and conventions. No progress notes (those go in loop/PROGRESS.md). -->

## Run
- Install: `npm install`
- Dev server: `npm run dev` (http://localhost:3000)

## Gate (must pass before every commit)
- `npm run check`  (typecheck + lint + tests)
- UI: Playwright end-to-end `npm run e2e`

## Conventions
- Code style:
- Where tests live:
- Design files: `design/` and `TASTE.md`
