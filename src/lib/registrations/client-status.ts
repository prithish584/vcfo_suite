import type { PortalStep } from '@/lib/client-portal/step-model';
import { coerceRegistrationWorkflowStage } from '@/lib/incorporation/registration-workflow';
import { GST_FIELD, GST_STEP_ID, gstOutcome } from '@/lib/registrations/gst-tracker';
import { LUT_FIELD, LUT_STEP_ID } from '@/lib/registrations/lut-tracker';
import type { RegistrationFacts } from '@/lib/registrations/registration-facts';

/**
 * CLIENT REGISTRATION STATUS — the one status model every client screen uses for a registration
 * (the Registrations page, its record, the home card and the home drill). Owner, 12 Dec 2026: "the
 * registration page looks different in different dashboards". Pure and client-safe.
 *
 * Seven words, from the internal state:
 *
 * | Status                      | Source                                                          |
 * |-----------------------------|-----------------------------------------------------------------|
 * | Not started                 | step kind `next` / `up`, or before the certificate              |
 * | We need something from you  | step kind `you` (the client's move, a fill request, sent back); |
 * |                             | GST: ARN filed and Aadhaar authentication not done              |
 * | In progress                 | step kind `prog` / `with`, workflow stage collection or filing  |
 * | Filed – awaiting department | workflow stage `approval`; GST ARN; LUT filed on                |
 * | Department query            | GST outcome `resubmission` with a revised date (or no reason)   |
 * | Approved                    | step done; GST outcome approved with GSTIN; LUT number          |
 * | Rejected                    | GST outcome `resubmission` with a reason and no revised date    |
 *
 * The ARN, the department query and the rejection exist only for GST (`reg-4`) and LUT (`reg-5`),
 * whose trackers store them in the SBC fields. Every other registration maps from the checklist
 * step and its workflow stage.
 *
 * What the client sees is `ClientRegistration`, built by `toClientRegistration`. It never carries
 * the internal review note (`rejectionNote`), the assignee, staff notes, the review or approval
 * trail, or the internal step list: only the fields below.
 */

export type ClientRegStatus = 'not-started' | 'needs-you' | 'in-progress' | 'filed' | 'query' | 'approved' | 'rejected';

export const CLIENT_REG_WORD: Record<ClientRegStatus, string> = {
  'not-started': 'Not started',
  'needs-you': 'We need something from you',
  'in-progress': 'In progress',
  filed: 'Filed – awaiting department',
  query: 'Department query',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** Short words for tight places (a table cell, a chip). */
export const CLIENT_REG_SHORT: Record<ClientRegStatus, string> = {
  'not-started': 'Not started',
  'needs-you': 'Needs you',
  'in-progress': 'In progress',
  filed: 'Filed',
  query: 'Query',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** The page order: what needs the client first, then work in hand, then the finished and the not started. */
export const CLIENT_REG_ORDER: ClientRegStatus[] = ['needs-you', 'query', 'rejected', 'in-progress', 'filed', 'approved', 'not-started'];

/** The statuses that ask the client to act. */
export function isClientAction(status: ClientRegStatus): boolean {
  return status === 'needs-you' || status === 'query' || status === 'rejected';
}

/** The stage tracker: Not started → Docs → Filed → Approved. */
export const CLIENT_REG_STAGES = ['Not started', 'Docs', 'Filed', 'Approved'] as const;
export type ClientRegStage = 0 | 1 | 2 | 3;

type TrackerValues = Record<string, string | null | undefined>;
const val = (values: TrackerValues | null | undefined, key: string) => (values?.[key] ?? '').trim();

export interface ClientRegInput {
  stepId: string;
  kind: PortalStep['kind'];
  /** The checklist slice's `workflowStage` (Client → VCFO → Department). */
  workflowStage?: string | null;
  /** Before the Certificate of Incorporation every registration reads Not started. */
  beforeCoi?: boolean;
  /** The GST (`reg-4`) or LUT (`reg-5`) tracker values: the registration's SBC fields. */
  tracker?: TrackerValues | null;
}

/** The client status of one registration. */
export function clientRegStatus(input: ClientRegInput): ClientRegStatus {
  if (input.beforeCoi) return 'not-started';
  const t = input.tracker;
  const stage = coerceRegistrationWorkflowStage(input.workflowStage ?? undefined);
  if (input.stepId === GST_STEP_ID && t) {
    if (gstOutcome(t) === 'approved' && val(t, GST_FIELD.gstin)) return 'approved';
    if (input.kind === 'done') return 'approved';
    if (gstOutcome(t) === 'resubmission') {
      return !val(t, GST_FIELD.revisedDate) && val(t, GST_FIELD.rejectionReason) ? 'rejected' : 'query';
    }
    if (val(t, GST_FIELD.arn)) return val(t, GST_FIELD.aadhaar) === 'done' ? 'filed' : 'needs-you';
  }
  if (input.stepId === LUT_STEP_ID && t) {
    if (val(t, LUT_FIELD.number)) return 'approved';
    if (input.kind === 'done') return 'approved';
    if (val(t, LUT_FIELD.filedOn)) return 'filed';
  }
  switch (input.kind) {
    case 'done':
      return 'approved';
    case 'you':
      return 'needs-you';
    case 'prog':
    case 'with':
      return stage === 'approval' ? 'filed' : 'in-progress';
    default:
      return 'not-started';
  }
}

/** The stage the tracker marks for a status. */
export function clientRegStage(status: ClientRegStatus, filed = false): ClientRegStage {
  switch (status) {
    case 'approved':
      return 3;
    case 'filed':
    case 'query':
    case 'rejected':
      return 2;
    case 'needs-you':
    case 'in-progress':
      return filed ? 2 : 1;
    default:
      return 0;
  }
}

/** The one thing the client must do, and where its button goes. */
export interface ClientRegAction {
  /** What is asked, in a few words ("Rent agreement", "Aadhaar authentication"). */
  label: string;
  /** The button word. */
  verb: 'Upload' | 'Open';
  /** `step`: the incorporation step page where the client uploads; `record`: the registration record. */
  target: 'step' | 'record';
}

/** Everything the client may see of one registration. No internal field is ever copied in. */
export interface ClientRegistration {
  stepId: string;
  name: string;
  status: ClientRegStatus;
  word: string;
  stage: ClientRegStage;
  /** Marked not applicable on the checklist. */
  notNeeded: boolean;
  action: ClientRegAction | null;
  /** GST: the ARN once filed. */
  arn: string | null;
  /** The filing date (GST ARN date or filed-on, LUT filed-on), ISO. */
  filedOn: string | null;
  /** The registration number once approved (GSTIN, LUT number, PF code). */
  number: string | null;
  /** The date of registration once approved, ISO or as typed. */
  approvedOn: string | null;
  certificate: { name: string; downloadable: boolean } | null;
  expiresOn: string | null;
  /** Department query: the date to reply by (GST revised date), ISO. */
  replyBy: string | null;
  /** The department's reason for a query or a rejection (from the portal notice), never SBC's review note. */
  reason: string | null;
  /** The due date while open, ISO. */
  due: string | null;
  /** Open and past its window. */
  late: boolean;
}

/** The step fields the projection reads; the rest of the step (and its slice) is never copied. */
export type ClientRegStepInput = Pick<PortalStep, 'id' | 'title' | 'kind' | 'due' | 'late' | 'doneOn'> & {
  item: Pick<PortalStep['item'], 'infoRequired'>;
  slice?: { status?: string; workflowStage?: string } | null;
};

const isoOnly = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** The client view of one registration step, with the tracker values (GST, LUT) and the stored facts. */
export function toClientRegistration(input: {
  step: ClientRegStepInput;
  name?: string;
  tracker?: TrackerValues | null;
  facts?: Pick<RegistrationFacts, 'number' | 'registeredOn' | 'certificate' | 'expiresOn'> | null;
  /** A number stored elsewhere (the credentials workbook, the GSTIN tile). */
  number?: string | null;
  beforeCoi?: boolean;
}): ClientRegistration {
  const { step, tracker: t, facts } = input;
  const notNeeded = !input.beforeCoi && step.slice?.status === 'not-applicable';
  const status = clientRegStatus({ stepId: step.id, kind: step.kind, workflowStage: step.slice?.workflowStage, beforeCoi: input.beforeCoi, tracker: t });
  const gst = step.id === GST_STEP_ID ? t : null;
  const lut = step.id === LUT_STEP_ID ? t : null;
  const arn = gst ? val(gst, GST_FIELD.arn) || null : null;
  const filedOn = gst
    ? isoOnly(val(gst, GST_FIELD.arnDate) || val(gst, GST_FIELD.filedOn))
    : lut
      ? isoOnly(val(lut, LUT_FIELD.filedOn))
      : null;
  const approved = status === 'approved';
  const number = approved
    ? (gst && val(gst, GST_FIELD.gstin)) || (lut && val(lut, LUT_FIELD.number)) || input.number || facts?.number || null
    : null;
  const approvedOn = approved
    ? (gst && isoOnly(val(gst, GST_FIELD.registeredOn))) || (lut && isoOnly(val(lut, LUT_FIELD.allottedOn))) || facts?.registeredOn || step.doneOn || null
    : null;

  let action: ClientRegAction | null = null;
  if (!notNeeded && status === 'needs-you') {
    action =
      arn && val(gst, GST_FIELD.aadhaar) !== 'done'
        ? { label: 'Aadhaar authentication', verb: 'Open', target: 'record' }
        : { label: step.item.infoRequired[0] ?? 'Documents', verb: 'Upload', target: 'step' };
  } else if (!notNeeded && status === 'query') {
    action = { label: 'Department query', verb: 'Open', target: 'record' };
  } else if (!notNeeded && status === 'rejected') {
    action = { label: 'Rejected', verb: 'Open', target: 'record' };
  }

  const open = !approved && !notNeeded && !input.beforeCoi;
  return {
    stepId: step.id,
    name: input.name ?? step.title,
    status,
    word: CLIENT_REG_WORD[status],
    stage: clientRegStage(status, Boolean(arn || filedOn)),
    notNeeded,
    action,
    arn,
    filedOn,
    number,
    approvedOn,
    certificate: approved && facts?.certificate ? { name: facts.certificate.name, downloadable: facts.certificate.downloadable } : null,
    expiresOn: approved ? facts?.expiresOn ?? null : null,
    replyBy: status === 'query' && gst ? isoOnly(val(gst, GST_FIELD.revisedDate)) : null,
    reason: (status === 'query' || status === 'rejected') && gst ? val(gst, GST_FIELD.rejectionReason) || null : null,
    due: open ? step.due ?? null : null,
    late: open && step.late,
  };
}

/** Client registrations in page order: action first, then in progress, filed, approved, not started. */
export function sortClientRegistrations<T extends { client: ClientRegistration }>(rows: T[]): T[] {
  const rank = (s: ClientRegStatus) => CLIENT_REG_ORDER.indexOf(s);
  return [...rows].sort((a, b) => rank(a.client.status) - rank(b.client.status));
}
