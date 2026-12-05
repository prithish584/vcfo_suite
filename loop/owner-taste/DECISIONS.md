# Decisions

Every major choice the spec did not make. The owner reads this at each milestone.

| # | Date | Choice | Reason | How to undo |
|---|---|---|---|---|
| 1 | 2026-12-05 | Unit tests that assert the old sidebar, tab keys or copy are not updated | Owner chose no tests for this pass (typecheck and lint only) | Run `npm run test` and update the failing assertions |
| 2 | 2026-12-05 | A record with no `?tab=` opens on the last tab the person used (browser storage, per user) | TASTE: remember where I was | Drop the `remembered` fallback in `useRecordTab` |
| 3 | 2026-12-05 | Calendar hover card opens the filing inside the record (`?tab=compliances&item=<obligation>~<instance>`); registration boxes open the existing registration page per client | Both are "that item in that client"; the registration page already exists | Change `clientRecordHref` / `hrefOf` |
| 4 | 2026-12-05 | The client portal shell keeps its `data-theme="light"` wrapper; staff pages that embed client pages already follow dark mode | The portal's dark CSS is keyed on `html[data-theme="dark"]` and redefines `--primary`, an alias the staff app still reads, so switching it on risks breaking the staff dark theme | Set next-themes `attribute={['class','data-theme']}` after renaming the portal variables |
| 5 | 2026-12-05 | Paper previews stay white (board notice, MIS report replica, email iframes' own HTML) | They show the document as printed or sent; the editable fields around them now use tokens | Swap `bg-white` in `NoticePreview.tsx`, `SharedMisView.tsx` |
| 6 | 2026-12-05 | Images are normalised with `sharp` (a Next.js optional dependency, not in package.json); HEIC is converted only if sharp can decode it, else refused with "save it as a JPEG" | Prebuilt sharp has no HEIC decoder and adding a native HEIC package is out of scope | Add `heic-convert` and decode HEIC to JPEG first |
