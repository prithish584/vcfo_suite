import { describe, expect, it, vi } from 'vitest';

import { SENT_BACK_EVENT_LABEL, STAGE_LABEL, isInternalSendBackLabel, stageForViewer, type Stage } from '@/lib/compliance-tasks/model';

vi.mock('@/db/client', () => ({ db: {} }));
vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: vi.fn(), listScopedEngagementIds: vi.fn() }));
const { clientVisibleFilingEvents } = await import('@/db/repositories/filing-events');
const STAGES = Object.keys(STAGE_LABEL) as Stage[];

/** Q11: a client does not see a send-back inside the firm, in any stage or history line. */
describe('stageForViewer', () => {
  it('reads Rework required as In progress for a client only', () => {
    expect(stageForViewer('rework', true)).toBe('in-progress');
    expect(stageForViewer('rework', false)).toBe('rework');
  });

  it('leaves every other stage alone', () => {
    for (const stage of STAGES.filter((s) => s !== 'rework')) {
      expect(stageForViewer(stage, true)).toBe(stage);
      expect(stageForViewer(stage, false)).toBe(stage);
    }
  });
});

describe('isInternalSendBackLabel', () => {
  it('finds the send-back lines', () => {
    expect(isInternalSendBackLabel(SENT_BACK_EVENT_LABEL)).toBe(true);
    expect(isInternalSendBackLabel('Sent back for rework: totals wrong')).toBe(true);
    expect(isInternalSendBackLabel(`Moved to ${STAGE_LABEL.rework}`)).toBe(true);
  });

  it('keeps every other line', () => {
    for (const label of ['Filed', 'Submitted for review', `Moved to ${STAGE_LABEL['in-progress']}`, 'Client sent the documents', '', null, undefined]) {
      expect(isInternalSendBackLabel(label)).toBe(false);
    }
  });
});

describe('clientVisibleFilingEvents', () => {
  const rows = [
    { id: '1', label: 'Submitted for review' },
    { id: '2', label: SENT_BACK_EVENT_LABEL },
    { id: '3', label: `Moved to ${STAGE_LABEL.rework}` },
    { id: '4', label: 'Filed' },
  ];

  it('drops the send-back lines for a client', () => {
    expect(clientVisibleFilingEvents('client', rows).map((r) => r.id)).toEqual(['1', '4']);
  });

  it.each(['admin', 'super_admin', 'manager', 'intern'])('keeps every line for %s', (role) => {
    expect(clientVisibleFilingEvents(role, rows)).toHaveLength(4);
  });
});
