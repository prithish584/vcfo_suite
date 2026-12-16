import { describe, expect, it } from 'vitest';

import {
  approveTransition,
  chainStateOf,
  currentStep,
  guessProofKind,
  hasFilingProof,
  mayDecide,
  maySendFiling,
  sendBackTransition,
  submitStep,
  clientMaySeeProof,
  type ChainState,
} from './approval-chain';

/**
 * The approval chain (owner, 16 Dec 2026): Lead → Manager → Admin → (Client) → file → filing check.
 * These tests cover who acts at each step and where approve and send back lead.
 */

const lead = { userId: 'u-lead', role: 'intern' };
const manager = { userId: 'u-mgr', role: 'manager' };
const manager2 = { userId: 'u-mgr2', role: 'manager' };
const admin = { userId: 'u-adm', role: 'admin' };
const superAdmin = { userId: 'u-sup', role: 'super_admin' };
const client = { userId: 'u-cli', role: 'client' };

function state(over: Partial<ChainState> = {}): ChainState {
  return { stage: 'review', step: 'manager', approved: false, filed: false, sentBy: 'u-lead', sentByRole: null, managerApprovedBy: null, reviewerId: 'u-mgr', ...over };
}

describe('currentStep', () => {
  it('reads old rows: stage review with no step is manager review, an approved date is ready to file', () => {
    expect(currentStep({ stage: 'review', step: null, approved: false, filed: false })).toBe('manager');
    expect(currentStep({ stage: 'in-progress', step: null, approved: true, filed: false })).toBe('to-file');
    expect(currentStep({ stage: 'in-progress', step: null, approved: false, filed: false })).toBe('prepare');
    expect(currentStep({ stage: 'waiting', step: 'client', approved: false, filed: false })).toBe('client');
    expect(currentStep({ stage: 'in-progress', step: null, approved: true, filed: true })).toBe('filed');
  });
});

describe('submitStep', () => {
  it('sends a lead\'s work to the manager and a manager\'s own work to the admin', () => {
    expect(submitStep('intern')).toBe('manager');
    expect(submitStep('manager')).toBe('admin');
    expect(submitStep('admin')).toBe('admin');
  });
});

describe('mayDecide', () => {
  it('lets a manager or admin pass the manager step, never the sender', () => {
    const s = state();
    expect(mayDecide(s, manager)).toBe(true);
    expect(mayDecide(s, admin)).toBe(true);
    expect(mayDecide(s, lead)).toBe(false);
    expect(mayDecide(s, client)).toBe(false);
    expect(mayDecide(state({ sentBy: 'u-mgr' }), manager)).toBe(false);
  });

  it('lets only an admin pass the admin step, and not the manager who passed step 2', () => {
    const s = state({ step: 'admin', managerApprovedBy: 'u-mgr' });
    expect(mayDecide(s, manager2)).toBe(false);
    expect(mayDecide(s, admin)).toBe(true);
    expect(mayDecide(s, superAdmin)).toBe(true);
    expect(mayDecide(state({ step: 'admin', managerApprovedBy: 'u-adm' }), admin)).toBe(false);
  });

  it('lets only the client act at the client step', () => {
    const s = state({ stage: 'waiting', step: 'client', sentBy: 'u-adm' });
    expect(mayDecide(s, client)).toBe(true);
    expect(mayDecide(s, manager)).toBe(false);
  });

  it('sends a lead\'s filing details to a manager and a manager\'s to an admin (Q4)', () => {
    expect(mayDecide(state({ step: 'filing', sentBy: 'u-lead', sentByRole: 'intern' }), manager)).toBe(true);
    expect(mayDecide(state({ step: 'filing', sentBy: 'u-mgr2', sentByRole: 'manager' }), manager)).toBe(false);
    expect(mayDecide(state({ step: 'filing', sentBy: 'u-mgr2', sentByRole: 'manager' }), admin)).toBe(true);
  });
});

describe('maySendFiling', () => {
  it('opens only once the filing is approved, for staff', () => {
    const ready = state({ stage: 'in-progress', step: null, approved: true });
    expect(maySendFiling(ready, lead)).toBe(true);
    expect(maySendFiling(ready, manager)).toBe(true);
    expect(maySendFiling(ready, client)).toBe(false);
    expect(maySendFiling(state(), lead)).toBe(false);
  });
});

describe('transitions', () => {
  it('moves manager → admin → client or ready to file → filed', () => {
    expect(approveTransition(state(), null)).toEqual({ stage: 'review', step: 'admin', approved: false });
    expect(approveTransition(state({ step: 'admin' }), 'client')).toEqual({ stage: 'waiting', step: 'client', approved: false });
    expect(approveTransition(state({ step: 'admin' }), 'direct')).toEqual({ stage: 'in-progress', step: null, approved: true });
    expect(approveTransition(state({ stage: 'waiting', step: 'client' }), null)).toEqual({ stage: 'in-progress', step: null, approved: true });
    expect(approveTransition(state({ step: 'filing' }), null)).toEqual({ file: true });
  });

  it('sends the admin step back to the manager and the manager step back to the lead (Q1)', () => {
    expect(sendBackTransition(state({ step: 'admin' }))).toMatchObject({ stage: 'review', step: 'manager' });
    expect(sendBackTransition(state())).toMatchObject({ stage: 'rework' });
  });
});

describe('chainStateOf', () => {
  it('takes the sender of the current step from the workflow row', () => {
    const s = chainStateOf({
      stage: 'review',
      workflow: { reviewStep: 'admin', submittedBy: 'u-lead', managerApprovedBy: 'u-mgr', adminApprovedBy: null, filingSentBy: null },
      approvedOn: null,
      filed: false,
      reviewerId: 'u-mgr',
    });
    expect(currentStep(s)).toBe('admin');
    expect(s.managerApprovedBy).toBe('u-mgr');
  });
});

describe('proofs', () => {
  it('needs an acknowledgement or a challan for the filing details (Q5)', () => {
    expect(hasFilingProof(['working'])).toBe(false);
    expect(hasFilingProof(['working', 'challan'])).toBe(true);
    expect(hasFilingProof(['acknowledgement'])).toBe(true);
  });

  it('guesses the kind from the file name and keeps workings from the client', () => {
    expect(guessProofKind('GSTR3B_ack.pdf')).toBe('acknowledgement');
    expect(guessProofKind('PMT-06 challan.pdf')).toBe('challan');
    expect(clientMaySeeProof('working')).toBe(false);
    expect(clientMaySeeProof('acknowledgement')).toBe(true);
  });
});
