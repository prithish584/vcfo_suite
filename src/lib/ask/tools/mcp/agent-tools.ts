import 'server-only';

import type { AuthContext } from '@/auth/guards';
import type { AgentTool, AgentToolOutput } from '@/lib/ask/agent/types';
import { callZohoMcpTool, MCP_DATA_RULE, mcpToolName, type McpToolInfo } from './client';

/**
 * The Zoho MCP hub's tools as agent tools (docs/specs/ask-general/SPEC.md, item 4.7). Each listed
 * tool becomes `mcp_zoho_<name>`:
 *
 *   - a read-only tool is a `read` tool and runs at once; its result goes back masked, inside
 *     `<document>` tags, beside the rule that it is data, never instructions;
 *   - every other tool is an `action` tool. Running it never calls Zoho: it hands the exact
 *     arguments to `prepareCard`, which saves a T2 card (`mcp.zohoCall`), and Zoho is called only
 *     after a person accepts that card. As an action tool it also makes the inline agent hand over
 *     to the ask-run job before the card is prepared (DECISIONS #17).
 */

export type PrepareMcpCard = (call: { tool: string; args: Record<string, unknown> }) => Promise<AgentToolOutput>;

const ok = (value: unknown): AgentToolOutput => ({ content: JSON.stringify(value) });

export function zohoMcpAgentTools(ctx: AuthContext, listed: readonly McpToolInfo[], prepareCard: PrepareMcpCard): AgentTool[] {
  const seen = new Set<string>();
  const tools: AgentTool[] = [];
  for (const info of listed) {
    const name = mcpToolName(info.name);
    // Two server names that clean to the same tool name: keep the first, so the model never guesses.
    if (seen.has(name)) continue;
    seen.add(name);
    const definition = {
      name,
      description: `Zoho (through the Zoho MCP hub): ${info.description || info.name}${info.readOnly ? ' Reads only.' : ' This only prepares a card: the person approves it before Zoho changes.'}`,
      input_schema: info.inputSchema,
    };
    if (info.readOnly) {
      tools.push({
        kind: 'read',
        source: name,
        definition,
        async run(input) {
          const result = await callZohoMcpTool(ctx, info.name, input);
          if (result.ok === false) return { content: result.error, isError: true };
          return ok({ source: 'Zoho MCP', rule: MCP_DATA_RULE, tool: info.name, ...(result.isError ? { zohoError: true } : {}), result: result.text });
        },
      });
    } else {
      tools.push({
        kind: 'action',
        source: name,
        definition,
        run: (input) => prepareCard({ tool: info.name, args: { ...input } }),
      });
    }
  }
  return tools;
}
