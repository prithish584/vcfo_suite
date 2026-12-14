# Firm OS link (Dec 2026)

SBC Firm OS asks VCFO Suite about any client through one Model Context Protocol endpoint,
`POST /api/mcp`. Firm OS already has the client side: its "vCFO Suite" connector, set with
`VCFO_MCP_URL` and `VCFO_MCP_TOKEN`. The other direction (VCFO Suite starts Firm OS console agents
from a Run on portal card) is `src/lib/firm-agents/`, PR #162.

```
 Firm OS (Jarvis)                         VCFO Suite
 ────────────────                         ──────────
 person asks  ──►  vCFO Suite connector ──POST /api/mcp──►  key check (FIRM_OS_MCP_TOKEN)
                   Bearer key                               │
                   X-VCFO-Acting-User: email                ▼
                                                            act as that active staff login
                                                            (else FIRM_OS_MCP_SERVICE_EMAIL, else 403)
                                                            │
                                                            ▼
                                                            scoped repositories (as in Ask VCFO)
                                                            │
 answer  ◄────────────────────── masked JSON ◄──────────────┘
```

## Files

| File | What it does |
| --- | --- |
| `app/api/mcp/route.ts` | The endpoint. Takes a sign-in access token or the shared key. 404 only while `FIRM_OS_MCP_OFF=1`, or with the sign-in off (`MCP_OAUTH_OFF=1`) and no key; 401 with the sign-in challenge otherwise; 403 when nobody with a staff login is asking (key path). GET and DELETE are 405 (no event stream, no sessions). |
| `src/lib/firm-os-link/config.ts` | Settings (pure). |
| `src/lib/firm-os-link/auth.ts` | Key check (`timingSafeEqual`, 32 characters at least) and the acting person. |
| `src/lib/firm-os-link/protocol.ts` | JSON-RPC: initialize, ping, tools/list, tools/call (pure). |
| `src/lib/firm-os-link/catalog.ts` | Runs one tool: masked JSON text, cut at 60,000 characters, audited by name and argument keys only. |
| `src/lib/firm-os-link/link-tools.ts` | The tool list (pure, takes bound sources). |
| `src/lib/firm-os-link/link-data.ts` | The full reads (pure, takes a bound data port): `searchVcfo`, `getClientProfile`, `readDocument`, and `queryRecords` over every area. |
| `src/lib/firm-os-link/server-tools.ts` | The real sources: actor, Ask VCFO reads and the data port bound to the person, card port, audit. |

## Tools

Reads (all `readOnlyHint: true`, so Firm OS runs them at once): `getClientSnapshot` (one client:
progress, registrations, compliances overdue / due next / recently filed, open tasks and document
requests), `listRegistrations` (one client or all, `expiringWithinDays`), `getChangeStatus`, and the
Ask VCFO reads in `READ_TOOL_NAMES` (32), and the full reads below. Firm OS caps all its connectors at 64 tools, so the list is
kept short. `checkGstin` (an outside call) and the Outlook mail reads are not offered.

Writes: only with `FIRM_OS_MCP_WRITES=cards`. Five `propose_*` tools (`tasks.create`,
`records.update`, `registrations.setField`, `registrations.setExpiry`, `statuses.setStep`), all T2.
Each only prepares an approval card in the person's Approvals inbox (72 hours); nothing changes until
they accept it in VCFO Suite. Firm OS also holds every non-read tool for the person's yes first, so
there are two gates. Never T3 or T4: no mail, WhatsApp, filing, payment, signing or invite.

### Full reads (Dec 2026, `feature/mcp-full-access-farhath`)

Owner: "whatever data the user has, the agent connected via MCP should be able to answer everything:
client data, any document, anything." Four tools in `link-data.ts`, read only:

| Tool | Answers |
| --- | --- |
| `searchVcfo` | Free text across every area the login reaches, plus the knowledge library; every word must match; grouped per area with counts. Checklist steps are left out of free text (noise). |
| `getClientProfile` | One client: master data, parent and Indian entity, client contact, firm team, proposed directors (names only), registrations, open tasks, requests, filings overdue and due in 30 days, coming meetings, expiries in 90 days, pinned notes, latest documents. |
| `readDocument` | The text of one vault document (PDF, Word, Excel, CSV, text; `fileText` from the SharePoint reader) by id, or by client and file name; 20,000 characters a page with `offset`; 25 MB cap; pictures and scans answer `unreadable` or `no_text`. Opened only through `resolveVaultFile`, so a file the login cannot see is "not visible". The text is wrapped in `<document>` as data. |
| `queryRecords` | Ask VCFO's query engine with more entities and paging (`offset`, up to 200 rows): Ask's clients, projects, steps, tasks, requests, compliances, receivables, plus documents, notes, messages, expiries, registrations, meetings, activity, approvals, budgets, labourRegisters, todos, people (firm admins only). Replaces the Ask `queryRecords` on the link. |

Also offered now (Ask VCFO reads): `getBoardMeeting`, `listBoardMinutesDue`, `listRecentReceipts`,
`listReceivablesFollowUps`, `listSharePointClientFolders`, `searchClientFolder`, `readClientFile`,
`getTallyLedgers`, `listTallyVouchers`, `getTallyOutstanding`, `listZohoInvoices`, `listZohoContacts`.
About 43 tools with cards on, under Firm OS's 64.

A repository that refuses an area for the login (people for non-admins) shows as
`not_available`, never as an error. Client messages are read without an engagement id, because the
per-project read marks them as read.

## Scope and safety

- Owner's rule (Dec 2026): the link shows exactly what the login shows in the app, no more and no
  less. Every read uses the person's own scope (the pages' scope, not the chat's `chatScope`): a
  firm admin sees the firm, a manager or lead their own clients, a person limited to chosen clients
  only those. Before this, staff read firm-wide through the link, as in Ask VCFO.
- A client login may connect through the sign-in (not the shared key). It gets only the full reads
  and `listRegistrations`, over `CLIENT_AREAS` (projects, requests, compliances, shared documents,
  expiries, registrations, meetings, budgets, approvals), each through a repository that already
  limits a client to its own rows; never the staff tools, notes, messages, activity, work board,
  receivables, people or the card tools, whatever `FIRM_OS_MCP_WRITES` says.
- Proposals use the person's own scope: a card only on their own clients.
- `mayUseLink(ctx, { clients })` (`src/lib/mcp-oauth/server.ts`): active staff with Ask VCFO
  (`ask.view`) on both ways in; a client login with its client on the sign-in path only; never a
  client partner (`partner`, the receivables-only login, off unless `RECEIVABLES_EXTERNAL=on`;
  `systemTokenContext` refuses it too), developer, demo login or view-as. The firm's partners sign
  in as `super_admin` or `admin` and get the firm, as in the app. The person's module keys and
  client scope (roles plus) come with them.
- Results are masked with `maskIdentityNumbers` (PAN, Aadhaar, passport, DIN); GSTIN and CIN stay.
- Audit rows `firm_os.mcp.read` and `firm_os.mcp.propose` hold the tool name and argument keys,
  never values or results.

## Sign in with a VCFO login (OAuth 2.1, Dec 2026)

`/api/mcp` also works the standard MCP way: paste `https://vcfosuite.com/api/mcp` into Claude's custom
connectors, or press Connect in Firm OS, and sign in with a VCFO Suite login. The app then acts as that
person, with their role, module keys and client scope. No table: clients, codes and tokens are signed
(HS256, a key per kind from `AUTH_SECRET` by HKDF, the previous secret still verifies). A sign-in
makes one row in `user_sessions` ("MCP connector: <app>" in the person's Devices list); signing that
row out, or the revocation endpoint, ends the connection at once.

```
 App (Claude, Firm OS)                    VCFO Suite
 ─────────────────────                    ──────────
 POST /api/mcp (no token)  ─────────────► 401  WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource"
 GET /.well-known/oauth-protected-resource ► { resource: .../api/mcp, authorization_servers: [origin] }
 GET /.well-known/oauth-authorization-server ► endpoints below
 POST /api/oauth/register  ─────────────► 201 { client_id (signed: name + callbacks) }
 browser ► /oauth/authorize?...&code_challenge (S256)&resource
           signed out ► /login?next=/oauth/authorize?... ► back after sign-in
           not staff with Ask VCFO ► refusal page
           consent: "<app> wants to use VCFO Suite as you"  [Allow] [Cancel]
           POST /api/oauth/authorize (consent token bound to person + request)
 callback ◄── 303 ?code (120 s) &state &iss
 POST /api/oauth/token  code + verifier ► person read again, device row made
                        ◄── access token (1 h, aud = /api/mcp) + refresh token (30 days)
 POST /api/mcp  Bearer <access>  ───────► device row live? person still allowed? ► tools as that person
 POST /api/oauth/token  refresh_token ──► same device row, new tokens
 POST /api/oauth/revoke token ──────────► device row signed out
```

| File | What it does |
| --- | --- |
| `src/lib/mcp-oauth/config.ts` | Origin, endpoints, metadata (pure). |
| `src/lib/mcp-oauth/jwt.ts` | Signed tokens with `node:crypto`; a kind never passes as another. |
| `src/lib/mcp-oauth/clients.ts` | Registration (RFC 7591), callback match (loopback any port), PKCE. |
| `src/lib/mcp-oauth/grants.ts` | Authorize check, consent token, code, token endpoint, access token read. |
| `src/lib/mcp-oauth/http.ts` | Body limit 16 KB, form or JSON fields, CORS. |
| `src/lib/mcp-oauth/server.ts` | `mayUseLink`, the person (`systemTokenContext`), device row, audit `firm_os.mcp.connected`. |
| `app/.well-known/*/[[...path]]/route.ts`, `app/api/oauth/*/route.ts`, `app/oauth/authorize/page.tsx` | The thin routes and the consent page. |

Limits: a code has no table, so it can be replayed within its 120 s, and PKCE means only the app that
started the sign-in can use it. A refresh token is not single use; revoking the device row ends it.
Microsoft sign-in returns to the role home, not to the consent page (`next` is lost): open the
connect link again after signing in. A client id stops working if both `AUTH_SECRET` and
`AUTH_SECRET_PREVIOUS` rotate away; the app registers again.

## Settings

| Where | Setting | Value |
| --- | --- | --- |
| VCFO Suite | `FIRM_OS_MCP_TOKEN` (or `_SECRET_ID`) | the shared key |
| VCFO Suite | `FIRM_OS_MCP_SERVICE_EMAIL` | optional fallback login |
| VCFO Suite | `FIRM_OS_MCP_WRITES` | optional, `cards` |
| Firm OS | `VCFO_MCP_URL` | `https://vcfosuite.com/api/mcp` |
| Firm OS | `VCFO_MCP_TOKEN` | the same shared key (only for the shared-key fallback) |
| VCFO Suite | `MCP_OAUTH_ISSUER` | optional, the public https origin (default: `SITE_URL`) |
| VCFO Suite | `MCP_OAUTH_OFF` | optional, `1` switches the sign-in off |

Tests: `src/lib/firm-os-link/*.test.ts` and `src/lib/mcp-oauth/*.test.ts` (fakes),
`tests/firm-os-link/route.test.ts` and `tests/mcp-oauth/flow.test.ts` (the official MCP SDK client
against the routes over a fake fetch; the flow test goes register → consent → token → tools/list →
refresh → revoke). No call to live data.
