import 'server-only';

import { z } from 'zod';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { callZohoMcpTool, listZohoMcpTools } from '@/lib/ask/tools/mcp/client';
import { recheckOf, STAFF_ROLES } from '../shared';
import { defineAction, type ActionContext, type AnyAction } from '../types';

/**
 * Zoho MCP writes (docs/specs/ask-general/SPEC.md, item 4.7). The agent sees each Zoho MCP tool
 * as its own `mcp_zoho_*` tool (`src/lib/ask/tools/mcp/agent-tools.ts`); a tool that is not
 * read-only never runs from the model. It prepares this T2 card instead, holding the tool's name
 * and the exact arguments as JSON, and the MCP call happens only when a person accepts the card.
 *
 * The action is not offered to the model under its own name (`NOT_FOR_AGENT` in
 * `src/lib/ask/agent/tools.ts`); the card path finds it through the registry.
 */

export const ZOHO_MCP_CALL = 'mcp.zohoCall';

const input = z.object({
  /** The MCP server's own tool name, as it listed it. */
  tool: z.string().trim().min(1).max(128),
  /** The tool's arguments as a JSON object. */
  value: z.string().max(20_000),
});
type Input = z.infer<typeof input>;

/** The arguments, or null when the value is not a JSON object. */
export function mcpArgs(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** What the card shows: one line per argument, identity numbers masked. */
function display(args: Record<string, unknown>): string {
  const lines = Object.entries(args).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  return maskIdentityNumbers(lines.join('\n') || '(no arguments)').slice(0, 2000);
}

async function check(actx: ActionContext, data: Input) {
  const args = mcpArgs(data.value);
  const listed = await listZohoMcpTools(actx.auth);
  const found = listed.some((t) => t.name === data.tool);
  return recheckOf(
    [
      args ? { rule: 'format', ok: true } : { rule: 'format', ok: false, message: 'The arguments are not a JSON object.' },
      found ? { rule: 'scope', ok: true } : { rule: 'scope', ok: false, message: 'Zoho MCP is not connected, or it no longer offers this tool.' },
    ],
    { oldValue: '', value: data.value, displayOld: '', displayNew: args ? display(args) : data.value.slice(0, 200) },
  );
}

const zohoCall = defineAction({
  name: ZOHO_MCP_CALL,
  description: 'Run one Zoho MCP tool that changes something in Zoho, after a person accepts the card.',
  input,
  tier: 'T2',
  roles: STAFF_ROLES,
  async preview(actx, data) {
    const checked = await check(actx, data);
    return {
      title: `Zoho: ${data.tool}`,
      tier: 'T2',
      engagementId: null,
      rows: [
        {
          action: ZOHO_MCP_CALL,
          target: { tool: data.tool },
          label: `Run ${data.tool} in Zoho`,
          oldValue: checked.oldValue,
          newValue: checked.value,
          displayOld: checked.displayOld,
          displayNew: checked.displayNew,
          sensitive: false,
          source: { kind: 'message' },
          checks: checked.checks,
          ...(checked.heldReason ? { heldReason: checked.heldReason } : {}),
        },
      ],
    };
  },
  recheck: (actx, data) => check(actx, data),
  async execute(actx, data) {
    const args = mcpArgs(data.value);
    if (!args) return { ok: false, error: 'The arguments are not a JSON object.' };
    const result = await callZohoMcpTool(actx.auth, data.tool, args);
    if (result.ok === false) return { ok: false, error: result.error };
    // Zoho's own words are not echoed: they are outside text, and the summary is shown as ours.
    if (result.isError) return { ok: false, error: `Zoho refused ${data.tool}. Open Zoho to see why.` };
    return { ok: true, summary: `Ran ${data.tool} in Zoho` };
  },
});

export const actions: AnyAction[] = [zohoCall];
