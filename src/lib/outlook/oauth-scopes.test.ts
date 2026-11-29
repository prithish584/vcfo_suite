import { describe, expect, it } from 'vitest';
import { grantedScopes, hasFileScope } from './oauth';

describe('Graph scopes', () => {
  it('reads the scope names Microsoft granted, without the Graph prefix', () => {
    expect(grantedScopes('https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/Files.Read.All User.Read')).toEqual(['Mail.Send', 'Files.Read.All', 'User.Read']);
    expect(grantedScopes(null)).toEqual([]);
  });

  it('knows a connection made before SharePoint reading cannot read files', () => {
    expect(hasFileScope(null)).toBe(false);
    expect(hasFileScope('Mail.Send User.Read Calendars.ReadWrite')).toBe(false);
    expect(hasFileScope('https://graph.microsoft.com/Files.Read.All Mail.Send')).toBe(true);
  });
});

describe('mail and calendar read scopes', () => {
  it('reads Mail.Read and Calendars.Read, and counts Calendars.ReadWrite as calendar reading', async () => {
    const { hasMailReadScope, hasCalendarReadScope } = await import('./oauth');
    expect(hasMailReadScope(null)).toBe(false);
    expect(hasMailReadScope('Mail.Send User.Read Calendars.ReadWrite')).toBe(false);
    expect(hasMailReadScope('https://graph.microsoft.com/Mail.Read Mail.Send')).toBe(true);
    expect(hasCalendarReadScope('Mail.Send Calendars.ReadWrite')).toBe(true);
    expect(hasCalendarReadScope('https://graph.microsoft.com/Calendars.Read')).toBe(true);
    expect(hasCalendarReadScope('Mail.Send User.Read')).toBe(false);
  });

  it('asks for the read scopes on connect only when OUTLOOK_MAIL_READ_ENABLED is true', async () => {
    const { authorizeUrl } = await import('./oauth');
    const scopeOf = () => new URL(authorizeUrl('s')).searchParams.get('scope') ?? '';
    const before = process.env.OUTLOOK_MAIL_READ_ENABLED;
    try {
      delete process.env.OUTLOOK_MAIL_READ_ENABLED;
      expect(scopeOf()).not.toContain('Mail.Read');
      process.env.OUTLOOK_MAIL_READ_ENABLED = 'true';
      expect(scopeOf()).toContain('Mail.Read');
      expect(scopeOf()).toContain('Calendars.Read');
      expect(scopeOf()).toContain('Mail.Send');
    } finally {
      if (before === undefined) delete process.env.OUTLOOK_MAIL_READ_ENABLED;
      else process.env.OUTLOOK_MAIL_READ_ENABLED = before;
    }
  });
});
