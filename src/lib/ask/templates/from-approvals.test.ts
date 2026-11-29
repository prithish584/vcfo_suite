import { describe, expect, it } from 'vitest';
import { approvalsBlockSchema } from '@/data/ask/blocks';
import type { ApprovalItem } from '@/lib/approvals';
import { APPROVALS_INBOX_TOOL, approvalsBlockFromInbox, hydrateInboxApprovals, inboxItemsOf } from './from-approvals';

const item = (over: Partial<ApprovalItem> = {}): ApprovalItem => ({
  id: 'changeset:cs-1',
  kind: 'changeset',
  title: 'Fill 4 answers from the PAN',
  client: 'Acme Pvt Ltd',
  since: '2026-11-28T09:00:00.000Z',
  due: '2026-12-05T09:00:00.000Z',
  href: '/app/admin/ask?changeset=cs-1',
  actor: { label: 'You', you: true },
  ...over,
});

const inbox: ApprovalItem[] = [
  item({ id: 'attestation:run-1', kind: 'attestation', title: "Record the certifier's checks: SPICe+ Part A", due: null, href: '/app/admin/assist-runs?run=run-1', actor: { label: 'A certifier other than Asha', you: false } }),
  item(),
  item({ id: 'otp:otp-1', kind: 'otp', title: 'Type the EVC OTP', client: 'Beta LLP', due: '2026-11-29T10:08:00.000Z', href: '/app/admin/assist-runs?state=your_turn' }),
];

describe('approvals block from the inbox', () => {
  it('draws every item in inbox order with the kind word, client, lapse day and link', () => {
    const block = approvalsBlockFromInbox(inbox, 'admin');
    expect(approvalsBlockSchema.safeParse(block).success).toBe(true);
    expect(block!.items).toEqual([
      { id: 'otp:otp-1', kind: 'OTP', title: 'Type the EVC OTP', sub: 'Beta LLP · lapses 29 Nov 2026', href: '/app/admin/assist-runs?state=your_turn' },
      { id: 'changeset:cs-1', kind: 'Review card', title: 'Fill 4 answers from the PAN', sub: 'Acme Pvt Ltd · lapses 5 Dec 2026', href: '/app/admin/ask?changeset=cs-1' },
      { id: 'attestation:run-1', kind: 'Certifier checks', title: "Record the certifier's checks: SPICe+ Part A", sub: 'Acme Pvt Ltd · for a certifier other than Asha', href: '/app/admin/assist-runs?run=run-1' },
    ]);
  });

  it('keeps only the ids the model sent, and none it made up', () => {
    expect(approvalsBlockFromInbox(inbox, 'admin', ['changeset:cs-1', 'changeset:made-up'])!.items.map((i) => i.id)).toEqual(['changeset:cs-1']);
    expect(approvalsBlockFromInbox(inbox, 'admin', ['changeset:made-up'])).toBeNull();
  });

  it('never reaches a client answer, and draws nothing from an empty inbox', () => {
    expect(approvalsBlockFromInbox(inbox, 'client')).toBeNull();
    expect(approvalsBlockFromInbox([], 'admin')).toBeNull();
  });

  it('drops an outside link and caps the block at 12 items', () => {
    const many = Array.from({ length: 15 }, (_, n) => item({ id: `changeset:${n}`, href: n === 0 ? 'https://evil.example' : null }));
    const block = approvalsBlockFromInbox(many, 'admin')!;
    expect(block.items).toHaveLength(12);
    expect(block.items.every((i) => i.href === undefined)).toBe(true);
  });
});

describe('hydrating from this turn\'s tool result', () => {
  it('reads the inbox the tool returned, checked field by field', () => {
    const result = { count: 3, top: [...inbox, { id: 'x', kind: 'nope', title: 't', since: 's' }, null] };
    expect(inboxItemsOf(result)).toHaveLength(3);
    const block = hydrateInboxApprovals({ i: ['otp:otp-1'] }, { shell: 'admin', toolResults: [{ name: APPROVALS_INBOX_TOOL, input: {}, result }] });
    expect(block).toEqual({ type: 'approvals', items: [expect.objectContaining({ id: 'otp:otp-1', kind: 'OTP' })] });
  });

  it('draws nothing when the inbox was not read this turn', () => {
    expect(hydrateInboxApprovals({}, { shell: 'admin', toolResults: [{ name: 'listPendingApprovals', input: {}, result: { top: inbox } }] })).toBeNull();
  });
});
