import { describe, expect, it } from 'vitest';
import {
  CLIENT_REG_ORDER,
  CLIENT_REG_WORD,
  clientRegStage,
  clientRegStatus,
  sortClientRegistrations,
  toClientRegistration,
  type ClientRegStatus,
  type ClientRegStepInput,
} from './client-status';
import { GST_FIELD, GST_STEP_ID } from './gst-tracker';
import { LUT_FIELD, LUT_STEP_ID } from './lut-tracker';

type Kind = ClientRegStepInput['kind'];
const KINDS: Kind[] = ['done', 'you', 'prog', 'with', 'next', 'up'];
const STAGES = [undefined, 'collection', 'filing', 'approval'] as const;

describe('clientRegStatus: every checklist state maps to one client status', () => {
  // kind × workflow stage, for a registration with no tracker (PF, ESI, MSME, every other one).
  const expected: Record<Kind, Record<string, ClientRegStatus>> = {
    done: { none: 'approved', collection: 'approved', filing: 'approved', approval: 'approved' },
    you: { none: 'needs-you', collection: 'needs-you', filing: 'needs-you', approval: 'needs-you' },
    prog: { none: 'in-progress', collection: 'in-progress', filing: 'in-progress', approval: 'filed' },
    with: { none: 'in-progress', collection: 'in-progress', filing: 'in-progress', approval: 'filed' },
    next: { none: 'not-started', collection: 'not-started', filing: 'not-started', approval: 'not-started' },
    up: { none: 'not-started', collection: 'not-started', filing: 'not-started', approval: 'not-started' },
  };
  for (const kind of KINDS) {
    for (const stage of STAGES) {
      it(`${kind} · ${stage ?? 'no stage'} → ${expected[kind][stage ?? 'none']}`, () => {
        expect(clientRegStatus({ stepId: 'reg-1', kind, workflowStage: stage })).toBe(expected[kind][stage ?? 'none']);
      });
    }
  }

  it('reads Not started for every state before the certificate', () => {
    for (const kind of KINDS) expect(clientRegStatus({ stepId: 'reg-4', kind, beforeCoi: true, tracker: { [GST_FIELD.arn]: 'AA1' } })).toBe('not-started');
  });

  it('ignores an unknown workflow stage', () => {
    expect(clientRegStatus({ stepId: 'reg-1', kind: 'with', workflowStage: 'bogus' })).toBe('in-progress');
  });
});

describe('clientRegStatus: GST tracker (reg-4)', () => {
  const gst = (values: Record<string, string>, kind: Kind = 'with') => clientRegStatus({ stepId: GST_STEP_ID, kind, tracker: values });

  it('is Filed once an ARN is on record and Aadhaar authentication is done', () => {
    expect(gst({ [GST_FIELD.arn]: 'AA270', [GST_FIELD.aadhaar]: 'done' })).toBe('filed');
  });
  it('needs the client while Aadhaar authentication is pending after filing', () => {
    expect(gst({ [GST_FIELD.arn]: 'AA270' })).toBe('needs-you');
  });
  it('is Approved with the approved outcome and a GSTIN, or a done step', () => {
    expect(gst({ [GST_FIELD.outcome]: 'approved', [GST_FIELD.gstin]: '29AAKCN1234M1Z5' })).toBe('approved');
    expect(gst({ [GST_FIELD.outcome]: 'approved' })).toBe('in-progress');
    expect(gst({}, 'done')).toBe('approved');
  });
  it('is a Department query on resubmission with a revised date, or with no reason', () => {
    expect(gst({ [GST_FIELD.arn]: 'AA270', [GST_FIELD.outcome]: 'resubmission', [GST_FIELD.revisedDate]: '2026-12-20', [GST_FIELD.rejectionReason]: 'Rent deed' })).toBe('query');
    expect(gst({ [GST_FIELD.outcome]: 'resubmission' })).toBe('query');
  });
  it('is Rejected on resubmission with a reason and no revised date', () => {
    expect(gst({ [GST_FIELD.outcome]: 'resubmission', [GST_FIELD.rejectionReason]: 'Address not verified' })).toBe('rejected');
  });
  it('falls back to the step with an empty tracker', () => {
    expect(gst({}, 'you')).toBe('needs-you');
    expect(gst({}, 'up')).toBe('not-started');
  });
});

describe('clientRegStatus: LUT tracker (reg-5)', () => {
  const lut = (values: Record<string, string>, kind: Kind = 'with') => clientRegStatus({ stepId: LUT_STEP_ID, kind, tracker: values });
  it('is Filed with a filing date and Approved with the LUT number', () => {
    expect(lut({ [LUT_FIELD.filedOn]: '2026-11-18' })).toBe('filed');
    expect(lut({ [LUT_FIELD.filedOn]: '2026-11-18', [LUT_FIELD.number]: 'AD2911260001234' })).toBe('approved');
    expect(lut({})).toBe('in-progress');
  });
});

describe('stages and order', () => {
  it('puts each status on the Not started → Docs → Filed → Approved tracker', () => {
    expect(clientRegStage('not-started')).toBe(0);
    expect(clientRegStage('needs-you')).toBe(1);
    expect(clientRegStage('needs-you', true)).toBe(2);
    expect(clientRegStage('in-progress')).toBe(1);
    expect(clientRegStage('filed')).toBe(2);
    expect(clientRegStage('query')).toBe(2);
    expect(clientRegStage('rejected')).toBe(2);
    expect(clientRegStage('approved')).toBe(3);
  });

  it('has a word for every status and lists action first', () => {
    expect(Object.keys(CLIENT_REG_WORD).sort()).toEqual([...CLIENT_REG_ORDER].sort());
    expect(CLIENT_REG_ORDER.slice(0, 3)).toEqual(['needs-you', 'query', 'rejected']);
    expect(CLIENT_REG_ORDER.at(-1)).toBe('not-started');
    const rows = (['approved', 'not-started', 'needs-you', 'filed'] as ClientRegStatus[]).map((status) => ({ client: { status } as never }));
    expect(sortClientRegistrations(rows).map((r) => (r.client as { status: string }).status)).toEqual(['needs-you', 'filed', 'approved', 'not-started']);
  });
});

/** A released slice still carries the review trail; none of it may reach the client view. */
const INTERNAL = {
  assigneeId: 'user-intern-7',
  notes: 'STAFF NOTE call the CA',
  reviewStatus: 'rejected',
  reviewSource: 'client_submission',
  reviewedBy: 'user-manager-2',
  rejectionNote: 'INTERNAL REVIEW NOTE wrong PAN',
  approval: { stage: 'manager' },
  responses: { pfRegistrationNumber: 'secret-answer' },
};

function step(id: string, kind: Kind, extra: Partial<ClientRegStepInput> = {}): ClientRegStepInput {
  return {
    id,
    title: `Title ${id}`,
    kind,
    due: '2026-12-01',
    late: true,
    doneOn: kind === 'done' ? '2026-11-02' : undefined,
    item: { infoRequired: ['Rent agreement', 'Owner NOC'] },
    slice: { status: kind === 'done' ? 'completed' : 'in-progress', workflowStage: 'collection', ...INTERNAL } as never,
    ...extra,
  };
}

const ALLOWED_KEYS = [
  'stepId', 'name', 'status', 'word', 'stage', 'notNeeded', 'action', 'arn', 'filedOn', 'number', 'approvedOn',
  'certificate', 'expiresOn', 'replyBy', 'reason', 'due', 'late',
].sort();

describe('toClientRegistration: the client payload', () => {
  const cases = [
    toClientRegistration({ step: step('reg-1', 'you') }),
    toClientRegistration({ step: step('reg-1', 'with') }),
    toClientRegistration({ step: step('reg-1', 'done'), facts: { number: 'TNMAS1', registeredOn: '2026-11-02', certificate: { name: 'pf.pdf', downloadable: true }, expiresOn: null } }),
    toClientRegistration({ step: step(GST_STEP_ID, 'with'), tracker: { [GST_FIELD.arn]: 'AA270', [GST_FIELD.arnDate]: '2026-12-04', [GST_FIELD.aadhaar]: 'done' } }),
    toClientRegistration({
      step: step(GST_STEP_ID, 'with'),
      tracker: { [GST_FIELD.arn]: 'AA270', [GST_FIELD.outcome]: 'resubmission', [GST_FIELD.revisedDate]: '2026-12-20', [GST_FIELD.rejectionReason]: 'Rent deed unsigned' },
    }),
    toClientRegistration({ step: step('reg-1', 'up'), beforeCoi: true }),
  ];

  it('carries only the client fields, never the internal ones', () => {
    for (const c of cases) {
      expect(Object.keys(c).sort()).toEqual(ALLOWED_KEYS);
      const json = JSON.stringify(c);
      for (const key of ['assigneeId', 'notes', 'reviewStatus', 'reviewSource', 'reviewedBy', 'rejectionNote', 'approval', 'responses', 'slice', 'item']) {
        expect(json).not.toContain(`"${key}"`);
      }
      for (const secret of ['user-intern-7', 'STAFF NOTE', 'INTERNAL REVIEW NOTE', 'user-manager-2', 'secret-answer']) expect(json).not.toContain(secret);
    }
  });

  it('gives the one thing to do while the client is needed', () => {
    expect(cases[0]).toMatchObject({ status: 'needs-you', word: 'We need something from you', stage: 1, action: { label: 'Rent agreement', verb: 'Upload', target: 'step' }, due: '2026-12-01', late: true });
  });

  it('gives the number, date and certificate once approved, and no due date', () => {
    expect(cases[2]).toMatchObject({ status: 'approved', number: 'TNMAS1', approvedOn: '2026-11-02', certificate: { name: 'pf.pdf', downloadable: true }, due: null, late: false, action: null, stage: 3 });
  });

  it('gives the ARN and filing date once filed', () => {
    expect(cases[3]).toMatchObject({ status: 'filed', word: 'Filed – awaiting department', arn: 'AA270', filedOn: '2026-12-04', stage: 2, action: null });
  });

  it('gives the reply-by date and the department reason on a query', () => {
    expect(cases[4]).toMatchObject({ status: 'query', replyBy: '2026-12-20', reason: 'Rent deed unsigned', action: { verb: 'Open', target: 'record' } });
  });

  it('asks for Aadhaar authentication after the ARN', () => {
    const c = toClientRegistration({ step: step(GST_STEP_ID, 'with'), tracker: { [GST_FIELD.arn]: 'AA270' } });
    expect(c).toMatchObject({ status: 'needs-you', stage: 2, action: { label: 'Aadhaar authentication', target: 'record' } });
  });

  it('reads not needed from a not-applicable step, with no action', () => {
    const c = toClientRegistration({ step: step('reg-12', 'done', { slice: { status: 'not-applicable' } }) });
    expect(c.notNeeded).toBe(true);
    expect(c.action).toBeNull();
  });

  it('shows nothing open before the certificate', () => {
    expect(cases[5]).toMatchObject({ status: 'not-started', due: null, late: false, stage: 0 });
  });
});
