import { isOpenAgentRunStatus, type AgentRunView } from '@/lib/agent-runs/contract';
import { isAnnualForm, type GstForm } from '@/lib/gstzen/types';

/**
 * Pure helpers the chat's agent actions share: read a return period and a portal login label from
 * the person's own words, and find the run a request means among the runs in their scope. Code does
 * all of this; the model only copies the company and the agent's name as the person wrote them.
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b[\s,'’-]*(\d{4}|\d{2})?/i;

/**
 * The return period the person named, as `MMYYYY` (the GSP's `ret_period`), or null when they named
 * none. "October" alone is the last October that has ended; "FY 2025-26" (or "2025-26") is
 * `032026` for an annual return. A monthly form never takes a financial year, and the reverse.
 */
export function periodFromText(text: string, form: GstForm, today: string): string | null {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  if (isAnnualForm(form)) {
    const fy = /\b(?:fy\s*)?(20\d{2})\s*[-/–]\s*(\d{2}|20\d{2})\b/i.exec(text);
    if (!fy) return null;
    const end = Number(fy[2]!.length === 2 ? `${fy[1]!.slice(0, 2)}${fy[2]}` : fy[2]);
    return end === Number(fy[1]) + 1 ? `03${end}` : null;
  }
  const hit = MONTH_RE.exec(text);
  if (!hit) return null;
  // "may" is also a plain word ("you may start"): only with a year is it the month.
  if (hit[1]!.toLowerCase() === 'may' && !hit[2]) return null;
  const month = MONTHS.indexOf(hit[1]!.slice(0, 3).toLowerCase()) + 1;
  let year = hit[2] ? Number(hit[2].length === 2 ? `20${hit[2]}` : hit[2]) : y;
  // Without a year, a month not yet ended is last year's.
  if (!hit[2] && (month > m || month === m)) year -= 1;
  return `${String(month).padStart(2, '0')}${year}`;
}

/**
 * G14: the portal login the person says they use ("with login kestrel-mca"), a user id or label and
 * never a password. Null when they named none; the chat then asks for it.
 */
export function loginLabelFromText(text: string): string | null {
  const hit = /\b(?:with|using|use|on)\s+(?:the\s+|my\s+)?(?:portal\s+|mca\s+|gst\s+)?(?:login|user(?:\s*id)?|account)\s+(?:id\s+)?["'“‘]?([A-Za-z0-9@._-]{2,120})/i.exec(text);
  return hit ? hit[1]! : null;
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();

/**
 * The open runs a request means. `taskId` (from `pickSpecialist`) narrows to one agent; `chat`
 * narrows to the chat's own runs; `company` keeps the runs whose client name holds the words the
 * person used (or the reverse, for a short name). With nothing given, every open run.
 */
export function matchRuns(runs: readonly AgentRunView[], want: { company?: string | null; taskId?: string | null; chat?: boolean }): AgentRunView[] {
  const company = norm(want.company);
  return runs.filter((run) => {
    if (!isOpenAgentRunStatus(run.status)) return false;
    if (want.taskId && run.taskId !== want.taskId) return false;
    if (want.chat && run.kind !== 'ask') return false;
    if (company) {
      const name = norm(run.companyName);
      if (!name || !(name.includes(company) || company.includes(name.split(' ')[0]!))) return false;
    }
    return true;
  });
}
