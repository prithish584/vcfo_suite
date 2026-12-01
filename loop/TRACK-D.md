# Track D: Connections (M4 items 4.1 to 4.4), branch `loop/ask-m4a`

Run of 1 Dec 2026 (unattended cloud session). The WIP commit `a0d6fb6` ("parallel track stopped
mid-item") was reviewed, kept as it was and split into the 4.1 commit; the branch was force-pushed
with `--force-with-lease` once to replace it. No migration. No new npm dependency. `loop/fix_plan.json`
was not edited.

## Environment

- Local Postgres 16 in the container (`apt` package `postgresql-16-pgvector` added for migration
  0047's `vector` extension), `npm run db:migrate` (all 75 migrations) and `npm run db:seed` ran
  clean. Docker is not available here, so MinIO was not started and `npm run dev` was replaced by
  `npx next dev -p 3200` (the `predev` hook calls Docker).
- Gate: `npm run check` (typecheck, lint, vitest) before every commit. Lint stayed at 0 errors and
  608 warnings, the same count as before this run.

## Items

| Item | Done | Commit | Gate before commit |
|---|---|---|---|
| 4.1 Zoho routes use `requireStaff`, audited connect and disconnect | Yes | `69bb2d2` | green: 781 files passed, 2 skipped; 0 lint errors |
| 4.2 `GET /api/connections` | Yes | `180ea82` | green: 782 files passed, 2 skipped; 0 lint errors |
| 4.3 Connections section in Settings | Yes, with the C6 form left out (see below) | `2977ae6` | green: 783 files passed, 2 skipped; 0 lint errors |
| 4.4 Chat Connect button | Yes, except the live-model browser check | `98ac047` | green: 784 files passed, 2 skipped; 0 lint errors |

### 4.1
- Every route in `app/api/integrations/zoho/*` uses the new `requireStaff` guard (`src/auth/guards.ts`).
  The integrations repository admits any staff role (`assertIntegrationStaff`) and refuses clients,
  developers and partners before any query.
- `saveFirmConnection` and `disconnectFirmConnection` write the audit entry under the caller's own
  name (already in the repository; now proven for an intern and a manager).
- `?return=connections` on connect brings the person back to Settings > Connections; a non-admin
  always returns there (`src/lib/connections/paths.ts`, `connectionsPath`).
- Tests: `src/lib/integrations/zoho/routes.test.ts` (intern 200, client 403 on every route, callback
  saves as the intern), `src/db/repositories/integrations/integrations.test.ts` (audit rows). The
  fix plan names `app/api/integrations/zoho` for the test, but vitest only reads `src/` and `tests/`,
  so the route tests sit in `src/lib/`.

### 4.2
- `app/api/connections/route.ts` (staff only) calls `src/lib/connections/status.ts`
  (`listConnections`), which reads each connector on its own; one that throws shows as an error row.
- Sources: Microsoft 365 from `getOutlookStatus`; Zoho from `getFirmConnection` (state, last used,
  last error); GSTZen from `gstzenGate`; Tally from the new `tallyConnectorSummary` in
  `src/db/repositories/receivables/tally-sync.ts` (paired PCs on sheets the caller may edit, online
  count, last seen); WhatsApp from `readWhatsAppConfig`; Email from `EMAIL_PROVIDER`, the From
  address and `RESEND_API_KEY`; Web search and Zoho MCP from `src/lib/connections/optional.ts`.
- Pure data (ids, labels, DTO) in `src/data/connections.ts`.
- Tests: `src/lib/connections/route.test.ts` (each connector's state for staff, 403 for a client,
  no token, key or password in the body) and two cases in `tally-sync.test.ts`.

### 4.3
- `src/views/settings/connections/Connections.tsx`: "Your mailbox" first, reusing
  `OutlookMailboxCard` (C7: it left the Email section and the Settings column), then "Firm
  connections", one row per connector with the Spectrum status chip, purpose, detail, last used,
  last error, one Connect / Reconnect / Manage button that goes to the existing route or page, and
  Disconnect behind `InlineConfirm`.
- `AccountSettings.tsx`: the Email section is now Connections. `sections.ts` maps `?tab=email`,
  `#email` (ComposeMail's link), `?outlook=` and `?zoho=` to Connections when the role has it.
  `use-account-settings.ts` reads `/api/outlook` once so "Use Outlook photo" still works.
- Tests: `Connections.test.tsx` (rows, chips, buttons and Disconnect from a mocked
  `/api/connections`), `sections.test.ts` (`?tab=connections` and the old Email names).
- Browser: signed in as the seeded project lead at 1440 px and 390 px; every row showed its real
  local state (nothing configured locally, so Zoho, GSTZen, WhatsApp and Email "Not set up"; Tally,
  Zoho MCP and Web search "Not connected"; Tally's Connect opens `/receivables/manager`), no
  horizontal scroll. Screenshots are in `loop/logs/connections-1440.png` and
  `loop/logs/connections-390.png`; `loop/logs` is gitignored, so they are local to this container only.

### 4.4
- Connector refusals that a connection fixes carry `connect: '<connector id>'`: Zoho
  (`not_connected`, `needs_reconnect`), Outlook and SharePoint (`not_connected`, `reconnect`).
  Their copy now says "Settings > Connections" instead of "Firm settings > Integrations" or
  "Settings, Email".
- `src/lib/connections/connect-hint.ts` reads this turn's tool results. The answer path
  (`pipeline.ts`, staff shells only) and the agent's closing answer (`agent/answer.ts`) set
  `answer.connect` and drop any `connect` the model wrote itself. `answerEnvelopeSchema` has the new
  optional `connect` field.
- `src/components/ask/ConnectPrompt.tsx`, drawn in `AskThread.tsx` for staff: "Zoho is not
  connected." and one Connect link to Settings > Connections for the role.
- Tests: `src/components/ask/__tests__/ConnectPrompt.test.tsx` (button, link, hint reader),
  `agent/answer.test.ts` (hint set from a Zoho not-connected result; a model-written hint dropped),
  and new assertions in the Zoho, Outlook and SharePoint connector tests.
- Not done: the browser check of the chat, because it needs a live model (Bedrock) to call the tool.

## Shared files touched (watch at merge with `loop/ask-m4b`)

- `src/auth/guards.ts` (adds `requireStaff`).
- `src/db/repositories/integrations/{access,connections,hub,index}.ts` and `integrations.test.ts`
  (`assertFirmIntegrationAdmin` removed). `loop/ask-m4b` stores Zoho MCP keys in this repository
  (4.6), so expect a merge here.
- `src/db/repositories/receivables/{tally-sync,index}.ts`.
- `src/data/ask/schema.ts` (answer envelope `connect`), `src/lib/ask/pipeline.ts`,
  `src/lib/ask/agent/answer.ts`, `src/components/ask/AskThread.tsx`.
- `src/lib/ask/tools/connectors/{zoho,outlook,sharepoint}.ts`, `src/lib/sharepoint/client-folder.ts`.
- `src/views/settings/AccountSettings.tsx`, `account/{sections,use-account-settings,IdentityCard}.ts(x)`.

## Migrations

None.

## Needs the owner

1. **C6 (b) key form not built.** WhatsApp, Email and Web search rows show their server status only,
   with no Connect button. The form needs a firm key store in the integrations repository and
   `send-email.ts` / `send-whatsapp.ts` reading it before the env vars. That touches the email path
   (golden rule 6), so it was left for an item of its own. Say whether to build it next.
2. **At merge with `loop/ask-m4b`:** replace the two bodies in `src/lib/connections/optional.ts` with
   calls to `status()` from `src/lib/ask/tools/web-search.ts` and `src/lib/ask/tools/mcp/client.ts`
   (same `{connected, lastUsed, lastError}` shape). Give the Zoho MCP row a `connectHref` (or its
   4.6 form), and have the MCP and web search tools return `connect: 'zoho_mcp'` / `'web_search'`
   when they are not connected, so the chat Connect button covers them too.
3. **Zoho reads in Ask:** `zohoOrgForAsk` still lets only firm-wide admins read the firm's own books
   (`not_permitted` for others). The fix plan's note keeps Firm settings > Integrations admin-only;
   staff now connect from Settings > Connections. Say if the Ask read rule should widen too.
4. **GSTZen** has no Connect for managers and project leads: its switch is in Settings > Agents,
   which only admins open. Admins get a Manage link there.
5. **Live checks:** the chat Connect button with a real model, and Zoho connect as an intern against
   a real Zoho app (needs `ZOHO_CLIENT_ID` and the secret).
6. **Seen, not changed:** the Outlook callback appends `?outlook=connected` to the super admin's
   settings path, which already holds `?tab=profile`, giving a malformed address. This predates this run.
