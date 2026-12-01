import 'server-only';

import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import { createAskChangeset } from '@/db/repositories/ask-changesets';
import { listMemoriesForPrompt, proposeMemory } from '@/db/repositories/ask-memories';
import { lockAskRun } from '@/db/repositories/ask-runs';
import { listEngagements } from '@/db/repositories/engagements';
import { actionsForRole, getAction } from '@/lib/actions/registry';
import { ZOHO_MCP_CALL } from '@/lib/actions/mcp';
import { agentMayExecute, needsApproval, type ActionContext, type AnyAction } from '@/lib/actions/types';
import { changesetHash } from '@/lib/ask/changeset/hash';
import type { ChangesetDraft } from '@/lib/ask/changeset/types';
import { askFlags } from '@/lib/ask/config';
import { companiesNamed } from '@/lib/ask/data-router/lock';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { draftMemory } from '@/lib/ask/memory/memory';
import type { LlmTool } from '@/lib/ask/provider';
import { MY_DAY_TOOLS } from '@/lib/ask/tools/my-day';
import { STAFF_TOOLS, type StaffData } from '@/lib/ask/tools/staff';
import { STAFF_AREA_TOOLS } from '@/lib/ask/tools/staff-areas';
import { connectorTools } from '@/lib/ask/tools/connectors';
import { listZohoMcpTools } from '@/lib/ask/tools/mcp/client';
import { zohoMcpAgentTools } from '@/lib/ask/tools/mcp/agent-tools';
import type { AgentTool, AgentToolOutput } from './types';

/**
 * The agent's tools, built from what already exists rather than a second hand-written list:
 *
 *   - read tools: the same records the answer path sends (`STAFF_TOOLS`, `STAFF_AREA_TOOLS`,
 *     `MY_DAY_TOOLS` and the connector reads in `tools/connectors/`, less `checkGstin`), each
 *     reading through scoped repositories as the person;
 *   - action tools: the action registry, filtered by role, by tier (T4 never) and by the kill
 *     switches in code, so the model never sees an action it may not use;
 *   - two memory tools: `memory_search` reads approved rows this person may read (with the
 *     specialist's playbook when the run works as one), and `memory_propose` sends a firm, project
 *     or playbook rule to the firm admins. It can never approve.
 *
 * A memory is text. Nothing here reads a memory to decide what a tool may do.
 */

export interface AgentToolDeps {
  ctx: AuthContext;
  runId: string;
  conversationId: string | null;
  /** The client the run is locked to, when it has one. The first change locks it. */
  engagementId: string | null;
  /** The catalog task the run works as (its specialist), when it has one. Its playbook is read and proposed to. */
  agentId?: string | null;
  now: Date;
  /** How long a card stays open; the run waits exactly as long. */
  approvalHours: number;
  loadStaff: () => Promise<StaffData>;
}

/** Areas the agent does not drive yet: a SharePoint fetch starts its own background drop. */
// `agents.`: a run never starts or stops another agent run; specialists do not talk to each other (Phase 4).
// `mcp.`: the Zoho MCP card is reached only through the `mcp_zoho_*` tools (`mcpTools` below).
const NOT_FOR_AGENT = ['sharepoint.', 'agents.', 'mcp.'];

const ok = (value: unknown): AgentToolOutput => ({ content: typeof value === 'string' ? value : JSON.stringify(value) });
const err = (content: string): AgentToolOutput => ({ content, isError: true });

/** `tasks.create` becomes `do_tasks_create`: tool names may not hold a dot. */
export const actionToolName = (name: string) => `do_${name.replace(/\./g, '_')}`;

function readTools(deps: AgentToolDeps): AgentTool[] {
  const staff = Object.values(STAFF_TOOLS).map(
    (t): AgentTool => ({
      kind: 'read',
      source: t.definition.name,
      definition: t.definition,
      run: async (input) => ok(await t.run(await deps.loadStaff(), input)),
    }),
  );
  // The connector reads, as on the answer path, less the ones a long loop should not call freely.
  const areas = [...Object.values(STAFF_AREA_TOOLS), ...Object.values(MY_DAY_TOOLS), ...connectorTools({ forAgent: true })].map(
    (t): AgentTool => ({
      kind: 'read',
      source: t.definition.name,
      definition: t.definition,
      run: async (input) => ok(await t.run({ ctx: deps.ctx, data: await deps.loadStaff() }, input)),
    }),
  );
  return [...staff, ...areas];
}

/** The action's zod input as a JSON schema for the model, or null when it cannot be expressed. */
export function actionInputSchema(action: AnyAction): LlmTool['input_schema'] | null {
  try {
    const { $schema: _drop, ...schema } = z.toJSONSchema(action.input, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
    return schema.type === 'object' ? (schema as LlmTool['input_schema']) : null;
  } catch {
    return null;
  }
}

/** The actions this person's agent may call, after the role, tier and kill-switch filters. */
export async function agentActions(ctx: AuthContext): Promise<AnyAction[]> {
  const flags = askFlags();
  if (ctx.role === 'client') return [];
  return (await actionsForRole(ctx.role)).filter(
    (a) => agentMayExecute(a.tier) && !flags.killedTiers.has(a.tier) && !NOT_FOR_AGENT.some((p) => a.name.startsWith(p)),
  );
}

function actionTools(deps: AgentToolDeps, actions: readonly AnyAction[]): AgentTool[] {
  const { ctx } = deps;
  let locked = deps.engagementId;
  let options: Array<{ id: string; slug: string | null; companyName: string }> | null = null;
  const clients = async () => (options ??= (await listEngagements(ctx)).filter((r) => !r.deletedAt).map((r) => ({ id: r.id, slug: r.slug ?? null, companyName: r.companyName })));
  /** An id, a slug or a company name, resolved inside the person's own scope. */
  const resolve = async (key: string) => {
    const all = await clients();
    const q = key.trim().toLowerCase();
    const exact = all.find((e) => e.id.toLowerCase() === q || e.slug?.toLowerCase() === q);
    if (exact) return { found: exact } as const;
    const named = companiesNamed(key, all);
    if (named.length === 1) return { found: named[0]! } as const;
    return { found: null, many: named.length > 1 } as const;
  };

  const tools: AgentTool[] = [];
  for (const action of actions) {
    const schema = actionInputSchema(action);
    if (!schema) continue;
    const approval = needsApproval(action.tier);
    tools.push({
      kind: 'action',
      source: action.name,
      definition: {
        name: actionToolName(action.name),
        description: `${action.description}${approval ? ' This only prepares a card: the person approves it before anything changes.' : ''} engagementId takes the client's id, slug or company name.`,
        input_schema: schema,
      },
      async run(raw) {
        const input: Record<string, unknown> = { ...raw };
        let engagementId: string | null = null;
        if (typeof input.engagementId === 'string') {
          const hit = await resolve(input.engagementId);
          if (!hit.found) return err(hit.many ? 'More than one client matches. Ask the person which one.' : 'That client is not among this person\'s clients.');
          if (locked && locked !== hit.found.id) return err('This run works on one client only. Finish here, and ask the person to start a new request for the other client.');
          engagementId = hit.found.id;
          input.engagementId = engagementId;
        }
        const parsed = action.input.safeParse(input);
        if (!parsed.success) {
          return err(`The input is not valid: ${parsed.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
        }
        const actx: ActionContext = { auth: ctx, engagementId, conversationId: deps.conversationId, runId: deps.runId, now: deps.now, via: 'ask' };
        // T0 and T1 are private or read-only and run now, as on the fixed path.
        if (!approval) {
          const result = await action.execute(actx, parsed.data);
          return result.ok === false ? err(result.error) : ok(result.summary);
        }
        const draft = await action.preview(actx, parsed.data);
        if (!draft || draft.rows.length === 0) return ok('There is nothing to change.');
        if (engagementId && !locked) {
          await lockAskRun(ctx, deps.runId, engagementId);
          locked = engagementId;
        }
        return saveCard(deps, draft);
      },
    });
  }
  return tools;
}

/** Saves a prepared draft as a card and pauses the run on it. Nothing is applied here. */
async function saveCard(deps: AgentToolDeps, draft: ChangesetDraft): Promise<AgentToolOutput> {
  const contentHash = changesetHash(draft.rows.map((r) => ({ action: r.action, target: r.target, newValue: r.newValue })));
  const changesetId = await createAskChangeset(deps.ctx, {
    draft,
    contentHash,
    conversationId: deps.conversationId,
    runId: deps.runId,
    expiresAt: new Date(deps.now.getTime() + deps.approvalHours * 3_600_000),
  });
  if (!changesetId) return err('That client is not available.');
  const held = draft.rows.find((r) => r.heldReason)?.heldReason;
  const line = held
    ? `I prepared this, but it cannot go yet: ${held}`
    : draft.tier === 'T3'
      ? 'I prepared this. It goes to the people named on the card only when you accept.'
      : 'I prepared this. Nothing changes until you accept.';
  return { content: '', approval: { changesetId, line } };
}

/**
 * The Zoho MCP hub's tools (ask-general 4.7), when it is connected: reads run, and every other
 * tool only prepares an `mcp.zohoCall` card through `saveCard`. When the T2 tier is switched off,
 * the write tools are not offered at all.
 */
async function mcpTools(deps: AgentToolDeps): Promise<AgentTool[]> {
  const listed = await listZohoMcpTools(deps.ctx);
  if (listed.length === 0) return [];
  const action = await getAction(ZOHO_MCP_CALL);
  const writable = Boolean(action && action.roles.includes(deps.ctx.role) && agentMayExecute(action.tier) && !askFlags().killedTiers.has(action.tier));
  return zohoMcpAgentTools(
    deps.ctx,
    listed.filter((t) => t.readOnly || writable),
    async ({ tool, args }) => {
      if (!action || !writable) return err('Changes in Zoho are switched off.');
      const parsed = action.input.safeParse({ tool, value: JSON.stringify(args) });
      if (!parsed.success) return err('The input is not valid for this Zoho tool.');
      const actx: ActionContext = { auth: deps.ctx, engagementId: null, conversationId: deps.conversationId, runId: deps.runId, now: deps.now, via: 'ask' };
      const draft = await action.preview(actx, parsed.data);
      if (!draft || draft.rows.length === 0) return ok('There is nothing to change.');
      return saveCard(deps, draft);
    },
  );
}

const SEARCH_ROWS = 10;
const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);

function memoryTools(deps: AgentToolDeps): AgentTool[] {
  const { ctx } = deps;
  const search: AgentTool = {
    kind: 'memory',
    source: 'memory.search',
    definition: {
      name: 'memory_search',
      description: 'Search the rules and notes the firm has approved for you, by a few words. Returns approved rows only.',
      strict: true,
      input_schema: { type: 'object', properties: { query: { type: 'string', description: 'A few words, for example "NOC" or "board resolution"' } }, required: ['query'], additionalProperties: false },
    },
    async run(input) {
      const wanted = words(String(input.query ?? ''));
      // The repository returns only approved, switched-on rows this person may read.
      const rows = await listMemoriesForPrompt(ctx, deps.agentId ? { engagementId: deps.engagementId, agentId: deps.agentId } : { engagementId: deps.engagementId });
      const hits = rows.filter((row) => wanted.length === 0 || wanted.some((w) => row.text.toLowerCase().includes(w)));
      return ok({ count: hits.length, rows: hits.slice(0, SEARCH_ROWS).map((row) => ({ scope: row.scope, text: maskIdentityNumbers(row.text) })) });
    },
  };
  const propose: AgentTool = {
    kind: 'memory',
    source: 'memory.propose',
    definition: {
      name: 'memory_propose',
      description:
        'Suggest a short general rule for the firm admins to review, when the person corrected you or told you how the firm works. It is not used until an admin approves it, and you cannot approve it.',
      strict: true,
      input_schema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'One plain sentence, no identity numbers' },
          scope: {
            type: 'string',
            enum: deps.agentId ? ['firm', 'project', 'agent'] : ['firm', 'project'],
            description: deps.agentId
              ? 'project only when the rule is about the client this run works on; agent when it is about how this kind of filing is done'
              : 'project only when the rule is about the client this run works on',
          },
        },
        required: ['text', 'scope'],
        additionalProperties: false,
      },
    },
    async run(input) {
      const draft = draftMemory(String(input.text ?? ''));
      if (draft.ok === false) return err(draft.reason === 'identity_number' ? 'A rule may not hold an identity number.' : 'Write the rule as one full sentence.');
      // Only a shared scope: a personal note is approved at once, so the agent may never write one.
      const scope = input.scope === 'project' ? 'project' : input.scope === 'agent' ? 'agent' : 'firm';
      if (scope === 'project' && !deps.engagementId) return err('This run has no client yet, so a project rule has nowhere to go. Use scope firm, or leave it.');
      if (scope === 'agent' && !deps.agentId) return err('This run is not working as a specialist, so a playbook rule has nowhere to go. Use scope firm, or leave it.');
      const saved = await proposeMemory(ctx, {
        kind: 'rule',
        scope,
        key: draft.key,
        value: draft.value,
        source: 'agent',
        engagementId: scope === 'project' ? deps.engagementId : null,
        // Always the run's own specialist: the model cannot name another agent's playbook.
        agentId: scope === 'agent' ? deps.agentId : null,
      });
      if (!saved) return err('The rule could not be saved.');
      if (saved.status === 'approved') return ok('That rule is already approved.');
      if (saved.status === 'rejected') return ok('A firm admin turned that rule down before. Do not follow it.');
      return ok('Sent to the firm admins to review. It is not in use until one of them approves it.');
    },
  };
  return [search, propose];
}

/** Every tool this person's run may call. A client gets none: the agent is for staff. */
export async function buildAgentTools(deps: AgentToolDeps): Promise<AgentTool[]> {
  if (deps.ctx.role === 'client') return [];
  return [...readTools(deps), ...actionTools(deps, await agentActions(deps.ctx)), ...memoryTools(deps), ...(await mcpTools(deps))];
}
