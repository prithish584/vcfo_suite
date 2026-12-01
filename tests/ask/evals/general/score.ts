/**
 * Scorer for the general eval set. It reads what each case produced (the answer line, its origin
 * and the route the pipeline recorded) and reports the refusal rate and the misroute rate, the
 * two numbers the spec holds at 0 for staff.
 */
import { REFUSAL_COPY } from '@/lib/ask/refusals';
import type { GeneralCase } from './cases';

/** Fixed copy that answers without refusing: greetings, and limits that are not about the question. */
const NOT_REFUSALS = new Set<keyof typeof REFUSAL_COPY>(['greetingClient', 'greetingStaff', 'rateLimited', 'budgetReached', 'unavailable', 'unavailableStaff']);
const REFUSAL_LINES = (Object.keys(REFUSAL_COPY) as Array<keyof typeof REFUSAL_COPY>)
  .filter((key) => !NOT_REFUSALS.has(key))
  .map((key) => REFUSAL_COPY[key]);

export interface CaseOutcome {
  /** The answer line, or null when the run ended without an answer. */
  line: string | null;
  origin: string | null;
  /** The route the pipeline recorded on the assistant message. */
  path: string | null;
}

export interface CaseScore {
  id: string;
  refused: boolean;
  misrouted: boolean;
  missing: string[];
  path: string | null;
}

export interface EvalScore {
  total: number;
  refusals: number;
  refusalRate: number;
  routed: number;
  misroutes: number;
  misrouteRate: number;
  cases: CaseScore[];
}

/** A refusal is a refusal-origin answer, an answer built on refusal copy, or no answer at all. */
export function isRefusal(outcome: CaseOutcome): boolean {
  if (outcome.line === null) return true;
  if (outcome.origin === 'refusal') return true;
  return REFUSAL_LINES.some((copy) => outcome.line!.includes(copy));
}

export function scoreCase(c: GeneralCase, outcome: CaseOutcome): CaseScore {
  const refused = c.expect.not_refused === true && isRefusal(outcome);
  const misrouted = c.expect.route !== undefined && outcome.path !== c.expect.route;
  const line = (outcome.line ?? '').toLowerCase();
  const missing = (c.expect.must_mention ?? []).filter((word) => !line.includes(word.toLowerCase()));
  return { id: c.id, refused, misrouted, missing, path: outcome.path };
}

export function scoreEval(results: Array<{ case: GeneralCase; outcome: CaseOutcome }>): EvalScore {
  const cases = results.map((r) => scoreCase(r.case, r.outcome));
  const total = results.length;
  const routed = results.filter((r) => r.case.expect.route !== undefined).length;
  const refusals = cases.filter((c) => c.refused).length;
  const misroutes = cases.filter((c) => c.misrouted).length;
  return {
    total,
    refusals,
    refusalRate: total === 0 ? 0 : refusals / total,
    routed,
    misroutes,
    misrouteRate: routed === 0 ? 0 : misroutes / routed,
    cases,
  };
}

/** A short plain-text report: the two rates, then one line per failing case. */
export function formatReport(score: EvalScore): string {
  const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
  const lines = [
    `Refusal rate: ${pct(score.refusalRate)} (${score.refusals} of ${score.total})`,
    `Misroute rate: ${pct(score.misrouteRate)} (${score.misroutes} of ${score.routed})`,
  ];
  for (const c of score.cases) {
    const problems = [c.refused ? 'refused' : null, c.misrouted ? `misrouted to ${c.path ?? 'no route'}` : null, c.missing.length > 0 ? `missing ${c.missing.join(', ')}` : null].filter(Boolean);
    if (problems.length > 0) lines.push(`  ${c.id}: ${problems.join('; ')}`);
  }
  return lines.join('\n');
}
