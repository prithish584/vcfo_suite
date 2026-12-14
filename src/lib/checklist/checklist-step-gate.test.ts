import { describe, expect, it } from 'vitest';
import {
  getActiveCatalogItems,
  getItem,
  getPostIncPhases,
  getPhaseItems,
} from '@/data/checklist';
import {
  checklistGateViewerFrom,
  gateActiveCatalog,
  gateChecklistSteps,
  gateDisplayStatus,
  isChecklistStepSequentiallyComplete,
  leadAheadNotice,
  sequentialLockMessage,
  staffStatusLockMessage,
} from '@/lib/checklist/checklist-step-gate';
import type { ChecklistItem } from '@/data/checklist';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';

function item(id: string, title: string, role: 'client' | 'intern'): ChecklistItem {
  return {
    id,
    slug: id,
    bucket: 'pre-inc',
    order: 1,
    title,
    forms: [],
    infoRequired: [],
    deadline: { kind: 'no-statutory-limit' },
    responsibleRole: role,
  };
}

const A = item('a', 'Client details', 'client');
const B = item('b', 'Draft resolution', 'intern');
const C = item('c', 'Share with client', 'intern');
const D = item('d', 'File SPICe', 'intern');

describe('isChecklistStepSequentiallyComplete', () => {
  it('treats not-applicable as complete', () => {
    expect(isChecklistStepSequentiallyComplete('not-applicable')).toBe(true);
  });

  it('does not treat a draft in-progress as complete', () => {
    expect(
      isChecklistStepSequentiallyComplete('in-progress', {
        status: 'in-progress',
        responses: { proposedName1: 'Acme India Private Limited' },
      }),
    ).toBe(false);
  });

  it('treats client submit as terminal complete', () => {
    expect(
      isChecklistStepSequentiallyComplete('in-progress', {
        status: 'in-progress',
        clientSubmittedAt: '2026-08-01T00:00:00.000Z',
        locked: true,
        reviewStatus: 'reviewing',
      }),
    ).toBe(true);
  });

  it('does not treat a lead request awaiting the manager as complete', () => {
    expect(
      isChecklistStepSequentiallyComplete('in-progress', {
        status: 'in-progress',
        clientSubmittedAt: '2026-08-01T00:00:00.000Z',
        locked: true,
        reviewSource: 'lead_manager_request',
        reviewStatus: 'reviewing',
      }),
    ).toBe(false);
    // A re-request after an accept keeps `completed`; still not done.
    expect(
      isChecklistStepSequentiallyComplete('completed', {
        status: 'completed',
        clientSubmittedAt: '2026-08-01T00:00:00.000Z',
        locked: true,
        reviewSource: 'lead_manager_request',
        reviewStatus: 'reviewing',
      }),
    ).toBe(false);
    expect(
      isChecklistStepSequentiallyComplete('completed', {
        status: 'completed',
        clientSubmittedAt: '2026-08-01T00:00:00.000Z',
        locked: true,
        reviewSource: 'lead_manager_request',
        reviewStatus: 'accepted',
      }),
    ).toBe(true);
  });

  it('re-opens a rejected submission', () => {
    expect(
      isChecklistStepSequentiallyComplete('completed', {
        status: 'completed',
        clientSubmittedAt: '2026-08-01T00:00:00.000Z',
        locked: true,
        reviewStatus: 'rejected',
        unlockedFields: ['proposedName1'],
      }),
    ).toBe(false);
  });

  it('re-opens a completed step unlocked for correction', () => {
    expect(
      isChecklistStepSequentiallyComplete('completed', {
        status: 'completed',
        reviewStatus: 'accepted',
        unlockedFields: ['proposedName1'],
      }),
    ).toBe(false);
  });
});

describe('gateChecklistSteps', () => {
  const seq = [A, B, C, D];

  it('makes the first incomplete step active for the owner and waiting for the other party', () => {
    const clientGates = gateChecklistSteps({ items: seq, viewer: 'client' });
    const staffGates = gateChecklistSteps({ items: seq, viewer: 'staff' });
    expect(clientGates.a.kind).toBe('active');
    expect(clientGates.a.canEdit).toBe(true);
    expect(staffGates.a.kind).toBe('waiting');
    expect(staffGates.a.canEdit).toBe(false);
    expect(staffGates.a.message).toBe('Waiting on the client…');
    expect(clientGates.b.kind).toBe('locked');
    expect(clientGates.b.canOpen).toBe(false);
    expect(clientGates.b.message).toBe('This opens after Client details is complete.');
  });

  it('unlocks the next step only after terminal complete, not a draft', () => {
    const draft: Record<string, ChecklistItemStateSlice> = {
      a: { status: 'in-progress', responses: { proposedName1: 'Draft' } },
    };
    const gates = gateChecklistSteps({ items: seq, state: draft, viewer: 'staff' });
    expect(gates.a.kind).toBe('waiting');
    expect(gates.b.kind).toBe('locked');
  });

  it('unlocks intern work after the client submits', () => {
    const state: Record<string, ChecklistItemStateSlice> = {
      a: {
        status: 'in-progress',
        clientSubmittedAt: '2026-08-01T00:00:00.000Z',
        locked: true,
        reviewStatus: 'reviewing',
      },
    };
    const staff = gateChecklistSteps({ items: seq, state, viewer: 'staff' });
    const client = gateChecklistSteps({ items: seq, state, viewer: 'client' });
    expect(staff.a.kind).toBe('done');
    expect(staff.b.kind).toBe('active');
    expect(staff.b.canEdit).toBe(true);
    expect(client.b.kind).toBe('waiting');
    expect(client.b.message).toBe('Waiting on your project lead…');
    expect(staff.c.kind).toBe('locked');
  });

  it('parks a pending lead request as waiting for everyone, with the right message', () => {
    const state: Record<string, ChecklistItemStateSlice> = {
      a: { status: 'completed' },
      b: {
        status: 'in-progress',
        clientSubmittedAt: '2026-08-01T00:00:00.000Z',
        locked: true,
        reviewSource: 'lead_manager_request',
        reviewStatus: 'reviewing',
      },
    };
    const staff = gateChecklistSteps({ items: seq, state, viewer: 'staff' });
    const intern = gateChecklistSteps({ items: seq, state, viewer: 'intern' });
    const client = gateChecklistSteps({ items: seq, state, viewer: 'client' });
    expect(staff.b.kind).toBe('waiting');
    expect(staff.b.message).toBe('Waiting on your approval…');
    expect(staff.c.kind).toBe('locked');
    expect(intern.b.kind).toBe('waiting');
    expect(intern.b.message).toBe('Waiting on your manager…');
    expect(client.b.kind).toBe('waiting');
    expect(client.b.message).toBe('Waiting on your project lead…');
  });

  it('shows an N/A step as done even before the sequence reaches it', () => {
    const state: Record<string, ChecklistItemStateSlice> = {
      b: { status: 'not-applicable' },
      c: { status: 'not-applicable' },
    };
    const gates = gateChecklistSteps({ items: seq, state, viewer: 'client' });
    expect(gates.a.kind).toBe('active');
    expect(gates.b.kind).toBe('done');
    expect(gates.c.kind).toBe('done');
    expect(gates.d.kind).toBe('locked');
  });

  it('skips N/A steps in the sequence', () => {
    const state: Record<string, ChecklistItemStateSlice> = {
      a: { status: 'completed' },
      b: { status: 'not-applicable' },
    };
    const gates = gateChecklistSteps({ items: seq, state, viewer: 'staff' });
    expect(gates.b.kind).toBe('done');
    expect(gates.c.kind).toBe('active');
  });

  it('re-locks later steps when an earlier step is returned for correction', () => {
    const state: Record<string, ChecklistItemStateSlice> = {
      a: {
        status: 'completed',
        reviewStatus: 'rejected',
        unlockedFields: ['proposedName1'],
      },
      b: { status: 'completed' },
      c: { status: 'in-progress' },
    };
    const gates = gateChecklistSteps({ items: seq, state, viewer: 'client' });
    expect(gates.a.kind).toBe('active');
    expect(gates.b.kind).toBe('locked');
    expect(gates.c.kind).toBe('locked');
    expect(gates.c.message).toBe('This opens after Client details is complete.');
  });

  it('lets staff open done steps for review but not locked future steps', () => {
    const state: Record<string, ChecklistItemStateSlice> = {
      a: { status: 'completed' },
      b: { status: 'completed', deliveredToClientAt: '2026-08-02T00:00:00.000Z' },
    };
    const gates = gateChecklistSteps({ items: seq, state, viewer: 'staff' });
    expect(gates.a.canEdit).toBe(true);
    expect(gates.b.kind).toBe('done');
    expect(gates.b.canOpen).toBe(true);
    expect(gates.b.canEdit).toBe(true);
    expect(gates.c.kind).toBe('active');
    expect(gates.d.canOpen).toBe(false);
  });

  it('lets intern open and edit every step without changing sequence kinds', () => {
    const gates = gateChecklistSteps({ items: seq, viewer: 'intern' });
    expect(gates.a.kind).toBe('waiting');
    expect(gates.a.canOpen).toBe(true);
    expect(gates.a.canEdit).toBe(true);
    expect(gates.a.message).toBe('Waiting on the client…');
    expect(gates.b.kind).toBe('locked');
    expect(gates.b.canOpen).toBe(true);
    expect(gates.b.canEdit).toBe(true);
    expect(gates.b.message).toBeNull();
  });
});

describe('gateDisplayStatus', () => {
  it('never shows overdue on locked future steps', () => {
    const locked = gateChecklistSteps({ items: [A, B], viewer: 'staff' }).b;
    expect(gateDisplayStatus('overdue', locked)).toBe('not-started');
    const waiting = gateChecklistSteps({ items: [A, B], viewer: 'staff' }).a;
    expect(gateDisplayStatus('overdue', waiting)).toBe('overdue');
  });
});

describe('active catalog sequence', () => {
  it('uses phase item order, not the raw post-inc dump', () => {
    const catalog = getActiveCatalogItems();
    const postIds = getPhaseItems(getPostIncPhases()).map((i) => i.id);
    const catalogPost = catalog.filter((i) => i.bucket === 'post-inc').map((i) => i.id);
    expect(catalogPost).toEqual(postIds);
    expect(catalogPost.indexOf('post-9')).toBeLessThan(catalogPost.indexOf('post-3'));
    expect(catalog.some((i) => i.id === 'reg-2')).toBe(false);
  });

  it('locks post-inc until pre-inc is complete', () => {
    const gates = gateActiveCatalog({}, 'staff');
    const post1 = getItem('post-1')!;
    expect(gates[post1.id].kind).toBe('locked');
    expect(gates['pre-1'].kind).toBe('waiting');
    expect(sequentialLockMessage('post-1', {})).toMatch(/This opens after .+ is complete/);
  });

  it('puts Company letterhead before First board meeting (owner, 14 Dec 2026)', () => {
    const postIds = getPhaseItems(getPostIncPhases()).map((i) => i.id);
    expect(postIds.slice(0, 2)).toEqual(['post-9', 'post-1']);
  });

  it('keeps a first board meeting finished before the reorder as done while the letterhead is open', () => {
    const catalog = getActiveCatalogItems();
    const state: Record<string, ChecklistItemStateSlice> = {};
    for (const i of catalog) if (i.bucket !== 'post-inc') state[i.id] = { status: 'not-applicable' };
    state['post-1'] = { status: 'completed' };
    const gates = gateActiveCatalog(state, 'staff');
    expect(gates['post-9'].kind).toBe('active');
    expect(gates['post-1'].kind).toBe('done');
    expect(gates['post-3'].kind).toBe('locked');
    expect(sequentialLockMessage('post-1', state)).toBeNull();
  });

  it('opens First board meeting only after the letterhead step when neither is done', () => {
    const catalog = getActiveCatalogItems();
    const state: Record<string, ChecklistItemStateSlice> = {};
    for (const i of catalog) if (i.bucket !== 'post-inc') state[i.id] = { status: 'not-applicable' };
    const gates = gateActiveCatalog(state, 'staff');
    expect(gates['post-9'].kind).toBe('active');
    expect(gates['post-1'].kind).toBe('locked');
    expect(gates['post-1'].message).toBe('This opens after Company Letterhead is complete.');
  });

  describe('Nominee shareholder (MGT-4/5/6) and FC-GPR (owner, 14 Dec 2026)', () => {
    /** Every step before the nominee shareholder step is done. */
    function upToNominee(): Record<string, ChecklistItemStateSlice> {
      const state: Record<string, ChecklistItemStateSlice> = {};
      for (const i of getActiveCatalogItems()) {
        if (i.id === 'post-8') break;
        state[i.id] = { status: 'completed' };
      }
      return state;
    }
    const leadRequest: ChecklistItemStateSlice = {
      status: 'in-progress',
      reviewSource: 'lead_manager_request',
      reviewStatus: 'reviewing',
    };

    it('puts MGT-4/5/6 right before FC-GPR', () => {
      const postIds = getPhaseItems(getPostIncPhases()).map((i) => i.id);
      expect(postIds.indexOf('post-8') + 1).toBe(postIds.indexOf('post-7'));
      expect(getItem('post-8')!.order).toBeLessThan(getItem('post-7')!.order);
    });

    it('never makes MGT-4/5/6 wait on FC-GPR, even when the lead filled FC-GPR first', () => {
      const state = upToNominee();
      state['post-7'] = { status: 'in-progress', responses: { fcgprSrn: 'T1' } };
      const staff = gateActiveCatalog(state, 'staff');
      expect(staff['post-8'].kind).toBe('active');
      expect(sequentialLockMessage('post-8', state)).toBeNull();
      expect(staffStatusLockMessage('post-8', { reviewStatus: 'reviewing' }, state)).toBeNull();
      expect(staffStatusLockMessage('post-8', { status: 'completed' }, state)).toBeNull();
    });

    it('keeps FC-GPR behind MGT-4/5/6, with no lock the other way', () => {
      const state = upToNominee();
      const staff = gateActiveCatalog(state, 'staff');
      expect(staff['post-7'].kind).toBe('locked');
      expect(staff['post-7'].message).toBe('This opens after Nominee Shareholder (MGT-4/5/6) is complete.');
      expect(staff['post-8'].message).toBeNull();
      // A lead may still fill FC-GPR ahead, but cannot send it for approval yet.
      expect(gateActiveCatalog(state, 'intern')['post-7'].canEdit).toBe(true);
      expect(staffStatusLockMessage('post-7', { reviewStatus: 'reviewing' }, state)).toMatch(/MGT-4\/5\/6/);
    });

    it('lets the manager approve FC-GPR once MGT-4/5/6 is done', () => {
      const state = upToNominee();
      state['post-8'] = { status: 'completed' };
      state['post-7'] = leadRequest;
      const staff = gateActiveCatalog(state, 'staff');
      expect(staff['post-7'].kind).toBe('waiting');
      expect(staff['post-7'].message).toBe('Waiting on your approval…');
      expect(staffStatusLockMessage('post-7', { status: 'completed', reviewStatus: 'accepted' }, state)).toBeNull();
    });

    it('keeps an FC-GPR finished before the reorder as done while MGT-4/5/6 is open', () => {
      const state = upToNominee();
      state['post-7'] = { status: 'completed' };
      const staff = gateActiveCatalog(state, 'staff');
      expect(staff['post-8'].kind).toBe('active');
      expect(staff['post-7'].kind).toBe('done');
      expect(sequentialLockMessage('post-7', state)).toBeNull();
    });

    it('tells the lead up front that FC-GPR waits on MGT-4/5/6', () => {
      const state = upToNominee();
      expect(leadAheadNotice('post-7', state)).toBe(
        'This opens after Nominee Shareholder (MGT-4/5/6) is complete. You can fill it now, and ask your manager to approve it once that step is done.',
      );
      state['post-8'] = { status: 'completed' };
      expect(leadAheadNotice('post-7', state)).toBeNull();
      // Other steps keep the lead's silent lock.
      expect(leadAheadNotice('post-11', upToNominee())).toBeNull();
    });
  });

  it('lets intern open post-inc before pre-inc is complete', () => {
    const gates = gateActiveCatalog({}, 'intern');
    const post1 = getItem('post-1')!;
    expect(gates[post1.id].kind).toBe('locked');
    expect(gates[post1.id].canOpen).toBe(true);
    expect(gates[post1.id].canEdit).toBe(true);
    expect(gates[post1.id].message).toBeNull();
  });
});

describe('checklistGateViewerFrom', () => {
  it('maps client variant and role to the client party', () => {
    expect(checklistGateViewerFrom('client', 'intern')).toBe('client');
    expect(checklistGateViewerFrom('admin', 'client')).toBe('client');
    expect(checklistGateViewerFrom('admin', 'manager')).toBe('staff');
    expect(checklistGateViewerFrom('admin', 'intern')).toBe('intern');
    expect(checklistGateViewerFrom('admin', 'super_admin')).toBe('staff');
  });
});

describe('pre-incorporation direct flow gate', () => {
  const NOW = '2026-10-12T10:00:00.000Z';
  const done = { status: 'completed', reviewStatus: 'accepted' } as const;
  const catalog = getActiveCatalogItems();
  const pre1 = catalog.find((i) => i.id === 'pre-1')!;
  const pre13 = catalog.find((i) => i.id === 'pre-13')!;
  const before13: Record<string, ChecklistItemStateSlice> = {};
  for (const item of catalog) {
    if (item.id === 'pre-13') break;
    before13[item.id] = { ...done };
  }

  it('opens the current step to the client and the lead, read-only to managers', () => {
    expect(gateActiveCatalog({}, 'client')['pre-1']).toMatchObject({ kind: 'active', canEdit: true });
    expect(gateActiveCatalog({}, 'intern')['pre-1']).toMatchObject({ kind: 'active', canEdit: true });
    expect(gateActiveCatalog({}, 'staff')['pre-1']).toMatchObject({ canOpen: true, canEdit: false });
  });

  it('follows the Company setup forms Edit box when it is given (Zoho profiles Z2)', () => {
    expect(gateActiveCatalog({}, 'staff', { fillsSetup: true })['pre-1']).toMatchObject({ kind: 'active', canEdit: true });
    expect(gateActiveCatalog({}, 'staff', { fillsSetup: false })['pre-1']).toMatchObject({ kind: 'waiting', canEdit: false });
    expect(gateActiveCatalog({}, 'intern', { fillsSetup: false })['pre-1']).toMatchObject({ kind: 'waiting', canEdit: false });
    expect(gateActiveCatalog({}, 'client', { fillsSetup: true })['pre-1']).toMatchObject({ kind: 'active', canEdit: true });
    const waiting = { 'pre-1': { status: 'in-progress', waitingOnLeadAt: NOW } as ChecklistItemStateSlice };
    expect(gateActiveCatalog(waiting, 'staff', { fillsSetup: true })['pre-1']).toMatchObject({ kind: 'active', canEdit: true });
    expect(gateActiveCatalog(waiting, 'client', { fillsSetup: true })['pre-1']).toMatchObject({ kind: 'waiting', canEdit: false });
    // A later step stays locked, whatever the box says.
    expect(gateActiveCatalog({}, 'staff', { fillsSetup: true })['pre-13']).toMatchObject({ kind: 'locked', canEdit: false });
  });

  it('lets the client open a later step read-only', () => {
    const later = gateActiveCatalog({}, 'client')['pre-13']!;
    expect(later).toMatchObject({ kind: 'locked', canOpen: true, canEdit: false });
    expect(later.message).toBe(`This opens after ${pre1.title} is complete.`);
    expect(gateActiveCatalog({}, 'staff')['pre-13']).toMatchObject({ kind: 'locked', canOpen: false });
  });

  it('waits on the lead after a client submit that stopped on NIC codes', () => {
    const state = { 'pre-1': { status: 'in-progress', waitingOnLeadAt: NOW } as ChecklistItemStateSlice };
    expect(gateActiveCatalog(state, 'client')['pre-1']).toMatchObject({
      kind: 'waiting',
      canEdit: false,
      message: 'Waiting on your project lead…',
    });
    expect(gateActiveCatalog(state, 'intern')['pre-1']).toMatchObject({ kind: 'active', canEdit: true });
  });

  it('a submitted step is done and the next one opens; managers read it', () => {
    const state = { ...before13, [pre13.id]: { ...done } };
    const gates = gateActiveCatalog(state, 'staff');
    expect(gates['pre-13']).toMatchObject({ kind: 'done', canEdit: false });
    expect(gateActiveCatalog(state, 'client')['pre-14']).toMatchObject({ kind: 'active', canEdit: true });
  });

  it('an old pending lead request reads complete, not waiting on the manager', () => {
    const state = {
      ...before13,
      'pre-13': { status: 'in-progress', reviewStatus: 'reviewing', reviewSource: 'lead_manager_request' } as ChecklistItemStateSlice,
    };
    expect(isChecklistStepSequentiallyComplete('in-progress', state['pre-13'], 'pre-13')).toBe(true);
    expect(gateActiveCatalog(state, 'client')['pre-13']!.kind).toBe('done');
  });

  it('reopening locks the steps after it again', () => {
    const state = {
      ...before13,
      'pre-13': { status: 'in-progress' } as ChecklistItemStateSlice,
      'pre-14': { ...done },
    };
    expect(gateActiveCatalog(state, 'client')['pre-14']).toMatchObject({ kind: 'locked', canEdit: false });
    expect(sequentialLockMessage('pre-14', state)).toBe(`This opens after ${pre13.title} is complete.`);
  });
});
