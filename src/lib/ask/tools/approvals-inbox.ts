import 'server-only';

import { listApprovalsInbox } from '@/db/repositories/approvals-inbox';
import { countApprovals } from '@/lib/approvals';
import { APPROVALS_INBOX_TOOL } from '@/lib/ask/templates/from-approvals';
import type { StaffAreaContext } from './staff-areas';
import { numberArg, type AskTool } from './types';

/**
 * Ask VCFO's read of the one approval inbox (Phase 4 item 4): the same list as the control room
 * card, through `listApprovalsInbox` and its role scope. Read-only. Items carry titles, company
 * names, kinds, dates and in-app links; never an OTP or a field value.
 */
export const LIST_APPROVALS_INBOX_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: APPROVALS_INBOX_TOOL,
    description:
      'Everything waiting for the caller to approve or act on: Ask review cards, step approvals, OTP requests and certifier checks, theirs first, soonest to lapse first. Use for "what is waiting for me", "what do I need to approve".',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { limit: { type: 'integer', description: 'How many items to return, 1 to 12' } },
      required: [],
      additionalProperties: false,
    },
  },
  run: async ({ ctx, data }, input) => {
    const items = await listApprovalsInbox(ctx, data.now);
    return { count: items.length, byKind: countApprovals(items), top: items.slice(0, numberArg(input, 'limit', 8, 12)) };
  },
};
