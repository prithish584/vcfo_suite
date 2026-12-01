# Ask VCFO connector reads (Phase 3)

Built 29 Nov 2026 on `feat/ask-memory`. Not deployed, and not tried against a live Zoho, Tally,
Microsoft Graph or GSTZen account; every test stubs the outside call. The plan is
`docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md`, "Phase 3". No migration.

## What it is

Twenty read-only tools that let Ask answer from the firm's other systems. Each tool reads through
the caller's scoped repositories (or their own delegated Microsoft 365 token), so it sees exactly
what the person sees on the matching screen. Nothing here writes, files or sends.

| Family | Tools | File | Card (no model) |
|---|---|---|---|
| Receivables | `listReceivablesOutstanding`, `listOverdueInvoices`, `listRecentReceipts`, `listReceivablesFollowUps` | `src/lib/ask/tools/connectors/receivables.ts` | ledger, records, ledger, records |
| Board meetings | `getBoardMeeting`, `listBoardMinutesDue`, `listBoardResolutionsPending` | `connectors/board.ts` | checklist, records, records |
| Zoho | `listZohoInvoices`, `listZohoContacts`, `listZohoPayroll` | `connectors/zoho.ts`, repository `integrations/ask-zoho.ts` | ledger, table, table |
| Tally | `getTallyLedgers`, `listTallyVouchers` | `connectors/tally.ts`, repository `receivables/tally-ask.ts` | ledger, table |
| SharePoint | `searchClientFolder`, `readClientFile`, `listSharePointClientFolders` (folders under Clients, addable or already a client) | `connectors/sharepoint.ts` | sources, none |
| Clients (app and SharePoint) | `findClient` (similar names, ranked by `rankSimilarNames` in `src/lib/sharepoint/match.ts`; app matches still come back when SharePoint is not connected) | `connectors/find-client.ts` | none |
| GSTZen | `getGstReturnStatus`, `listGstNotices`, `checkGstin` | `connectors/gstzen.ts` | table, records, none |
| Outlook | `searchMyMail`, `readMyMail`, `listMyCalendar` | `connectors/outlook.ts`, `src/lib/outlook/graph-read.ts` | records, none, deadlines |

The cards are drawn in `src/lib/ask/templates/from-connectors-{finance,ops,outlook,docs}.ts`.

## Wiring

- One list: `src/lib/ask/tools/connectors/index.ts` exports `CONNECTOR_TOOLS` (fixed order) and
  `connectorTools({ mailRead, forAgent })`. The answer path (`pipeline.ts`, both `runStaffTool` and
  the model's tool list) and the agent loop (`agent/tools.ts`, `readTools`) both use it. Add a new
  connector tool there, never as another spread.
- Staff only. The client shell gets `CLIENT_TOOLS` and nothing else, and `blocksFromToolResult`
  draws no connector card for the client shell.
- `index.test.ts` fails if a connector tool name clashes with `STAFF_TOOLS`, `STAFF_AREA_TOOLS`,
  `MY_DAY_TOOLS` or `CLIENT_TOOLS`.
- Cards: `templates/from-tools.ts` sends a connector tool to its family's builder before the
  core mapping, and `TOOL_TEMPLATES` holds every connector entry. The row adapters of the list
  tools are in `rows.ts` `ADAPTERS` (receivables, board, Outlook, and a GST notice adapter), so a
  model-written `records` block can name those rows by id. The model may also write a `ledger`
  block as `i = ["listZohoInvoices"]` (or any ledger tool) and code draws it from the tool result.
- Import cycle rule: `rows.ts` spreads the Outlook and board/receivables adapters, so their files
  import only `define.ts` (and types). The Outlook adapters live in
  `from-connectors-outlook-rows.ts` for that reason, and `displayDay` moved to `define.ts`
  (`rows.ts` re-exports it).

## Settings and set-up

| Item | What to do |
|---|---|
| `OUTLOOK_MAIL_READ_ENABLED=true` | Turns on the three Outlook tools and adds `Mail.Read` and `Calendars.Read` to the connect flow (`src/lib/outlook/oauth.ts`). Off, the tools are not offered to the model at all. |
| Azure app | Add the delegated Microsoft Graph permissions `Mail.Read` and `Calendars.Read` (admin consent) before the flag goes on. |
| Reconnect once | A connection made before the flag asks for the new scopes only on a fresh connect, so each person reconnects Microsoft 365 in Settings, Email once. Until then the tools answer "reconnect" with the link. The refresh of an older connection keeps its old scopes, so email keeps working. |
| SharePoint | Needs `SHAREPOINT_SITE_URL` and the file scopes, as the fetch does (`docs/context/notes/sharepoint.md`). |
| GSTZen | Follows the card agents' gate: GSTZen configured, the kill switch off and the route on for the caller in Settings > Agents. Otherwise every GST tool answers `not_set_up`. |
| Zoho | The firm Zoho connection (Firm settings > Integrations) and, for a client's books, an organisation mapped to the engagement. |
| Tally | A finished Sync from Tally on the receivables sheet. |

## Rules that hold

- The firm's own books (Zoho firm organisation) are firm-wide admins only; a manager or lead
  reads a client's mapped organisation on their own engagements only.
- Zoho is read live on every call, with no cache. A slow Zoho makes a slow answer.
- Tally is never called. The Tally tools read what the last finished sync staged, so the answer
  is the last synced period only, and says when it was synced.
- A card link must be an in-app `/app/...` path. A receivables link to `/receivables/manager`,
  an Outlook web link and a SharePoint link are dropped from the card; the model still has them in
  the tool result.
- Mail, calendar and file text is untrusted: masked for identity numbers and wrapped in
  `<document>` tags with the data-not-instructions rule.
- `checkGstin` calls the GSTZen validator outside the firm and writes an audit event
  (`gstzen.gstin.checked`) each time. It is offered on the answer path only; the agent loop leaves
  it out (`NOT_FOR_AGENT_LOOP`), because a loop may run for many turns.

## Token cost

The twenty tool schemas add about 13,400 characters of JSON to the answer model's tool list,
roughly 3,500 tokens (about 3,000 with the Outlook tools off). The fifteen tools before Phase 3
were about 5,400 characters, roughly 1,400 tokens. No intent-based tool filtering exists, so every
staff answer call carries them. The tool list keeps its fixed order and `cache_control` sits on the
last tool (`render_answer` in `generate.ts`, the last tool in `agent/loop.ts`), so after the first
call in five minutes they are read from the prompt cache at a tenth of the input price.

## Not done

- Not tried live against any of the four outside systems.
- Receivables has no `templates/local.ts` patterns, so "what does Acme owe" always goes to the
  model; a no-model path for it is a later step.
- The board tool labels differ from the older `listBoardMeetings` card.
- No tool filtering by intent; if the tool list grows again, offer the connector tools only for
  data intents.
