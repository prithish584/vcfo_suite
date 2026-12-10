import { describe, expect, it } from 'vitest';
import { buildMisEmail, misEmailLinks, misEmailSubject, misEmailTitle, misHeadline } from './email';
import type { MisSnapshot } from './model';

/** The monthly email (design B, navy hero): header, tiles, up to two decisions, buttons, and the sender's edits. */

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
// The sender chose views other than the defaults (the three cost views), so the links must carry them.
const links = misEmailLinks('tok_123456789012345678', { org: 'composition', clients: 'cost', lines: 'revenue' }, { org: 'bar' }, 'https://app.example');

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
    expect(misHeadline({ ...snap, kpis: { ...snap.kpis, ebitda: -1000, ebitdaPct: -0.2984, previous: null } })).toBe('EBITDA −₹1,000 at a −29.84% margin; cash and bank closed at ₹2,18,38,225.');
  });
});

describe('misEmailLinks', () => {
  it('builds the share page and the public downloads on the given address, in the sender’s views', () => {
    expect(links.page).toBe('https://app.example/mis/s/tok_123456789012345678');
    expect(links.pdf).toBe('https://app.example/api/public/mis/tok_123456789012345678/export?kind=pdf&views=org%3Acomposition%2Cclients%3Acost%2Clines%3Arevenue&charts=org%3Abar');
    expect(links.excel).toContain('/export?kind=report&views=');
  });
});

/** A month in the red with three decision notes, for the tiles' colours and the two-note limit. */
const loss = {
  ...snap,
  kpis: { ...snap.kpis, revenue: 53580754, ebitda: -15989117, ebitdaPct: -0.2984, pat: -7595469 },
  notes: [
    { category: 'margin', flag: 'needs_decision', text: 'Markup on wages fell; review the pass-through rate.' },
    { category: 'cash', flag: 'info', text: 'Collections were on time.' },
    { category: 'customers', flag: 'needs_decision', text: 'One client is past its credit limit.' },
    { category: 'other', flag: 'needs_decision', text: 'A third decision that stays in the full MIS.' },
  ],
} as unknown as MisSnapshot;

const tileAmounts = (html: string) => [...html.matchAll(/<p class="(sp-ink|sp-word-bad)"[^>]*white-space:nowrap;color:(#[0-9a-f]{6});">([^<]+)<\/p>/g)].map((m) => ({ cls: m[1], colour: m[2], text: m[3] }));

describe('buildMisEmail', () => {
  const e = buildMisEmail(snap, { message: 'November is below.\n\nCall me with questions.', links });

  it('keeps the subject, and has the VCFO logo on a navy header, the client, the headline and the message as live text', () => {
    expect(e.subject).toBe(misEmailSubject(snap));
    expect(misEmailTitle(snap)).toBe('November 2026 MIS · Demo Northwind <Advisory>');
    expect(e.html).toContain('alt="VCFO Suite"');
    expect(e.html).toContain('/vcfo-logo-email-dark.png');
    expect(e.html).not.toContain('sbc-logo');
    expect(e.html).toContain('bgcolor="#0a2540"');
    expect(e.html).toContain('>Nov 2026 MIS</span>');
    expect(e.html).toContain('<title>November 2026 MIS · Demo Northwind &lt;Advisory&gt;</title>');
    expect(e.html).toContain('Demo Northwind &lt;Advisory&gt;</h1>');
    expect(e.html).toContain('EBITDA ₹31,49,807 at a 59.56% margin, up 5.6% on October; cash and bank closed at ₹2,18,38,225.');
    expect(e.html).toContain('November is below.');
    expect(e.html).toContain('Call me with questions.');
    expect(e.html).not.toContain('Dear ');
    expect(e.html).not.toContain('<script');
  });

  it('shows Revenue, EBITDA and PAT as three tiles with exact amounts, and stacks them on a phone', () => {
    for (const label of ['>Revenue<', '>EBITDA<', '>PAT<']) expect(e.html).toContain(label);
    expect(tileAmounts(e.html).map((t) => t.text)).toEqual(['₹52,88,344', '₹31,49,807', '₹23,39,307']);
    expect(e.html.match(/class="mis-tile"/g)).toHaveLength(3);
    expect(e.html).toContain('@media screen and (max-width:520px){.mis-tile{display:block !important;width:100% !important;');
  });

  it('draws negative amounts in red with a true minus sign', () => {
    const tiles = tileAmounts(buildMisEmail(loss, { links }).html);
    expect(tiles.map((t) => t.text)).toEqual(['₹5,35,80,754', '−₹1,59,89,117', '−₹75,95,469']);
    expect(tiles.map((t) => t.cls)).toEqual(['sp-ink', 'sp-word-bad', 'sp-word-bad']);
    expect(tiles[1].colour).not.toBe(tiles[0].colour);
  });

  it('has no picture in the body: no inline image, no data URI, no content id', () => {
    for (const html of [e.html, buildMisEmail(loss, { links }).html]) {
      expect(html.match(/<img /g)).toHaveLength(1); // the VCFO logo
      expect(html).not.toContain('cid:');
      expect(html).not.toContain('data:image');
    }
  });

  it('shows at most two decision notes, escaped, in orange-edged blocks, and leaves the other notes out', () => {
    expect(e.html).toContain('Needs your decision');
    expect(e.html).toContain('Umbrella hours are rising &lt;fast&gt;; propose a scope review.');
    expect(e.html).not.toContain('Collections were on time.');
    expect(e.html).not.toContain('Consulting margin held steady.');
    const l = buildMisEmail(loss, { links });
    expect(l.html.match(/border-left:3px solid/g)).toHaveLength(2);
    expect(l.html).toContain('Markup on wages fell; review the pass-through rate.');
    expect(l.html).toContain('One client is past its credit limit.');
    expect(l.html).not.toContain('A third decision that stays in the full MIS.');
    expect(l.html).toContain('One more note that needs a decision is in the full MIS.');
    expect(buildMisEmail({ ...snap, notes: [] }, { links }).html).not.toContain('Needs your decision');
  });

  it('has the three buttons on the month’s links, after the decisions, and the footer line', () => {
    expect(e.html).toContain('>Open the full MIS</a>');
    expect(e.html).toContain(`href="${links.page}"`);
    expect(e.html).toContain(`href="${links.pdf.replaceAll('&', '&amp;')}"`);
    expect(e.html).toContain(`href="${links.excel.replaceAll('&', '&amp;')}"`);
    expect(e.html).toMatch(/>PDF<\/a>/);
    expect(e.html).toMatch(/>Excel<\/a>/);
    expect(e.html.indexOf('Needs your decision')).toBeLessThan(e.html.indexOf('Open the full MIS'));
    expect(e.html).toContain('Sent by the MIS team via VCFO Suite. Figures are exact and match the attached files.');
    expect(buildMisEmail(snap, { links, attached: false }).html).toContain('Figures are exact and match the PDF and Excel downloads.');
  });

  it('has a text part in the same order with the same figures', () => {
    const l = buildMisEmail(loss, { message: 'A short note.', links });
    expect(l.text).toBe(
      [
        'November 2026 MIS · Demo Northwind <Advisory>',
        '',
        misHeadline(loss),
        '',
        'A short note.',
        '',
        'Revenue: ₹5,35,80,754 (▲ 952.5% on Oct)',
        'EBITDA: −₹1,59,89,117 (▼ 636.0% on Oct)',
        'PAT: −₹75,95,469 (▼ 443.4% on Oct)',
        '',
        'NEEDS YOUR DECISION',
        '- Markup on wages fell; review the pass-through rate.',
        '- One client is past its credit limit.',
        'One more note that needs a decision is in the full MIS.',
        '',
        `Open the full MIS: ${links.page}`,
        `PDF: ${links.pdf}`,
        `Excel: ${links.excel}`,
        '',
        'Sent by the MIS team via VCFO Suite. Figures are exact and match the attached files.',
      ].join('\n'),
    );
    for (const figure of ['₹5,35,80,754', '−₹1,59,89,117', '−₹75,95,469']) expect(l.html).toContain(figure);
  });

  it('never carries salary figures or a person’s pay', () => {
    for (const body of [e.html, e.text]) {
      expect(body).not.toContain('2,10,00,000');
      expect(body).not.toContain('14,20,000');
      expect(body).not.toMatch(/salar/i);
    }
  });

  it('still reads without the links, the notes or a message', () => {
    const bare = buildMisEmail({ ...snap, notes: [] });
    expect(bare.html).not.toContain('Open the full MIS');
    expect(bare.html).not.toContain('Needs your decision');
    expect(bare.html).toContain('EBITDA ₹31,49,807');
    expect(tileAmounts(bare.html)).toHaveLength(3);
    expect(bare.text).not.toContain('Open the full MIS');
  });
});

describe('buildMisEmail with the sender’s edits (owner, 10 Dec 2026)', () => {
  it('shows each tile’s change on last month, and hides it when asked', () => {
    expect(e().html).toContain('▲ 3.9% on Oct');
    expect(e().html).toContain('▲ 5.6% on Oct');
    expect(e({ showChange: false }).html).not.toContain('on Oct</p>');
    expect(buildMisEmail({ ...snap, kpis: { ...snap.kpis, previous: null } }, { links }).html).not.toContain(' on Oct');
  });

  it('puts the greeting above the message and the sign-off under the buttons, escaped', () => {
    const html = e({ greeting: 'Dear <Northwind> team,', signOff: 'Regards,\nPriya' }, 'The month in short.').html;
    expect(html).toContain('Dear &lt;Northwind&gt; team,');
    expect(html).toContain('Regards,<br />Priya');
    expect(html.indexOf('Dear &lt;Northwind&gt;')).toBeLessThan(html.indexOf('The month in short.'));
    expect(html.indexOf('Open the full MIS')).toBeLessThan(html.indexOf('Regards,'));
    expect(e({ greeting: 'Dear team,', signOff: 'Regards,\nPriya' }).text.startsWith('Dear team,\n\nNovember 2026 MIS')).toBe(true);
  });

  it('shows the chosen figures in the standard order of the list given, with the margin in points', () => {
    const html = e({ figures: ['ebitdaPct', 'cash'] }).html;
    expect(tileAmounts(html).map((t) => t.text)).toEqual(['59.56%', '₹2,18,38,225']);
    expect(html).toContain('>EBITDA margin<');
    expect(html).toContain('▲ 0.97 pts on Oct');
    expect(html).toContain('▲ 17.0% on Oct');
    expect(html.match(/class="mis-tile" width="50%"/g)).toHaveLength(2);
  });

  it('can leave out the headline sentence', () => {
    expect(e({ showHeadline: false }).html).not.toContain('cash and bank closed at');
    expect(e({ showHeadline: false }).text).not.toContain('cash and bank closed at');
  });

  it('sends the decision notes the sender picked, in their wording, and counts the rest', () => {
    const l = buildMisEmail(loss, { links, edits: { decisions: [{ index: 2 }, { index: 0, text: 'Review the <pass-through> rate this week.' }, { index: 0 }, { index: 7 }] } });
    expect(l.html).toContain('A third decision that stays in the full MIS.');
    expect(l.html).toContain('Review the &lt;pass-through&gt; rate this week.');
    expect(l.html).not.toContain('Markup on wages fell');
    expect(l.html).not.toContain('One client is past its credit limit.');
    expect(l.html).toContain('One more note that needs a decision is in the full MIS.');
    expect(buildMisEmail(loss, { links, edits: { decisions: [] } }).html).not.toContain('Needs your decision');
  });

  it('leaves the client health line out when there is no client revenue', () => {
    expect(e({ showHealth: true }).html).not.toContain('Client health');
  });
});

function e(edits: Parameters<typeof buildMisEmail>[1]['edits'] = {}, message?: string) {
  return buildMisEmail(snap, { links, edits, message });
}
