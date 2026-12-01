import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConnectPrompt } from '../ConnectPrompt';
import { connectHintFrom } from '@/lib/connections/connect-hint';

/** The chat's Connect button (fix_plan 4.4). */
describe('ConnectPrompt', () => {
  it('says the connector is off and links to Settings > Connections for the role', () => {
    render(<ConnectPrompt connector="zoho" userRole="intern" />);
    expect(screen.getByText('Zoho is not connected.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Connect' }).getAttribute('href')).toBe('/app/lead/settings?tab=connections');
  });

  it('opens the super admin Profile tab with the Connections section', () => {
    render(<ConnectPrompt connector="microsoft365" userRole="super_admin" />);
    expect(screen.getByText('Microsoft 365 is not connected.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Connect' }).getAttribute('href')).toBe('/app/super/settings?tab=profile&section=connections');
  });
});

describe('connectHintFrom', () => {
  it('takes the last tool result that asked for a connection', () => {
    expect(
      connectHintFrom([
        { result: { error: 'not_connected', connect: 'microsoft365' } },
        { result: { rows: [] } },
        { result: { error: 'needs_reconnect', connect: 'zoho' } },
      ]),
    ).toEqual({ connector: 'zoho' });
  });

  it('ignores results with no error, an unknown connector or no connect field', () => {
    expect(connectHintFrom([{ result: { connect: 'zoho' } }, { result: { error: 'x', connect: 'dropbox' } }, { result: { error: 'no_match' } }, { result: 'text' }])).toBeUndefined();
  });
});
