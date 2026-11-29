import { describe, expect, it } from 'vitest';
import { beforeFillApprovals, countApprovals, mergeApprovals, readSavedBeforeFill, safeAppHref, sortApprovals, toApprovalItem, type ApprovalInput } from '.';

const base = (over: Partial<ApprovalInput> = {}): ApprovalInput => ({
  kind: 'changeset',
  sourceId: 'a',
  title: 'Fill 4 answers',
  client: 'Acme Pvt Ltd',
  since: '2026-11-20T10:00:00.000Z',
  actor: { label: 'You', you: true },
  ...over,
});

describe('toApprovalItem', () => {
  it('builds the id from kind and row, and keeps in-app links only', () => {
    expect(toApprovalItem(base({ href: '/app/admin/ask?changeset=a' }))).toMatchObject({ id: 'changeset:a', href: '/app/admin/ask?changeset=a', due: null });
    for (const bad of ['https://evil.example/app/x', '//evil.example', '/app//evil', 'javascript:alert(1)', '/apps/x', `/app/${'x'.repeat(300)}`]) {
      expect(safeAppHref(bad)).toBeNull();
    }
  });

  it('clips long text and refuses an item with no title or start', () => {
    expect(toApprovalItem(base({ title: 'x'.repeat(200) }))!.title).toHaveLength(140);
    expect(toApprovalItem(base({ title: '   ' }))).toBeNull();
    expect(toApprovalItem(base({ since: 'not a date' }))).toBeNull();
  });
});

describe('merge and sort', () => {
  const mine = toApprovalItem(base({ sourceId: 'm', due: '2026-11-30T00:00:00.000Z' }))!;
  const mineSooner = toApprovalItem(base({ sourceId: 'n', due: '2026-11-29T12:00:00.000Z' }))!;
  const mineNoDue = toApprovalItem(base({ kind: 'attestation', sourceId: 'r', since: '2026-11-01T00:00:00.000Z' }))!;
  const theirs = toApprovalItem(base({ kind: 'otp', sourceId: 'o', due: '2026-11-29T00:00:00.000Z', actor: { label: 'A certifier other than Ravi', you: false } }))!;

  it('puts yours first, then the soonest to lapse, then the longest waiting', () => {
    expect(sortApprovals([theirs, mineNoDue, mine, mineSooner]).map((i) => i.id)).toEqual(['changeset:n', 'changeset:m', 'attestation:r', 'otp:o']);
  });

  it('keeps one copy of each item across sources', () => {
    const merged = mergeApprovals([mine, theirs], [mine, null, mineSooner]);
    expect(merged.map((i) => i.id)).toEqual(['changeset:n', 'changeset:m', 'otp:o']);
    expect(countApprovals(merged)).toMatchObject({ changeset: 2, otp: 1, step: 0 });
  });
});

describe('Before I fill lists from storage', () => {
  function storage(entries: Record<string, string>) {
    const keys = Object.keys(entries);
    return { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => entries[k] ?? null };
  }
  const now = new Date('2026-11-29T10:00:00.000Z');
  const saved = readSavedBeforeFill(
    storage({
      'vcfo.card-agent.before-fill.eng-1.spice-a': JSON.stringify({ v: 1, choices: { pan: 'client' }, at: '2026-11-28T10:00:00.000Z' }),
      'vcfo.card-agent.before-fill.eng-2.spice-a': JSON.stringify({ v: 1, choices: { pan: 'client' }, at: '2026-11-28T10:00:00.000Z' }),
      'vcfo.card-agent.before-fill.eng-1.old': JSON.stringify({ v: 1, choices: { pan: 'client' }, at: '2026-10-01T10:00:00.000Z' }),
      'vcfo.card-agent.before-fill.eng-1.empty': JSON.stringify({ v: 1, choices: {}, at: '2026-11-28T10:00:00.000Z' }),
      'vcfo.card-agent.before-fill.eng-3.ran': JSON.stringify({ v: 1, choices: { a: 'portal' }, at: '2026-11-28T10:00:00.000Z' }),
      'vcfo.card-agent.before-fill.broken': '{',
      'other.key': 'x',
    }),
  );

  it('reads only well-formed lists with a choice in them', () => {
    expect(saved.map((s) => `${s.engagementId}/${s.taskId}`)).toEqual(['eng-1/spice-a', 'eng-2/spice-a', 'eng-1/old', 'eng-3/ran']);
    expect(readSavedBeforeFill(null)).toEqual([]);
  });

  it('lists the fresh ones in reach with no run since, as yours', () => {
    const items = beforeFillApprovals(saved, {
      engagements: [
        { id: 'eng-1', companyName: 'Acme Pvt Ltd' },
        { id: 'eng-3', companyName: 'Beta LLP' },
      ],
      runs: [{ engagementId: 'eng-3', taskId: 'ran', startedAt: '2026-11-28T11:00:00.000Z' }],
      now,
      cardHref: (e) => `/app/admin/projects/${e.id}`,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'before_fill:eng-1.spice-a', kind: 'before_fill', client: 'Acme Pvt Ltd', href: '/app/admin/projects/eng-1', actor: { you: true } });
  });
});
