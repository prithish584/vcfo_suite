import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { GstAgentError } from '@/db/repositories/gst-agent-scope';
import { listGstNotices } from '@/db/repositories/gst-notices';
import { listGstReturnRuns } from '@/db/repositories/gst-returns';
import { getEngagementGstnSession } from '@/db/repositories/gstn-sessions';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { gstzenGate } from '@/lib/gstzen/gate';
import { checkGstinOnGstn } from '@/lib/gstzen/notices';
import { GST_FORM_LABEL, GSTIN_RE, isGstForm, isRetPeriod, periodLabelOf, type GstForm } from '@/lib/gstzen/types';
import { routeKey, type StaffEngagement } from '../staff';
import { findEngagement, type StaffAreaContext } from '../staff-areas';
import type { AskTool } from '../types';

/**
 * GSTZEN READ TOOLS (Phase 3 of docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md).
 *
 * Three tools over what the GST card agents already keep: the return runs and the GST compliance
 * rows (`getGstReturnStatus`), the notices the daily watcher stored (`listGstNotices`), and the
 * GSTIN check of the registration tracker (`checkGstin`, the GSTZen validator through
 * `checkGstinOnGstn`). Nothing starts, saves or files a return, and nothing opens the live GST
 * portal.
 *
 * Every read goes through the GSTZen repositories with the caller's AuthContext, so the scope is
 * `staffEngagement`: firm staff only, and only their own projects. When GSTZen is not configured,
 * the kill switch is on or the route is off for the caller in Settings > Agents, every tool answers
 * `not_set_up` with the gate's sentence instead of throwing.
 *
 * Identity numbers: the GSTIN is a public registry number and the key of these tools, so it is
 * shown whole, as the GST card shows it. Every other text is masked (a PAN in an error, say), and
 * the signatory PAN and the principal address are never returned.
 */

export interface GstzenToolDeps {
  gate: (userId: string) => Promise<{ open: true } | { open: false; message: string }>;
}

const MODEL_ROWS = 8;
/** Searching every project for one GSTIN reads its GSTIN once each; this caps that loop. */
const MAX_GSTIN_SCAN = 60;
/** A notice list with no client named reads this many projects at most. */
const MAX_NOTICE_PROJECTS = 30;

type Refusal = { error: string; message: string };

function refusalOf(error: unknown): Refusal {
  if (error instanceof GstAgentError) {
    const code = error.status === 403 ? 'not_available' : error.status === 404 ? 'no_match' : error.status === 503 ? 'not_set_up' : 'refused';
    return { error: code, message: maskIdentityNumbers(error.message) };
  }
  console.error('[ask-vcfo] gstzen tool failed', error instanceof Error ? error.message.slice(0, 200) : error);
  return { error: 'not_available', message: 'The GST records could not be read just now.' };
}

async function gateOf(deps: GstzenToolDeps, ctx: AuthContext): Promise<Refusal | null> {
  if (ctx.role === 'client') return { error: 'not_available', message: 'GST records are not available here.' };
  const gate = await deps.gate(ctx.userId);
  return gate.open === false ? { error: 'not_set_up', message: gate.message } : null;
}

const gstinArg = (v: unknown): string | null => {
  const g = typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : '';
  return GSTIN_RE.test(g) ? g : null;
};

/** The project a company name or a GSTIN names, inside the caller's scope. */
async function projectFor(ctx: StaffAreaContext, input: Record<string, unknown>): Promise<{ e: StaffEngagement; gstin: string | null; sessionStatus: string | null } | Refusal> {
  const gstin = gstinArg(input.gstin);
  const named = typeof input.company === 'string' && input.company.trim() ? findEngagement(ctx.data, input.company) : undefined;
  if (named) {
    const s = await getEngagementGstnSession(ctx.ctx, named.dbId);
    if (gstin && s.gstin && s.gstin !== gstin) return { error: 'no_match', message: `${named.engagement.companyName} has a different GSTIN on record.` };
    return { e: named, gstin: s.gstin, sessionStatus: s.session?.status ?? null };
  }
  if (!gstin) return { error: 'no_match', message: 'Name a client or give a valid GSTIN.' };
  for (const e of ctx.data.engagements.slice(0, MAX_GSTIN_SCAN)) {
    try {
      const s = await getEngagementGstnSession(ctx.ctx, e.dbId);
      if (s.gstin === gstin) return { e, gstin, sessionStatus: s.session?.status ?? null };
    } catch {
      // A project the caller cannot read for GST is simply not a match.
    }
  }
  return { error: 'no_match', message: 'No project of yours has that GSTIN on record.' };
}

const isRefusal = (v: unknown): v is Refusal => Boolean(v) && typeof v === 'object' && 'error' in (v as object);

/** "Oct 2026", "102026", "FY 2025-26" or "2025-26" as the run period for the form, or null. */
export function periodArg(raw: unknown, form: GstForm | null): string | null {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v) return null;
  if (isRetPeriod(v)) return v;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const my = /^([a-z]{3})[a-z]*[\s-]*(\d{4})$/i.exec(v);
  if (my) {
    const m = months.indexOf(my[1]!.toLowerCase());
    if (m >= 0) return `${String(m + 1).padStart(2, '0')}${my[2]}`;
  }
  const fy = /^(?:fy\s*)?(\d{4})\s*-\s*(\d{2,4})$/i.exec(v);
  if (fy && (form === null || form === 'gstr9' || form === 'gstr9c')) return `03${Number(fy[1]) + 1}`;
  return null;
}

const FORM_BY_PARTICULAR: ReadonlyArray<readonly [RegExp, GstForm]> = [
  [/gstr[\s-]*9c/i, 'gstr9c'],
  [/gstr[\s-]*9(?!c)/i, 'gstr9'],
  [/gstr[\s-]*3b/i, 'gstr3b'],
  [/gstr[\s-]*1(?!\d)/i, 'gstr1'],
];

function formOfParticular(particular: string): GstForm | null {
  return FORM_BY_PARTICULAR.find(([re]) => re.test(particular))?.[1] ?? null;
}

export function createGstzenTools(deps: GstzenToolDeps = { gate: gstzenGate }): Record<string, AskTool<StaffAreaContext>> {
  return {
    getGstReturnStatus: {
      definition: {
        name: 'getGstReturnStatus',
        description:
          'GST return status of one client, by company name or GSTIN: each GSTR-1, GSTR-3B, GSTR-9 or GSTR-9C run the GST agent holds (period, status, ARN when filed) and the GST filings due on the compliance calendar. Optionally one form and one period. Read only.',
        input_schema: {
          type: 'object',
          properties: {
            company: { type: 'string', description: 'Client company name or project id' },
            gstin: { type: 'string', description: 'The GSTIN, when the client is named by it' },
            form: { type: 'string', enum: ['gstr1', 'gstr3b', 'gstr9', 'gstr9c'], description: 'Optional: one return' },
            period: { type: 'string', description: 'Optional: "Oct 2026", "102026" or "FY 2025-26"' },
          },
          required: [],
          additionalProperties: false,
        },
      },
      run: async (c, input) => {
        const shut = await gateOf(deps, c.ctx);
        if (shut) return shut;
        try {
          const found = await projectFor(c, input);
          if (isRefusal(found)) return found;
          const form = isGstForm(input.form) ? input.form : null;
          const period = periodArg(input.period, form);
          const runs = await listGstReturnRuns(c.ctx, found.e.dbId, { ...(form ? { form } : {}), ...(period ? { period } : {}) });
          const returns = runs.map((r) => {
            const f = r.form as GstForm;
            return {
              form: GST_FORM_LABEL[f] ?? r.form,
              period: periodLabelOf(f, r.period),
              status: r.status,
              arn: r.arn ?? null,
              filedOn: r.filedAt ? r.filedAt.toISOString().slice(0, 10) : null,
              error: r.error ? maskIdentityNumbers(r.error).slice(0, 200) : null,
            };
          });
          const today = c.data.now.toISOString().slice(0, 10);
          const filings = c.data.filings
            .filter((f) => (f.engagementId === found.e.dbId || f.engagementId === found.e.engagement.id) && /gst/i.test(f.compliance))
            .filter((f) => !form || formOfParticular(f.particular) === form)
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
            .map((f) => ({
              item: f.particular,
              period: f.periodLabel,
              dueDate: f.dueDate,
              filedOn: f.filedOn,
              status: f.filedOn ? 'filed' : f.dueDate < today ? 'overdue' : 'open',
            }));
          // Unfiled first, then the latest filed ones.
          const open = filings.filter((f) => f.status !== 'filed');
          const filed = filings.filter((f) => f.status === 'filed').reverse();
          return {
            engagementId: routeKey(found.e),
            company: found.e.engagement.companyName,
            gstin: found.gstin,
            gstnSession: found.sessionStatus ?? 'none',
            count: returns.length,
            returns: returns.slice(0, MODEL_ROWS),
            filings: [...open, ...filed].slice(0, MODEL_ROWS),
          };
        } catch (error) {
          return refusalOf(error);
        }
      },
    },
    listGstNotices: {
      definition: {
        name: 'listGstNotices',
        description:
          'GST notices the daily watcher stored from GSTN, open first: reference, type, issue date, reply due date, period and state (open, replied, closed). For one client, by company name or GSTIN, or across the caller\'s clients. Read only.',
        input_schema: {
          type: 'object',
          properties: {
            company: { type: 'string', description: 'Optional: client company name or project id' },
            gstin: { type: 'string', description: 'Optional: the GSTIN' },
            openOnly: { type: 'boolean', description: 'Only notices still open' },
          },
          required: [],
          additionalProperties: false,
        },
      },
      run: async (c, input) => {
        const shut = await gateOf(deps, c.ctx);
        if (shut) return shut;
        try {
          let projects: StaffEngagement[];
          if ((typeof input.company === 'string' && input.company.trim()) || input.gstin) {
            const found = await projectFor(c, input);
            if (isRefusal(found)) return found;
            projects = [found.e];
          } else projects = c.data.engagements.slice(0, MAX_NOTICE_PROJECTS);
          const rows: Array<Record<string, unknown>> = [];
          for (const e of projects) {
            let notices;
            try {
              notices = await listGstNotices(c.ctx, e.dbId);
            } catch (error) {
              if (projects.length === 1) throw error;
              continue;
            }
            for (const n of notices) {
              if (input.openOnly === true && n.state !== 'open') continue;
              rows.push({
                engagementId: routeKey(e),
                company: e.engagement.companyName,
                gstin: n.gstin,
                refId: maskIdentityNumbers(n.refId),
                noticeType: n.noticeType ? maskIdentityNumbers(n.noticeType) : null,
                issuedOn: n.issuedOn,
                dueOn: n.dueOn,
                period: n.period,
                state: n.state,
              });
            }
          }
          rows.sort((a, b) => Number(b.state === 'open') - Number(a.state === 'open') || String(a.dueOn ?? '9999').localeCompare(String(b.dueOn ?? '9999')));
          return { count: rows.length, top: rows.slice(0, MODEL_ROWS) };
        } catch (error) {
          return refusalOf(error);
        }
      },
    },
    checkGstin: {
      definition: {
        name: 'checkGstin',
        description:
          "Checks the GSTIN recorded for one client on GSTN through GSTZen: whether it is valid, the legal and trade name, status, registration date, taxpayer type, constitution, state and jurisdiction. Saves nothing.",
        input_schema: {
          type: 'object',
          properties: { company: { type: 'string', description: 'Client company name or project id' } },
          required: ['company'],
          additionalProperties: false,
        },
      },
      run: async (c, input) => {
        const shut = await gateOf(deps, c.ctx);
        if (shut) return shut;
        const e = findEngagement(c.data, typeof input.company === 'string' ? input.company : undefined);
        if (!e) return { error: 'no_match', message: 'I cannot find that client among your projects.' };
        try {
          const r = await checkGstinOnGstn(c.ctx, e.dbId);
          return {
            engagementId: routeKey(e),
            company: e.engagement.companyName,
            gstin: r.gstin,
            valid: r.valid,
            legalName: r.legalName,
            tradeName: r.tradeName,
            status: r.status,
            registeredOn: r.registeredOn,
            taxpayerType: r.taxpayerType,
            constitution: r.constitution,
            state: r.state,
            jurisdiction: r.jurisdiction,
          };
        } catch (error) {
          return refusalOf(error);
        }
      },
    },
  };
}

export const GSTZEN_TOOLS: Record<string, AskTool<StaffAreaContext>> = createGstzenTools();
