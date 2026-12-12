import { maskIdentityNumbers } from '@/lib/ask/mask';
import type { McpTool, ProtocolServer, ToolOutcome } from './protocol';

/**
 * The tools as Firm OS sees them, and how one call runs. Pure: the tools come in already bound to
 * the person asking (`server-tools.ts`), so the tests pass fakes.
 *
 * Every result is JSON text, masked for identity numbers (PAN, Aadhaar, passport, DIN) and cut at
 * MAX_TEXT. Every call is audited by name and argument keys only, never values or results.
 */

export const MAX_TEXT = 60_000;

export interface LinkTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** True for a read. False for a propose_ tool, which only prepares an approval card. */
  readOnly: boolean;
  run(input: Record<string, unknown>): Promise<unknown>;
}

/**
 * A message the person should see as the answer, not as a crash (bad input, unknown client, many
 * matches). It goes back as a normal result `{"error": "..."}`, as Ask VCFO's own reads answer
 * `{ error: 'no_match' }`: Firm OS turns an `isError` result into a generic failure, and the
 * person would lose the reason.
 */
export class LinkToolError extends Error {}

export type AuditCall = (entry: { tool: string; readOnly: boolean; argKeys: string[]; result: 'ok' | 'failed' }) => Promise<void> | void;

export function toMcpTool(tool: LinkTool): McpTool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: tool.readOnly
      ? { readOnlyHint: true, openWorldHint: false }
      : { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  };
}

/** The value as masked JSON text, cut to MAX_TEXT with a note when it is longer. */
export function resultText(value: unknown): string {
  const raw = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  const masked = maskIdentityNumbers(raw);
  return masked.length > MAX_TEXT ? `${masked.slice(0, MAX_TEXT)}\n[cut: the result was longer than ${MAX_TEXT} characters; ask for one client or a smaller limit]` : masked;
}

export function linkServer(tools: readonly LinkTool[], audit: AuditCall): ProtocolServer {
  const byName = new Map(tools.map((t) => [t.name, t]));
  return {
    tools: tools.map(toMcpTool),
    async call(name, args): Promise<ToolOutcome> {
      const tool = byName.get(name);
      if (!tool) return { text: 'Unknown tool.', isError: true };
      const argKeys = Object.keys(args).sort();
      try {
        const value = await tool.run(args);
        await safeAudit(audit, { tool: name, readOnly: tool.readOnly, argKeys, result: 'ok' });
        return { text: resultText(value), isError: false };
      } catch (error) {
        await safeAudit(audit, { tool: name, readOnly: tool.readOnly, argKeys, result: 'failed' });
        if (error instanceof LinkToolError) return { text: resultText({ error: error.message }), isError: false };
        console.error('[firm-os-link] tool failed', name, error instanceof Error ? error.message : error);
        return { text: 'VCFO Suite could not read that just now. Try again, or ask in VCFO Suite.', isError: true };
      }
    },
  };
}

async function safeAudit(audit: AuditCall, entry: Parameters<AuditCall>[0]): Promise<void> {
  try {
    await audit(entry);
  } catch {
    // The audit is best effort; a failed write never fails the read.
  }
}
