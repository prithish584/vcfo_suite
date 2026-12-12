import { describe, expect, it } from 'vitest';
import { askFirst, askMessage, buildNeedLists, lastAsked, needCount, withClient, type NeedDoc } from '@/lib/compliance/record-needs';
import { registrationNeedSpecs, resolvePortalNeeds, type PortalNeedSources } from '@/lib/compliance/portal-needs';

const doc = (id: string, label: string, status: NeedDoc['status'], askedOn = '2026-12-03T10:00:00Z'): NeedDoc => ({
  id,
  label,
  status,
  askedOn,
  note: status === 'Sent back' ? 'Stamp missing' : null,
  files: status === 'Asked' ? [] : [{ id: `f-${id}`, name: `${label}.pdf`, uploadedAt: '2026-12-04T10:00:00Z' }],
});

function lists(docs: NeedDoc[], notAsked: string[] = []) {
  const specs = registrationNeedSpecs('reg-4', ['Rental agreement', 'Bank details', 'List of services']);
  const sources: PortalNeedSources = {
    subjectValue: () => undefined,
    checklistValue: (step, field) => (field === 'pan' ? 'ABCDE1234F' : null),
    registrationNumber: () => null,
    docs: docs.map((d) => ({ label: d.label, status: d.status, fileName: d.files[0]?.name ?? null })),
    directors: [],
    stepTitle: () => 'Incorporation',
  };
  return buildNeedLists({ docs, notAsked, specs, needs: resolvePortalNeeds(specs, sources) });
}

describe('What is needed (record-needs)', () => {
  it('lists each document once: asked ones with their state, the rest as missing', () => {
    const l = lists([doc('a', 'Rental agreement', 'To review'), doc('b', 'Bank details', 'Asked')], ['Rental agreement', 'Electricity bill']);
    expect(l.documents.map((r) => [r.label, r.state])).toEqual([
      ['Rental agreement', 'review'],
      ['Bank details', 'asked'],
      ['List of services', 'missing'],
      ['Electricity bill', 'missing'],
    ]);
    // Accept, Return and download need the request and the file.
    expect(l.documents[0]).toMatchObject({ requestId: 'a', fileId: 'f-a', value: 'Rental agreement.pdf' });
  });

  it('keeps the portal steps out of the lists, as one line', () => {
    const l = lists([]);
    expect(l.portalSteps).toEqual(['GST portal sign-in', 'OTP', 'DSC or Aadhaar e-sign', 'Final submit']);
    expect([...l.documents, ...l.details].some((r) => l.portalSteps.includes(r.label))).toBe(false);
  });

  it('ticks only the documents nobody asked for, and lists what is with the client', () => {
    const l = lists([doc('a', 'Rental agreement', 'Sent back'), doc('b', 'Bank details', 'Accepted')]);
    expect(askFirst(l)).toEqual(['List of services']);
    expect(withClient(l).map((r) => r.label)).toEqual(['Rental agreement']);
    expect(withClient(l)[0]!.sub).toBe('Returned · Stamp missing');
  });

  it('counts the rows in hand against every required row', () => {
    const l = lists([doc('a', 'Rental agreement', 'Accepted')]);
    const c = needCount(l);
    expect(c.have).toBeGreaterThanOrEqual(2); // the rental agreement and the PAN from the checklist
    expect(c.total).toBe([...l.documents, ...l.details].filter((r) => r.required || r.state === 'have').length);
  });

  it('finds the newest ask and writes the message the staff edit', () => {
    expect(lastAsked([doc('a', 'A', 'Asked', '2026-12-01T00:00:00Z'), doc('b', 'B', 'Asked', '2026-12-05T00:00:00Z')])).toBe('2026-12-05T00:00:00Z');
    expect(lastAsked([])).toBeNull();
    expect(askMessage('GST registration', ['Rental agreement'], '15 Dec')).toBe(
      'Hello,\n\nPlease send these for GST registration by 15 Dec.\n\n- Rental agreement\n\nThank you.',
    );
  });
});
