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
| `app/api/mcp/route.ts` | The endpoint. 404 until a key is set or while `FIRM_OS_MCP_OFF=1`; 401 for a wrong key; 403 when nobody with a staff login is asking. GET and DELETE are 405 (no event stream, no sessions). |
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
- Only active staff logins (`systemActorContextByEmail` + `isStaffRole`); never a client, partner or
  developer.
- Results are masked with `maskIdentityNumbers` (PAN, Aadhaar, passport, DIN); GSTIN and CIN stay.
- Audit rows `firm_os.mcp.read` and `firm_os.mcp.propose` hold the tool name and argument keys,
  never values or results.

## Settings

| Where | Setting | Value |
| --- | --- | --- |
| VCFO Suite | `FIRM_OS_MCP_TOKEN` (or `_SECRET_ID`) | the shared key |
| VCFO Suite | `FIRM_OS_MCP_SERVICE_EMAIL` | optional fallback login |
| VCFO Suite | `FIRM_OS_MCP_WRITES` | optional, `cards` |
| Firm OS | `VCFO_MCP_URL` | `https://vcfosuite.com/api/mcp` |
| Firm OS | `VCFO_MCP_TOKEN` | the same shared key |

Tests: `src/lib/firm-os-link/*.test.ts` (fakes), `tests/firm-os-link/route.test.ts` (the official
MCP SDK client against the route over a fake fetch). No call to live data.
