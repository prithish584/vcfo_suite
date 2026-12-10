import { describe, expect, it } from 'vitest';
import { agentMayExecute, needsApproval } from '../types';
import { inviteUserAction } from './invite';

/**
 * Adding a staff account is a card (T2): the Ask agent may prepare it when a new project names a
 * lead or manager with no account, and nothing is created until a firm admin accepts the card.
 */
describe('users.invite tier', () => {
  it('is a T2 card the agent may prepare and a person must accept', () => {
    expect(inviteUserAction.tier).toBe('T2');
    expect(agentMayExecute(inviteUserAction.tier)).toBe(true);
    expect(needsApproval(inviteUserAction.tier)).toBe(true);
  });

  it('is only for firm admins', () => {
    expect(inviteUserAction.roles).toEqual(['super_admin', 'admin']);
  });
});
