# Ask VCFO in-app navigator

Built 14 Dec 2026 on `farhath/in-app-agent` (owner, on a call: "it should be like a human navigating
throughout the tool, clicking buttons and doing the things"). Not deployed. On by default for staff
wherever the agent loop runs; `ASK_NAVIGATOR=off` takes the screen tools away.

The navigator lives inside the app, for the person who talks to Ask VCFO. It is **not** the MCP
connector (`/api/mcp`, `notes/firm-os-link.md`), which lets outside apps read data. They share no tools.

## How a request runs

```
"download this month's filings"
  agent loop (server)                          person's browser (NavigatorPlayer)
  ------------------------------------         -------------------------------------
  turn: screen_open /app/compliances/filings?range=this_month
        screen_click "Export"
        screen_click "Excel report"
  loop stops: outcome screen, state.agent.screen = batch
  run stays `running`, label "Working on your screen…"
                     --- GET /api/ask/runs/:id (poll, `screen`) --->
                                               router.push, cursor to Export, pointer click,
                                               cursor to Excel report, click, file downloads
                     <--- POST /api/ask/runs/:id/screen {report} ---
  resumeWithScreen: each step's result, the last with the page outline
  ask/agent.screen-done (or inline) -> next turn -> "Downloaded filings-this-month.xlsx"
```

## Pieces

| Piece | File |
|---|---|
| Shared shapes, `ASK_NAVIGATOR` switch | `src/lib/navigator/types.ts` |
| Safety rule (free / confirm / never) | `src/lib/navigator/safety.ts` |
| Page map and address check | `src/lib/navigator/pages.ts` |
| Agent tools `screen_pages`, `screen_open`, `screen_read`, `screen_click`, `screen_type`, `screen_select` | `src/lib/ask/agent/screen-tools.ts` |
| Loop pause and resume (`screen` outcome, `resumeWithScreen`) | `src/lib/ask/agent/loop.ts` |
| Report route logic (`decideScreen`, `pendingScreen`) | `src/lib/ask/agent/screen.ts` |
| Route | `app/api/ask/runs/[id]/screen/route.ts` |
| Page reader (outline with `data-nav-ref` ids) | `src/components/ask/navigator/snapshot.ts` |
| Click, type, select, download watch | `src/components/ask/navigator/act.ts` |
| One batch, in order, with the safety rule again | `src/components/ask/navigator/run-batch.ts` |
| Cursor, step rail, Stop, Allow / Don't allow | `src/components/ask/navigator/NavigatorPlayer.tsx` (mounted in `AskShellMount`) |

## Safety rule

- `never`: submit to MCA, GST or another portal, file a return, pay, sign, DSC, OTP, delete, remove,
  revoke, deactivate, role changes, finalise or lock books, passwords and keys. Refused on the server
  before the step is sent, and again in the browser on the real control's name.
- `confirm`: save, submit, send, approve, create, upload, invite, assign and anything unknown. The
  rail asks "Allow / Don't allow" before the click.
- `free`: open, view, filter, search, sort, tabs, paging, export, download, close, cancel, and a tab,
  in-app link or list option whose name changes nothing.
- The browser also refuses links to another site, file pickers and password boxes, and never types a
  password, OTP, PIN or ID number. Typing never saves.
- A batch stops at the first step that does not go through; the rest are skipped.
- Screen steps never share a turn with a change card or a plan with writes.
- The Ask panel, the rail and anything marked `data-navigator-ignore` are never read or clicked.

## Limits

- Staff only (the agent loop is staff only). The client portal has no navigator yet.
- The run waits at `running` while the browser works; a closed tab leaves it for the stale-run reaper
  (30 minutes).
- A file is reported by the name of its `<a download>`; a download that opens a new tab is not seen.
- Not tried in a browser against the live app yet; tests use jsdom and a mock model.
