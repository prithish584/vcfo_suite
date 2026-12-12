import { describe, expect, it } from 'vitest';
import { getIncorporationPhases, getItem } from '@/data/checklist';
import type { AppNotification } from '@/lib/checklist/checklist-notifications';
import { stepSlugForItemId } from '@/lib/slug';
import {
  checklistPhaseStep,
  notificationDetailRows,
  notificationHeadline,
  notificationOpenLabel,
  parseNotificationDetail,
  parseNotificationRecipients,
  resolveNotificationDetail,
  sentNotificationRecipients,
} from '@/lib/notifications/notification-detail';

/** The pop-up shows the exact detail of what happened (owner, 12 Dec 2026). */
function n(over: Partial<AppNotification>): AppNotification {
  return {
    id: 'n1',
    kind: 'compliance.task',
    title: 'Sent back: GST return',
    body: 'Fix the ITC figures',
    engagementId: 'eng-1',
    companyName: 'Ember Foods',
    href: '/app/lead/compliances?task=t1',
    createdAt: '2026-12-12T05:30:00.000Z',
    read: false,
    ...over,
  };
}

const values = (rows: ReturnType<typeof notificationDetailRows>) => Object.fromEntries(rows.map((r) => [r.key, r.value]));

describe('parseNotificationDetail and parseNotificationRecipients', () => {
  it('keeps short strings and drops anything else', () => {
    expect(parseNotificationDetail({ phase: ' Phase 4 ', step: '', to: 42, reason: 'x'.repeat(400) })).toEqual({ phase: 'Phase 4', reason: 'x'.repeat(280) });
    expect(parseNotificationDetail('nope')).toBeUndefined();
    expect(parseNotificationDetail([])).toBeUndefined();
    expect(parseNotificationDetail({})).toBeUndefined();
    expect(parseNotificationRecipients(['a@x.in', 'a@x.in', 3, ' b@x.in '])).toEqual(['a@x.in', 'b@x.in']);
    expect(parseNotificationRecipients('a@x.in')).toBeUndefined();
  });
});

describe('resolveNotificationDetail', () => {
  it('works out the phase and step of an old row from its itemId or its link', () => {
    const item = getItem('pre-5')!;
    const phase = getIncorporationPhases().find((p) => p.itemIds.includes('pre-5'))!;
    expect(checklistPhaseStep('pre-5')).toEqual({ step: item.title, phase: phase.title.replace(/\s+[—–-]\s+/, ' · ') });
    expect(resolveNotificationDetail({ itemId: 'pre-5', href: '' }).step).toBe(item.title);
    const slug = stepSlugForItemId('pre-5');
    expect(resolveNotificationDetail({ href: `/app/client/incorporation/step/${slug}` }).step).toBe(item.title);
  });

  it('lets the stored detail win over the derived one', () => {
    expect(resolveNotificationDetail({ itemId: 'pre-5', href: '', detail: { step: 'Name approval (RUN)', to: 'Approved' } })).toMatchObject({
      step: 'Name approval (RUN)',
      to: 'Approved',
    });
  });
});

describe('notificationDetailRows: received', () => {
  it('shows who, client, phase, step, status change, reason, due date and when', () => {
    const rows = notificationDetailRows(
      n({
        actorName: 'Priya',
        detail: { phase: 'Compliances', step: 'GST return', from: 'Submitted for review', to: 'Rework required', reason: 'Fix the ITC figures', dueDate: '2026-10-14' },
      }),
    );
    expect(rows.map((r) => r.label)).toEqual(['By', 'Client', 'Phase', 'Step', 'Status', 'Reason', 'Due', 'When']);
    expect(values(rows)).toMatchObject({
      who: 'Priya',
      client: 'Ember Foods',
      change: 'Submitted for review → Rework required',
      due: '14 Oct 2026',
    });
    expect(values(rows).when).toMatch(/IST$/);
  });

  it('leaves out rows with nothing to say', () => {
    const rows = notificationDetailRows(n({ companyName: '', detail: undefined }));
    expect(rows.map((r) => r.key)).toEqual(['when']);
  });
});

describe('notificationDetailRows: sent', () => {
  it('shows to whom, subject and status from the stored list', () => {
    const rows = notificationDetailRows(n({ kind: 'email.sent', title: 'Your name is approved', body: 'To a@x.in', recipients: ['a@x.in', 'b@x.in'], itemId: 'pre-5' }));
    expect(rows.slice(0, 3)).toEqual([
      { key: 'to', label: 'To', value: 'a@x.in, b@x.in' },
      { key: 'subject', label: 'Subject', value: 'Your name is approved' },
      { key: 'status', label: 'Status', value: 'Sent', tone: 'ok' },
    ]);
    expect(values(rows).step).toBe(getItem('pre-5')!.title);
  });

  it('reads an old row’s body for the address and the reason', () => {
    const skipped = notificationDetailRows(n({ kind: 'email.skipped', title: 'Reminder', body: 'Not sent to c@x.in — email is off.' }));
    expect(values(skipped)).toMatchObject({ to: 'c@x.in', status: 'Skipped', reason: 'email is off' });
    expect(skipped.find((r) => r.key === 'status')?.tone).toBe('warn');
    const failed = notificationDetailRows(n({ kind: 'email.failed', title: 'Reminder', body: 'Failed for d@x.in — bounced' }));
    expect(values(failed)).toMatchObject({ to: 'd@x.in', status: 'Failed', reason: 'bounced' });
    expect(sentNotificationRecipients({ body: 'To e@x.in' })).toBe('e@x.in');
  });
});

describe('notificationHeadline and notificationOpenLabel', () => {
  it('drops a message that repeats the title', () => {
    expect(notificationHeadline({ title: 'Approved', body: 'Approved' })).toEqual({ title: 'Approved', message: null });
    expect(notificationHeadline({ title: 'Approved', body: 'Q3' })).toEqual({ title: 'Approved', message: 'Q3' });
  });

  it('names the one action', () => {
    expect(notificationOpenLabel({ href: '/api/files/1' }, '/api/files/1')).toBe('Download');
    expect(notificationOpenLabel({ itemId: 'pre-5', href: '' }, '/app/client/incorporation')).toBe('Open step');
    expect(notificationOpenLabel({ href: '/app/admin/approvals' }, '/app/admin/approvals')).toBe('Open');
    expect(notificationOpenLabel({ href: '' }, null)).toBeNull();
  });
});
