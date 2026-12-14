import { describe, expect, it } from 'vitest';
import { dueReminders, ESCALATE_AFTER_HOURS, hoursWaiting, REMIND_AFTER_HOURS, reminderKey, waitedLabel } from './reminders';

const NOW = new Date('2026-12-12T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const w = (stepId: string, h: number | null) => ({ engagementDbId: 'e-1', stepId, since: h === null ? null : hoursAgo(h) });

describe('approval reminders (Q5)', () => {
  it('uses named hours: remind at 24, escalate at 48', () => {
    expect(REMIND_AFTER_HOURS).toBe(24);
    expect(ESCALATE_AFTER_HOURS).toBe(48);
  });

  it('sends nothing before 24 hours', () => {
    expect(dueReminders([w('a', 0), w('b', 23)], NOW)).toEqual([]);
  });

  it('reminds at 24 hours and escalates at 48', () => {
    const due = dueReminders([w('a', 24), w('b', 47), w('c', 48)], NOW);
    expect(due.map((d) => `${d.stepId}:${d.kind}`)).toEqual(['a:remind', 'b:remind', 'c:remind', 'c:escalate']);
    expect(due.find((d) => d.stepId === 'c')?.hours).toBe(48);
  });

  it('skips rounds already sent, so a second run sends nothing', () => {
    const waiting = [w('a', 30), w('c', 50)];
    const first = dueReminders(waiting, NOW);
    expect(first).toHaveLength(3);
    const sent = new Set(first.map(reminderKey));
    expect(dueReminders(waiting, NOW, sent)).toEqual([]);
    // One hour later, still nothing new.
    expect(dueReminders(waiting, new Date(NOW.getTime() + 3_600_000), sent)).toEqual([]);
  });

  it('starts a fresh round when the step is asked again (new waiting-since stamp)', () => {
    const old = dueReminders([w('a', 30)], NOW);
    const sent = new Set(old.map(reminderKey));
    const again = dueReminders([w('a', 25)], NOW, sent);
    expect(again.map((d) => d.kind)).toEqual(['remind']);
  });

  it('only escalates when the 24-hour reminder already went', () => {
    const at30 = dueReminders([w('a', 30)], NOW);
    const sent = new Set(at30.map(reminderKey));
    const later = new Date(NOW.getTime() + 20 * 3_600_000);
    expect(dueReminders([w('a', 30)], later, sent).map((d) => d.kind)).toEqual(['escalate']);
  });

  it('ignores steps with no or unreadable stamps and duplicates in the input', () => {
    expect(dueReminders([w('a', null), { engagementDbId: 'e-1', stepId: 'b', since: 'not a date' }], NOW)).toEqual([]);
    expect(dueReminders([w('a', 30), w('a', 30)], NOW)).toHaveLength(1);
  });

  it('counts whole hours and words them plainly', () => {
    expect(hoursWaiting(hoursAgo(25.9), NOW)).toBe(25);
    expect(hoursWaiting(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toBe(0);
    expect(waitedLabel(1)).toBe('1 hour');
    expect(waitedLabel(26)).toBe('26 hours');
    expect(waitedLabel(50)).toBe('2 days');
  });
});
