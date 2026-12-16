/**
 * THE RESULT: the agent ends its last turn with one JSON block (the packet asks for it). This reads
 * the last such block in a reply. Nothing is saved here: the person presses Save on the card, and
 * the save goes through the same checks as a result from the built-in GST agent. Pure.
 */

const FENCE = /```(?:json)?\s*\n?([\s\S]*?)```/gi;

export function lastJsonBlock(reply: string): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null;
  for (const m of reply.matchAll(FENCE)) {
    try {
      const v: unknown = JSON.parse((m[1] ?? '').trim());
      if (v && typeof v === 'object' && !Array.isArray(v)) found = v as Record<string, unknown>;
    } catch {
      // Not JSON: a code block of something else.
    }
  }
  return found;
}

export const ARN_LIKE = /^[A-Z]{2}[0-9A-Z]{8,20}$/;

/** A return's result (GSTR-1, GSTR-3B, GSTR-9/9C): the ARN, the challan (CPIN/CIN) and the status, as text only. */
export interface ReturnResult {
  arn: string | null;
  challan: string | null;
  status: string | null;
  filedOn: string | null;
}

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function readReturnResult(block: Record<string, unknown> | null): ReturnResult | null {
  if (!block) return null;
  const arnRaw = text(block.arn, 40)?.toUpperCase() ?? null;
  const arn = arnRaw && ARN_LIKE.test(arnRaw) ? arnRaw : null;
  const challanRaw = text(block.challan ?? block.cpin ?? block.cin, 40)?.toUpperCase() ?? null;
  const challan = challanRaw && /^[0-9A-Z]{8,30}$/.test(challanRaw) ? challanRaw : null;
  const status = text(block.status, 60);
  const filedOn = text(block.filedOn ?? block.arnDate, 20);
  if (!arn && !challan && !status) return null;
  return { arn, challan, status, filedOn };
}
