/**
 * Where each kind of upload goes in a client's SharePoint folder (upload mirror, Dec 2026). The
 * firm's folders follow `Clients/<Client>/<Client - Service>/<Topic>/`. The job picks the first
 * service folder whose name holds one of `services`, in order, then the topic folder whose name
 * matches `topic` or one of its `aliases`. A missing topic folder is created with `topic` as its
 * name. With no matching service folder, the file goes to `VCFO Suite Uploads/<fallback>`.
 *
 * This is data, so a partner can change a route without touching the job. The path picker is
 * src/lib/sharepoint/mirror-path.ts.
 */

export const SHAREPOINT_MIRROR_AREAS = [
  'vault',
  'milestone',
  'request',
  'client_need',
  'filing_proof',
  'compliance_task',
  'board_resolution',
  'board_meeting',
  'mis',
  'budget',
  'assist_filing',
  'labour_register',
] as const;

export type SharepointMirrorArea = (typeof SHAREPOINT_MIRROR_AREAS)[number];

/** How the period folders under the topic are named: by financial year, by month in a year, or none. */
export type MirrorPeriod = 'fy' | 'fy_month' | 'none';

export interface MirrorRoute {
  /**
   * Words looked for in the service folder's name, best first ("VCFO" finds "Anschem - VCFO"). An
   * empty list puts the topic folder straight under the client folder.
   */
  services: readonly string[];
  /** The standard topic folder name, created when no folder matches. */
  topic: string;
  /** Other names the firm already uses for the same topic folder. */
  aliases?: readonly string[];
  period: MirrorPeriod;
  /** The folder under `VCFO Suite Uploads` when no service folder matches. */
  fallback: string;
}

const ROC = ['ROC', 'Cosec', 'Secretarial', 'VCFO'] as const;

export const SHAREPOINT_UPLOAD_MAP: Record<SharepointMirrorArea, MirrorRoute> = {
  vault: { services: ['VCFO'], topic: 'VCFO Suite Vault', aliases: ['Vault'], period: 'none', fallback: 'Vault' },
  milestone: {
    services: ROC,
    topic: 'Incorporation Documents',
    aliases: ['Incorp Docs', 'Incorporation Docs', 'Incorporation'],
    period: 'none',
    fallback: 'Incorporation',
  },
  request: { services: ['VCFO'], topic: 'Client Uploads', aliases: ['Client Documents', 'From Client'], period: 'fy_month', fallback: 'Client uploads' },
  client_need: { services: ['VCFO'], topic: 'Client Uploads', aliases: ['Client Documents', 'From Client'], period: 'fy_month', fallback: 'Client uploads' },
  // Proofs keep the place the proof copy already uses (PR #149), at the top of the client folder,
  // so a proof lands in one place whichever path saved it.
  filing_proof: { services: [], topic: 'Compliance proofs', period: 'none', fallback: 'Compliance proofs' },
  compliance_task: { services: ['VCFO'], topic: 'Compliance Tasks', aliases: ['Compliances'], period: 'fy', fallback: 'Compliance tasks' },
  board_resolution: { services: ROC, topic: 'Board Resolutions', aliases: ['Board Resolution', 'Resolutions'], period: 'fy', fallback: 'Board resolutions' },
  board_meeting: { services: ROC, topic: 'Board Meetings', aliases: ['Board Meeting', 'Meetings', 'Board'], period: 'fy', fallback: 'Board meetings' },
  mis: { services: ['VCFO', 'Outsourcing', 'Financial Advisory'], topic: 'MIS', aliases: ['MIS Reports'], period: 'fy_month', fallback: 'MIS' },
  budget: { services: ['VCFO', 'Financial Advisory'], topic: 'Budgets', aliases: ['Budget'], period: 'fy', fallback: 'Budgets' },
  assist_filing: { services: ROC, topic: 'ROC Filings', aliases: ['Post Incorporation Filings', 'ROC Documents', 'RoC works'], period: 'fy', fallback: 'Filings' },
  labour_register: { services: ['VCFO', 'Outsourcing'], topic: 'Labour Registers', aliases: ['Labour', 'Registers'], period: 'fy_month', fallback: 'Labour registers' },
};

/**
 * A filing's form sends its proof to the service that owns that tax: GST to the GST folder, TDS
 * and income tax to Direct Tax, MCA forms to ROC or Cosec. The first matching rule wins.
 */
export const FORM_SERVICE_RULES: ReadonlyArray<{ pattern: RegExp; services: readonly string[] }> = [
  { pattern: /\b(gst|gstr|cmp-?0?8|itc-?04|pmt-?06|lut)\b/i, services: ['GST', 'IDT', 'VCFO'] },
  { pattern: /\b(tds|tcs|24q|26q|27q|27eq|itr|advance tax|income tax|form 16|15ca|15cb)\b/i, services: ['DT', 'Direct Tax', 'VCFO'] },
  { pattern: /\b(mgt|aoc|dir|dpt|pas|inc|ben|msme|adt|cra|chg|spice|roc|mca|fla)[- ]?\d*\b/i, services: ['ROC', 'Cosec', 'Secretarial', 'VCFO'] },
  { pattern: /\b(pf|esi|epf|esic|professional tax|pt|lwf)\b/i, services: ['VCFO', 'Outsourcing', 'Payroll'] },
];

/** The folder under the client folder for uploads that have no matching service folder. */
export const MIRROR_FALLBACK_FOLDER = 'VCFO Suite Uploads';
