import { describe, expect, it } from 'vitest';
import { buildMisEmail, MIS_EMAIL_IMAGE_CID, misEmailLinks, misEmailSubject, misGreetingName, misHeadline } from './email';
import type { MisSnapshot } from './model';
import { DEFAULT_VIEWS } from './views';

/** The monthly email (Concept C, dashboard snapshot): live text around one picture of the dashboard. */

const snap = {
  orgName: 'Demo Northwind <Advisory>',
  month: '2026-11',
  statement: { revenue: 5288344, ebitda: 3149807, ebitdaPct: 0.5956, cashClosing: 21838225, lines: [] },
  kpis: {
    revenue: 5288344,
    ebitda: 3149807,
    ebitdaPct: 0.5956,
    pat: 2339307,
    cashClosing: 21838225,
    previous: { revenue: 5090849, ebitda: 2983199, ebitdaPct: 0.5859, pat: 2211978, cashClosing: 18670398 },
  },
  salary: {
    employees: 40,
    gross: 21000000,
    hours: 6000,
    billableHours: 4500,
    unallocated: 300000,
    byLine: {},
    customers: [{ customer: 'Client A', kind: 'customer', hours: 1240, cost: 1420000, byLine: {} }],
  },
  notes: [
    { category: 'cash', flag: 'info', text: 'Collections were on time.' },
    { category: 'customers', flag: 'needs_decision', text: 'Umbrella hours are rising <fast>; propose a scope review.' },
    { category: 'margin', flag: 'info', text: 'Consulting margin held steady.' },
  ],
} as unknown as MisSnapshot;
const links = misEmailLinks('tok_123456789012345678', DEFAULT_VIEWS, { org: 'bar' }, 'https://app.example');

describe('misEmailSubject', () => {
  it('names the firm, the month and the EBITDA', () => {
    expect(misEmailSubject(snap)).toBe('Demo Northwind <Advisory> | MIS November 2026 | EBITDA ₹31,49,807');
  });
});

describe('misHeadline', () => {
  it('gives the exact EBITDA, its margin, the change on the month before and the closing cash', () => {
    expect(misHeadline(snap)).toBe('EBITDA ₹31,49,807 at a 59.56% margin, up 5.6% on October; cash and bank closed at ₹2,18,38,225.');
  });

  it('says down for a fall, names December before a January, and leaves the comparison out without an earlier month', () => {
    const fall = { ...snap, month: '2027-01', kpis: { ...snap.kpis, previous: { ...snap.kpis.previous!, ebitda: 3500000 } } };
    expect(misHeadline(fall)).toContain(', down 10.0% on December;');
    expect(misHeadline({ ...snap, kpis: { ...snap.kpis, previous: null } })).toBe('EBITDA ₹31,49,807 at a 59.56% margin; cash and bank closed at ₹2,18,38,225.');
    expect(misHeadline({ ...snap, kpis: { ...snap.kpis, previous: { ...snap.kpis.previous!, ebitda: 0 } } })).not.toContain(' on October');
  });
});

describe('misGreetingName and misEmailLinks', () => {
  it('greets one named person by first name and anyone else as all', () => {
    expect(misGreetingName([{ name: 'Sandeep Rao' }])).toBe('Sandeep');
    expect(misGreetingName([{ name: '' }])).toBeNull();
    expect(misGreetingName([{ name: 'a@b.example' }])).toBeNull();
    expect(misGreetingName([{ name: 'A' }, { name: 'B' }])).toBeNull();
  });

  it('builds the share page and the public downloads on the given address, in the sender’s views', () => {
    expect(links.page).toBe('https://app.example/mis/s/tok_123456789012345678');
    expect(links.pdf).toBe('https://app.example/api/public/mis/tok_123456789012345678/export?kind=pdf&views=org%3Acomposition%2Cclients%3Acost%2Clines%3Arevenue&charts=org%3Abar');
    expect(links.excel).toContain('/export?kind=report&views=');
  });
});

describe('buildMisEmail', () => {
  const e = buildMisEmail(snap, { senderName: 'Farhath', greetingName: 'Sandeep', message: 'November is below.\n\nCall me with questions.', links, imageSrc: `cid:${MIS_EMAIL_IMAGE_CID}` });

  it('has the logos, the month, the client, the greeting, the message and the headline as live text', () => {
    expect(e.html).toContain('alt="SBC"');
    expect(e.html).toContain('alt="VCFO Suite"');
    expect(e.html).toContain('/client-portal/vcfo-logo-on-white.png');
    expect(e.html).toContain('Monthly MIS &nbsp;&middot;&nbsp; November 2026');
    expect(e.html).toContain('Demo Northwind &lt;Advisory&gt;</h1>');
    expect(e.html).toContain('Dear Sandeep,');
    expect(e.html).toContain('November is below.');
    expect(e.html).toContain('Call me with questions.');
    expect(e.html).toContain('EBITDA ₹31,49,807 at a 59.56% margin, up 5.6% on October; cash and bank closed at ₹2,18,38,225.');
    expect(e.html).not.toContain('<script');
  });

  it('shows the picture once, by its content id, linked to the interactive page, with the three buttons', () => {
    expect(e.html.match(/src="cid:mis-dashboard"/g)).toHaveLength(1);
    expect(e.html).toContain('alt="Monthly MIS Dashboard, Demo Northwind &lt;Advisory&gt;, November 2026"');
    expect(e.html.split(`href="${links.page}"`).length - 1).toBe(2);
    expect(e.html).toContain('Open interactive MIS &rsaquo;</a>');
    expect(e.html).toContain(`href="${links.pdf.replaceAll('&', '&amp;')}"`);
    expect(e.html).toContain(`href="${links.excel.replaceAll('&', '&amp;')}"`);
  });

  it('puts the decisions in their own block before the other notes, escaped, and signs off', () => {
    const decision = e.html.indexOf('Needs your decision');
    expect(decision).toBeGreaterThan(0);
    expect(e.html).toContain('Umbrella hours are rising &lt;fast&gt;; propose a scope review.');
    expect(decision).toBeLessThan(e.html.indexOf('CFO notes'));
    expect(e.html.indexOf('CFO notes')).toBeLessThan(e.html.indexOf('Collections were on time.'));
    expect(e.html).toContain('Consulting margin held steady.');
    expect(e.html.indexOf('Regards,')).toBeLessThan(e.html.indexOf('Farhath</p>'));
    expect(e.html).toContain('Prepared with VCFO Suite by SBC.');
    expect(e.text).toContain('NEEDS YOUR DECISION\n- Umbrella hours are rising <fast>; propose a scope review.');
    expect(e.text).toContain('Cash: Collections were on time.');
    expect(e.text).toContain(`Open the interactive MIS: ${links.page}`);
  });

  it('never carries salary figures or a person’s pay', () => {
    for (const body of [e.html, e.text]) {
      expect(body).not.toContain('2,10,00,000');
      expect(body).not.toContain('14,20,000');
      expect(body).not.toMatch(/salar/i);
    }
  });

  it('still reads without the picture, the links, the notes or a named person', () => {
    const bare = buildMisEmail({ ...snap, notes: [] }, { senderName: 'Farhath' });
    expect(bare.html).toContain('Dear all,');
    expect(bare.html).not.toContain('<img src="cid:');
    expect(bare.html).not.toContain('Open interactive MIS');
    expect(bare.html).not.toContain('Needs your decision');
    expect(bare.html).not.toContain('CFO notes');
    expect(bare.html).toContain('EBITDA ₹31,49,807');
    expect(bare.html).toContain('Prepared with VCFO Suite by SBC.');
  });
});
