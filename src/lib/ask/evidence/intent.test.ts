import { describe, expect, it } from 'vitest';
import { isFillRequest } from '@/lib/ask/fill/intent';
import { gstIntent } from '@/lib/ask/gst/intent';
import { companyText, evidenceIntent, evidenceRangeFrom, rangeLabel } from './intent';

/**
 * Which messages ask for the onboarding evidence crawl, and for which months. The first case is the
 * request production read as a paste on 13 Dec 2026.
 */

const NOW = new Date('2026-12-13T10:00:00Z');
const PRODUCTION = 'For WebPT India, fill the compliance filings from June to November 2026 from the Statutory Payments & Filings folder.';

describe('evidenceIntent', () => {
  it('takes the production request with its months', () => {
    expect(evidenceIntent(PRODUCTION, NOW)).toEqual({ from: '2026-06', to: '2026-11' });
  });

  it('takes other ways of asking for filings from the folder or SharePoint', () => {
    expect(evidenceIntent('Attach the GST challans and ARNs for Acme from SharePoint', NOW)).toEqual({ from: null, to: null });
    expect(evidenceIntent('update the filed dates for Kestrel for October 2026 from the evidence folder', NOW)).toEqual({ from: '2026-10', to: '2026-10' });
    expect(evidenceIntent('Please pull the proofs from statutory payments and filings for Acme, Jun-Nov 2026', NOW)).toEqual({ from: '2026-06', to: '2026-11' });
    expect(evidenceIntent('Fill the compliances for WebPT for FY 2026-27 from the Statutory Payments & Filings folder', NOW)).toEqual({ from: '2026-04', to: '2027-03' });
  });

  it('leaves questions, incorporation fills and other SharePoint reads to their own paths', () => {
    expect(evidenceIntent('Which filings are overdue for WebPT India?', NOW)).toBeNull();
    expect(evidenceIntent('What is in the Statutory Payments & Filings folder?', NOW)).toBeNull();
    expect(evidenceIntent('fill bonterra from sharepoint', NOW)).toBeNull();
    expect(evidenceIntent('Fetch the GST registration papers for Kestrel from SharePoint', NOW)).toBeNull();
    expect(evidenceIntent('Fill everything for Acme', NOW)).toBeNull();
    expect(evidenceIntent('Name: Asha Rao\nPAN: ABCDE1234F', NOW)).toBeNull();
  });

  it('is not the incorporation fill or GST registration, so the pipeline order does not matter for it', () => {
    expect(isFillRequest(PRODUCTION)).toBe(false);
    expect(gstIntent(PRODUCTION)).toBeNull();
  });
});

describe('evidenceRangeFrom', () => {
  it('reads ranges, single months and the year of either end', () => {
    expect(evidenceRangeFrom('from June 2026 to November 2026', NOW)).toEqual({ from: '2026-06', to: '2026-11' });
    expect(evidenceRangeFrom('Nov to Feb 2027', NOW)).toEqual({ from: '2026-11', to: '2027-02' });
    expect(evidenceRangeFrom('for September', NOW)).toEqual({ from: '2026-09', to: '2026-09' });
    expect(evidenceRangeFrom('every month', NOW)).toEqual({ from: null, to: null });
  });

  it('does not read "may" the verb as a month', () => {
    expect(evidenceRangeFrom('you may fill the filings from the folder', NOW)).toEqual({ from: null, to: null });
    expect(evidenceRangeFrom('from April to May 2026', NOW)).toEqual({ from: '2026-04', to: '2026-05' });
  });

  it('labels a range for people', () => {
    expect(rangeLabel({ from: '2026-06', to: '2026-11' })).toBe('Jun 2026 to Nov 2026');
    expect(rangeLabel({ from: '2026-10', to: '2026-10' })).toBe('Oct 2026');
    expect(rangeLabel({ from: null, to: null })).toBe('every month the folder holds');
  });
});

describe('companyText', () => {
  it('takes the months and the folder name out, so only the client is left to match', () => {
    expect(companyText(PRODUCTION)).toBe('for WebPT India, fill the compliance filings from to from the folder.');
    expect(companyText('For Zeta Industries, fill the filings from June to November 2026 from SharePoint')).toMatch(/^for Zeta Industries,/);
    expect(companyText('Fill FY 2026-27 filings for Acme')).toBe('Fill filings for Acme');
  });
});
