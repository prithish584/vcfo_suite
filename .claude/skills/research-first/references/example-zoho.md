# Worked example: "add Zoho CRM to my app"

## 0. Frame
Ask one question: "Which Zoho parts do you need? (a) CRM only (b) CRM + Books (c) many apps"

## 1. Code prior work (real results, checked Dec 2026; re-check liveness each time)
- Vendor: Zoho ships an official MCP builder for CRM, Mail, Desk, Projects, Books and more: https://www.zoho.com/mcp/
  Also zoho/analytics-mcp-server: https://github.com/zoho/analytics-mcp-server
- Registry: https://registry.modelcontextprotocol.io/v0/servers?search=zoho lists Devart CRM/Desk servers,
  asklokesh/zoho-crm-mcp-server, pipeworx-io/mcp-zoho_crm.
- Glama lists 50+ community Zoho servers: https://glama.ai/mcp/servers?query=zoho
- PyPI: zoho-crm-mcp.

```
┌──────────────────────────────┬──────────┬───────────────────────────────┐
│ candidate                    │ verdict  │ why                           │
├──────────────────────────────┼──────────┼───────────────────────────────┤
│ Zoho official MCP            │ adopt    │ official, covers many apps    │
│ asklokesh/zoho-crm-mcp-server│ extend?  │ check last push + license     │
│ write our own                │ only if  │ official one lacks a need     │
└──────────────────────────────┴──────────┴───────────────────────────────┘
```

## 2. UI references (if there is a settings or connect screen)
"Connect an integration" pattern: look at Linear integrations page, Vercel integrations, Notion connections
(component.gallery has no "integration card" entry, so use live apps).

## 3–5
Mirror taste, show 2–3 sketches of the connect flow, build the smallest piece (OAuth + one read call),
prove it with real output.
