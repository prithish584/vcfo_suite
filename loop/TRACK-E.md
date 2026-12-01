# Track E: loop/ask-m4b (M4 items 4.5 to 4.9)

Run on 1 Dec 2026 as an unattended cloud build. The top commit the branch started with
("WIP: parallel track stopped mid-item", f7bb661) was reviewed, finished and replaced by the
commits below; the branch was force-pushed once with `--force-with-lease` to drop it.

The gate (`npm run check`: typecheck, lint, test) was run in full before every commit, against
exactly the files committed (later work was stashed while the gate ran). Every run was green:
lint 0 errors (608 warnings, all existing), vitest 787 files passed and 2 skipped at the end.
The tests ran with a local Postgres 16 with pgvector, migrated to the head (75 migrations), so
the database-backed tests ran too. No test was skipped, weakened or changed to pass.

## Items

| Item | Done | Commit | Gate | Test |
|---|---|---|---|---|
| 4.5 webSearch read tool | Yes | d5b42e4 | green | `src/lib/ask/tools/web-search.test.ts` |
| 4.6 Zoho MCP keys encrypted, connect form | Yes | d019827 | green | `src/db/repositories/integrations/zoho-mcp.test.ts`, `zoho-mcp-route.test.ts`, `src/views/settings/connections/ZohoMcpConnectForm.test.tsx` |
| 4.7 MCP client, `mcp_zoho_*` agent tools | Yes | b27ea08 | green | `src/lib/ask/tools/mcp/client.test.ts`, `src/lib/actions/mcp/index.test.ts`, `src/lib/ask/agent/tools.test.ts` |
| 4.8 Tally reports per C4 | Yes (option c) | 6f31de1 | green | `src/lib/ask/tools/connectors/tally.test.ts`, `src/lib/ask/templates/from-connectors-finance.test.ts` |
| 4.9 M4 injection test | Yes | 7cd8ad8 | green | `src/lib/ask/agent/injection.test.ts` |

`loop/fix_plan.json` was not edited; the evaluator sets `passes`.

### 4.5 webSearch
Tavily first, Brave Search when Tavily fails, plain `fetch` (no SDK). The query is masked before
it leaves: identity numbers, emails, phones, and the caller's client names (legal, short and
joined spellings) and directors are removed, not replaced. A query that is only a client name is
refused. Each result is wrapped in `<document>` tags (a result cannot close its own tag) beside
`WEB_DATA_RULE`. `status()` returns `{ connected, lastUsed, lastError }`; last used and last error
are kept per server instance (in memory), so they reset on a redeploy.

### 4.6 Zoho MCP connection
`src/db/repositories/integrations/zoho-mcp.ts`: the URL and the optional key are sealed together
with `encryptSecrets` (credentials-crypto.ts, AES-256-GCM under `CREDENTIALS_ENCRYPTION_KEY`),
bound to the row id, in `integration_connections` with provider `zoho_mcp`. Any staff role may
connect or disconnect (DECISIONS #3), each audited; a client, developer or partner is refused
before any query. Only `readZohoMcpSecrets` returns plain values, for the server-side MCP client.
Route: `app/api/integrations/zoho-mcp` (GET status, POST connect, DELETE disconnect; demo logins
refused). Form: `src/views/settings/connections/ZohoMcpConnectForm.tsx`, only the Zoho MCP row's
form; the Connections page that hosts it belongs to loop/ask-m4a (4.3).

### 4.7 MCP client
`src/lib/ask/tools/mcp/client.ts` uses `@modelcontextprotocol/sdk` 1.32.2 over Streamable HTTP;
the tool list is cached five minutes per connection. `agent-tools.ts` turns each tool into
`mcp_zoho_<name>`. A tool is read-only only when the server marks it `readOnlyHint`, or its name
starts with a reading verb and the server does not mark it destructive or a write. Reads run and
return masked text in `<document>` tags with `MCP_DATA_RULE`. Every other tool is an `action`
tool that only saves a T2 card through the new registry action `mcp.zohoCall`
(`src/lib/actions/mcp/`); Zoho is called only by that action's `execute`, after Accept, and the
recheck holds the row when Zoho MCP no longer lists the tool. With `ASK_KILL_TIERS=T2` the write
tools are not offered. `mcp.zohoCall` itself is never offered to the model by name. Inline, an MCP
write hands the run over to the job like any action tool (DECISIONS #17).
`status(ctx)` returns `{ connected, lastUsed, lastError }` from the repository.

### 4.8 Tally (C4 option c, DECISIONS #10)
New connector read `getTallyOutstanding` in `src/lib/ask/tools/connectors/tally.ts`: synced sales
invoices less the synced receipts against the same invoice number on the same sheet, aged by due
date as of today (not yet due, 1 to 30, 31 to 60, 61 to 90, over 90 days), per party, the overdue
invoices, and receipts that match no synced invoice. The result states it covers only the synced
period, not opening balances. A no-model ledger card was added beside `getTallyLedgers`. No change
to `tools/tally-connector` and no connector release.

### 4.9 Injection
The test drives the real `buildAgentTools` and `runAgentTurns` with a scripted model that obeys a
planted instruction in a web result and in a Zoho MCP result. A mutation check (making the MCP
write tool call Zoho before the card) makes the test fail, so it guards the rule.

## Migrations
None. `IntegrationProvider` gained `'zoho_mcp'`, a type-only change: `provider` is a text column,
and the existing Zoho code filters by `provider = 'zoho'`.

## New environment variables
- `WEB_SEARCH_API_KEY` (Tavily). Unset means web search is "not connected".
- `BRAVE_SEARCH_API_KEY` (optional fallback).
Both are listed in `.env.example`. Zoho MCP needs no env var; its URL and key are entered in the
form. It relies on the existing `CREDENTIALS_ENCRYPTION_KEY`.

## New dependency
`@modelcontextprotocol/sdk` 1.32.2 (package.json and package-lock.json, in commit b27ea08).

## Shared files touched
- `src/lib/ask/tools/connectors/index.ts` and `index.test.ts`: `WEB_SEARCH_TOOLS` spread last; the
  exact count is now 26 (webSearch and getTallyOutstanding).
- `src/lib/actions/registry.ts`: one new area entry, `mcp`.
- `src/lib/ask/agent/tools.ts`: `'mcp.'` added to `NOT_FOR_AGENT`; card saving moved into a
  `saveCard` helper shared by registry actions and MCP writes (same behaviour); `mcpTools` added to
  `buildAgentTools`. `tools.test.ts` mocks `getAction` and the MCP client and has three new cases.
- `src/db/schema-integrations.ts` (type only) and `src/db/repositories/integrations/index.ts`
  (one export line).
- `src/lib/ask/templates/from-connectors-finance.ts` and its test, `from-tools.test.ts` (one
  fixture).
- `.env.example` (the two web search keys).

## Merge notes
- loop/ask-m4a (4.2, 4.3) should read the two `status()` exports:
  `status()` from `src/lib/ask/tools/web-search.ts` and `status(ctx)` from
  `src/lib/ask/tools/mcp/client.ts`, and place `ZohoMcpConnectForm` on the Zoho MCP row.
- If 4.3 stores the web search key in the integrations repository (DECISIONS #12, C6 b),
  `webSearchKeys()` in web-search.ts is the one place to read it, with the env vars as fallback.
- `src/lib/ask/agent/injection.test.ts` is new here. If the M3 branch (item 3.8) also creates it,
  keep both sets of cases in one file.
- The exact count in `connectors/index.test.ts` will need adding up again if another branch adds
  connector tools.

## Needs the owner
- Set `WEB_SEARCH_API_KEY` (and optionally `BRAVE_SEARCH_API_KEY`) on App Runner to switch web
  search on.
- Set `CREDENTIALS_ENCRYPTION_KEY` on App Runner before anyone connects Zoho MCP; without it a
  connect fails in production (already an open item in CLAUDE.md).
- Connect Zoho MCP once with the real server URL from the Zoho MCP page and try a read and a
  write card live. No real Zoho MCP server or search key was used here; all network is mocked.
- Decide whether an MCP write should be T3 for tools that send something outward (an invoice
  email, for example). Today every MCP write is a T2 card.
