import { describe, expect, it } from 'vitest';
import { canDelegateTo, isLeaveActive, isLeaveCurrentOrUpcoming, leaveInputProblem, leaveRangeLabel, MAX_LEAVE_DAYS } from './leave';

describe('delegate on leave (Q6) rules', () => {
  const leave = { startsOn: '2026-12-14', endsOn: '2026-12-18' };

  it('is on from the first day to the last, both included, and off after', () => {
    expect(isLeaveActive(leave, '2026-12-13')).toBe(false);
    expect(isLeaveActive(leave, '2026-12-14')).toBe(true);
    expect(isLeaveActive(leave, '2026-12-18')).toBe(true);
    expect(isLeaveActive(leave, '2026-12-19')).toBe(false);
    expect(isLeaveActive({ ...leave, cancelledAt: new Date() }, '2026-12-15')).toBe(false);
    expect(isLeaveCurrentOrUpcoming(leave, '2026-12-01')).toBe(true);
    expect(isLeaveCurrentOrUpcoming(leave, '2026-12-19')).toBe(false);
  });

  it('only lets someone at the same level cover', () => {
    expect(canDelegateTo('manager', 'manager')).toBe(true);
    expect(canDelegateTo('intern', 'intern')).toBe(true);
    expect(canDelegateTo('admin', 'super_admin')).toBe(true);
    expect(canDelegateTo('manager', 'admin')).toBe(false);
    expect(canDelegateTo('manager', 'intern')).toBe(false);
    expect(canDelegateTo('manager', 'client')).toBe(false);
    expect(canDelegateTo('client', 'client')).toBe(false);
  });

  it('explains the first problem with the input', () => {
    const ok = { startsOn: '2026-12-14', endsOn: '2026-12-18', profileId: 'a', delegateId: 'b' };
    expect(leaveInputProblem(ok, '2026-12-12')).toBeNull();
    expect(leaveInputProblem({ ...ok, startsOn: '' }, '2026-12-12')).toMatch(/first and a last day/);
    expect(leaveInputProblem({ ...ok, endsOn: '2026-12-10' }, '2026-12-12')).toMatch(/on or after/);
    expect(leaveInputProblem({ ...ok, startsOn: '2026-12-01', endsOn: '2026-12-05' }, '2026-12-12')).toMatch(/past/);
    expect(leaveInputProblem({ ...ok, endsOn: '2027-06-01' }, '2026-12-12')).toContain(String(MAX_LEAVE_DAYS));
    expect(leaveInputProblem({ ...ok, delegateId: '' }, '2026-12-12')).toMatch(/Pick a delegate/);
    expect(leaveInputProblem({ ...ok, delegateId: 'a' }, '2026-12-12')).toMatch(/someone else/);
  });

  it('labels the range', () => {
    expect(leaveRangeLabel('2026-12-14', '2026-12-18')).toBe('14 Dec to 18 Dec 2026');
    expect(leaveRangeLabel('2026-12-14', '2026-12-14')).toBe('14 Dec 2026');
  });
});
