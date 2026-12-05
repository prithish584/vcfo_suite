# Sources and search recipes

## Contents
1. MCP servers
2. Packages
3. GitHub search
4. Community
5. UI references (open)
6. UI references (login needed)

## 1. MCP servers
- Official registry, JSON API, best for agents:
  `https://registry.modelcontextprotocol.io/v0/servers?search=<term>`
- Glama, largest index: `https://glama.ai/mcp/servers?query=<term>`
- Also: https://mcp.so, https://smithery.ai (PulseMCP blocks automated fetches)
- Always check the vendor's own site first. Many vendors ship an official MCP server (for example Zoho: https://www.zoho.com/mcp/).

## 2. Packages
- npm: `npm search <term>` or https://www.npmjs.com/search?q=<term>
- PyPI: https://pypi.org/search/?q=<term>

## 3. GitHub search
Use `gh search repos` (via agent-reach) or https://github.com/search.
Useful qualifiers:
```
<term> in:name,readme,description
stars:>20
pushed:>YYYY-MM-DD        (use a date ~6 months ago)
archived:false
language:TypeScript
topic:mcp
license:mit
```
Example: `gh search repos "zoho mcp" --sort stars --limit 20`
Also check `awesome-<topic>` lists.

## 4. Community
Use the `agent-reach` skill for Reddit, Hacker News, X, YouTube and blogs.
Search for: "<thing> problems", "<thing> alternative", "<thing> vs", "I built <thing>".

## 5. UI references, open (no login)
| Source | Use for | URL |
|---|---|---|
| Component Gallery | how 95 design systems build one component | https://component.gallery |
| shadcn blocks | ready layouts with code | https://ui.shadcn.com/blocks |
| Shopify Polaris | admin, forms, commerce | https://polaris-react.shopify.com |
| GitHub Primer | dev tools, dense lists | https://primer.style |
| Vercel Geist | clean dev UI | https://vercel.com/geist/introduction |
| Atlassian | work tools, tables, boards | https://atlassian.design |
| IBM Carbon | data-heavy enterprise | https://carbondesignsystem.com |
| Material 3 | mobile patterns (JS-rendered, use browser) | https://m3.material.io |
| recent.design | landing pages (was Godly) | https://recent.design |
| Laws of UX | why a pattern works | https://lawsofux.com |
| ui-ux-pro-max skill | offline search: styles, palettes, UX rules | local |

## 6. UI references, login or paid
- Mobbin: real app screens and flows. Free account is limited. Has an official MCP and skills (https://github.com/mobbin/skills).
- Page Flows: full user flows recorded. Paid.
- Refero: large screen library. Mostly paid.
- screensdesign.com (was UI Sources): mobile app screens.
Use these only if the user is logged in in the browser.
