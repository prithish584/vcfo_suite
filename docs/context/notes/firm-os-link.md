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
| `src/lib/firm-os-link/server-tools.ts` | The real sources: actor, Ask VCFO reads bound to the person, card port, audit. |

## Tools

Reads (all `readOnlyHint: true`, so Firm OS runs them at once): `getClientSnapshot` (one client:
progress, registrations, compliances overdue / due next / recently filed, open tasks and document
requests), `listRegistrations` (one client or all, `expiringWithinDays`), `getChangeStatus`, and the
Ask VCFO reads in `READ_TOOL_NAMES` (20). Firm OS caps all its connectors at 64 tools, so the list is
kept short. `checkGstin` (an outside call) and the Outlook mail reads are not offered.

Writes: only with `FIRM_OS_MCP_WRITES=cards`. Five `propose_*` tools (`tasks.create`,
`records.update`, `registrations.setField`, `registrations.setExpiry`, `statuses.setStep`), all T2.
Each only prepares an approval card in the person's Approvals inbox (72 hours); nothing changes until
they accept it in VCFO Suite. Firm OS also holds every non-read tool for the person's yes first, so
there are two gates. Never T3 or T4: no mail, WhatsApp, filing, payment, signing or invite.

## Scope and safety

- Reads use the person's chat scope (`chatScope`): firm-wide for staff, as in Ask VCFO. A person
  limited to chosen clients keeps that limit.
- Proposals use the person's own scope: a card only on their own clients.
- Only active staff logins with Ask VCFO (`ask.view`), read by `systemTokenContext` and checked by
  `mayUseLink` (`src/lib/mcp-oauth/server.ts`) on both ways in; never a client, partner, developer,
  demo login or view-as. The person's module keys and client scope (roles plus) come with them.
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
