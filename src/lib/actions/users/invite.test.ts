import { describe, expect, it } from 'vitest';
import { agentMayExecute } from '../types';
import { inviteUserAction } from './invite';

/**
 * Creating a staff account gives a person a role, and role changes are T4 (types.ts): the Ask
 * agent never executes them. A firm admin adds people on the Firm people page instead.
 */
describe('users.invite tier', () => {
  it('is T4, so the agent never registers or executes it', () => {
    expect(inviteUserAction.tier).toBe('T4');
    expect(agentMayExecute(inviteUserAction.tier)).toBe(false);
  });
});
