# Client calendar import

One client's calendar input workbook can be checked against that client's filing calendar on the project's Onboarding page, in the Import tracker step, under the tracker import. The blank workbook is served at `/templates/client-calendar-input.xlsx`.

## What it reads

The workbook's **Calendar** sheet, which the workbook builds itself from its Calendar Input sheet. The importer needs the Due Date and Compliance columns and at least one of Client, CIN / LLPIN or PAN. It also reads Branch / State, State Code, Act / Area, Owner and Reviewer. A Compliance title that ends in " - Bengaluru Branch (KA)" is a branch's or another state's own copy. Parsing is in `src/lib/client-calendar/parse.ts`.

## How a row is matched

```
row title ──alias rules (tracker import's, firm aliases first)──► filing id
filing id + due date ──keyForDue (tracker resolve)──► period key
state-level filing, state ≠ head office state ──► branch key st:XX
branch-level copy ──Branches tab by name──► branch key br:<id> (head office: '')
period key + branch key ──calendar periods──► on calendar / date differs / missing
```

The client is matched with the project by CIN or LLPIN first, then PAN, then the company name (`src/lib/client-calendar/match.ts`). A different CIN or PAN stops the import.

## What applying does

An admin or manager presses Apply to calendar. The import then does three things and nothing else:

1. It switches on, in the project's compliance profile, each filing the workbook names that has no period on the calendar, and the calendar is rebuilt so the generator adds its periods.
2. It sets the owner the workbook names (Partner, Manager or Lead, read from the project team) on each matched period that has no owner and is not filed.
3. It records an audit event, `onboarding.calendar_workbook.apply`.

It never moves a due date and never inserts a period itself, because the calendar rebuild removes untouched periods the generator does not make. A row whose date differs is shown so the firm calendar or the filing can be checked. The reviewer is shown but not stored, because a period has no reviewer field.

## Code

- Rules: `src/lib/client-calendar/parse.ts`, `resolve.ts`, `match.ts`.
- Data: `src/db/repositories/client-calendar-import.ts` (`checkClientCalendar`, staff; `applyClientCalendar`, admin and manager).
- Route: `POST /api/engagements/[id]/calendar-workbook` with `file` and, to apply, `apply=1`.
- Screen: `src/views/onboarding/import/CalendarWorkbookImport.tsx`, shown in `ImportStep`.

The firm-wide statutory calendar import now warns when the uploaded file has Client, CIN / LLPIN or PAN columns, because publishing a client's file there would replace the whole firm calendar.

## Loading the file

The template's cell notes are linked with absolute paths, which ExcelJS cannot follow, so it refuses the file. `loadWorkbook` in `src/lib/excel/load-workbook.ts` then unlinks the notes and loads it again. The client and firm calendar importers both use it. A title such as "GSTR-1 (Monthly)" is also looked up without the bracketed frequency, because the alias rules would otherwise miss the form.
