import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/site-url', () => ({ siteUrl: () => 'https://app.example/' }));
const { buildMorningDigestEmail, MORNING_DIGEST_LIMIT } = await import('@/lib/digest/morning-digest-email');

/** Q10: the 9 AM digest lists what quiet hours held overnight. */
describe('buildMorningDigestEmail', () => {
  it('sends nothing when nothing was held', () => {
    expect(buildMorningDigestEmail([])).toBeNull();
  });

  it('lists each held notice with its India time', () => {
    const copy = buildMorningDigestEmail([
      { title: 'Acme: GSTR-3B submitted for review', summary: 'Meera submitted it', heldAt: '2026-12-12T16:00:00Z', channel: 'email' },
      { title: 'Reminder: documents for Acme', heldAt: '2026-12-12T20:30:00Z', channel: 'whatsapp' },
    ])!;
    expect(copy.subject).toBe('Overnight updates: 2 updates');
    expect(copy.text).toContain('- Acme: GSTR-3B submitted for review · Meera submitted it · 9:30 PM');
    expect(copy.text).toContain('- Reminder: documents for Acme · 2:00 AM');
    expect(copy.text).toContain('https://app.example/');
    expect(copy.html).toContain('Morning digest');
    expect(copy.html).toContain('Acme: GSTR-3B submitted for review');
  });

  it('says "update" for one', () => {
    expect(buildMorningDigestEmail([{ title: 'One', heldAt: '2026-12-12T16:00:00Z', channel: 'email' }])!.subject).toBe('Overnight updates: 1 update');
  });

  it('escapes what it shows', () => {
    const copy = buildMorningDigestEmail([{ title: '<b>x</b>', heldAt: '2026-12-12T16:00:00Z', channel: 'email' }])!;
    expect(copy.html).not.toContain('<b>x</b>');
    expect(copy.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('shows the first lines and counts the rest', () => {
    const items = Array.from({ length: MORNING_DIGEST_LIMIT + 4 }, (_, i) => ({ title: `Item ${i + 1}`, heldAt: '2026-12-12T16:00:00Z', channel: 'email' as const }));
    const copy = buildMorningDigestEmail(items)!;
    expect(copy.subject).toBe(`Overnight updates: ${MORNING_DIGEST_LIMIT + 4} updates`);
    expect(copy.text).toContain(`Item ${MORNING_DIGEST_LIMIT}`);
    expect(copy.text).not.toContain(`Item ${MORNING_DIGEST_LIMIT + 1} `);
    expect(copy.text).toContain('- and 4 more');
  });
});
