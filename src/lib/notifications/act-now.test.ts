import { describe, expect, it } from 'vitest';

import { actNowReason, needsActionNow } from '@/lib/notifications/act-now';

/** Q8: WhatsApp goes only for a notice that needs the recipient to act now. */
describe('actNowReason', () => {
  it.each([
    ['lead_requested_review', 'approval_waiting'],
    ['client_fill_requested', 'approval_waiting'],
    ['step_awaiting_client_approval', 'approval_waiting'],
    ['task.submitted', 'approval_waiting'],
    ['review_rejected', 'sent_back'],
    ['client_change_requested', 'sent_back'],
    ['client_fill_declined', 'sent_back'],
    ['task.sent_back', 'sent_back'],
    ['compliance_overdue', 'due'],
    ['client_reminder', 'client_action'],
    ['welcome', 'client_action'],
    ['client_fill_approved', 'client_action'],
    ['request_created', 'client_action'],
    ['unlocked', 'client_action'],
  ])('%s is act now (%s)', (event, reason) => {
    expect(actNowReason({ event })).toBe(reason);
    expect(needsActionNow({ event })).toBe(true);
  });

  it.each(['coi_issued', 'document_delivered', 'step_completed', 'task.comment', 'phase_completed', 'review_approved', ''])(
    '%s is news, not act now',
    (event) => {
      expect(actNowReason({ event })).toBeNull();
      expect(needsActionNow({ event })).toBe(false);
    },
  );

  it('a due-date reminder is act now only on the day or after it', () => {
    for (const event of ['compliance_due_monthly', 'compliance_due_quarterly']) {
      expect(actNowReason({ event, daysToDue: 0 })).toBe('due');
      expect(actNowReason({ event, daysToDue: -2 })).toBe('due');
      expect(actNowReason({ event, daysToDue: 1 })).toBeNull();
      expect(actNowReason({ event, daysToDue: 7 })).toBeNull();
      expect(actNowReason({ event })).toBeNull();
      expect(actNowReason({ event, daysToDue: null })).toBeNull();
      expect(actNowReason({ event, daysToDue: Number.NaN })).toBeNull();
    }
  });

  it('an overdue notice is act now whatever the days', () => {
    expect(needsActionNow({ event: 'compliance_overdue', daysToDue: 3 })).toBe(true);
  });

  it('reads the event with spaces trimmed', () => {
    expect(actNowReason({ event: ' review_rejected ' })).toBe('sent_back');
  });
});
