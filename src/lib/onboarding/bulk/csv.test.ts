import { describe, expect, it } from 'vitest';
import { columnForHeader, onboardingCsvTemplate, readOnboardingCsv } from './csv';

describe('columnForHeader', () => {
  it('reads the template names and common spellings, without case or punctuation', () => {
    expect(columnForHeader('Client email')).toBe('clientEmail');
    expect(columnForHeader('E-mail ID')).toBe('clientEmail');
    expect(columnForHeader('Date of Incorporation')).toBe('incorporationDate');
    expect(columnForHeader('TRACK FROM')).toBe('trackFrom');
    expect(columnForHeader('Project Lead')).toBe('lead');
    expect(columnForHeader('SharePoint folder')).toBe('folder');
    expect(columnForHeader('Start point')).toBe('startPhase');
    expect(columnForHeader('Notes')).toBeNull();
  });
});

describe('readOnboardingCsv', () => {
  it('matches columns by header name, in any order, and ignores unknown columns', () => {
    const csv = [
      'Manager,Lead,Notes,Company,Client email,Start phase,Folder,Track from,Incorporation date,CIN',
      'm@sbcllp.in,l@sbcllp.in,hello,Acme Pvt Ltd,name+acme@sbcllp.in,Compliances,Acme,Apr 2026,01-04-2020,',
    ].join('\n');
    const read = readOnboardingCsv(csv);
    expect(read.headerMode).toBe('names');
    expect(read.missing).toEqual([]);
    expect(read.ignored).toEqual(['Notes']);
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]!.rowNumber).toBe(2);
    expect(read.rows[0]!.values).toMatchObject({
      folder: 'Acme',
      company: 'Acme Pvt Ltd',
      clientEmail: 'name+acme@sbcllp.in',
      startPhase: 'Compliances',
      trackFrom: 'Apr 2026',
      incorporationDate: '01-04-2020',
      lead: 'l@sbcllp.in',
      manager: 'm@sbcllp.in',
      cin: '',
      parentCompany: '',
    });
  });

  it('reports required columns the header row leaves out', () => {
    const read = readOnboardingCsv('Folder,Company,Start phase\nAcme,Acme,Compliances\n');
    expect(read.headerMode).toBe('names');
    expect(read.missing).toEqual(['clientEmail', 'lead', 'manager']);
  });

  it('reads a file with no header row in the template order, first line included', () => {
    const csv = 'Acme,Acme Pvt Ltd,name+acme@sbcllp.in,Registrations,Apr 2026,01-04-2020,,l@sbcllp.in,m@sbcllp.in\n';
    const read = readOnboardingCsv(csv);
    expect(read.headerMode).toBe('positions');
    expect(read.missing).toEqual([]);
    expect(read.rows[0]).toEqual({
      rowNumber: 1,
      values: {
        folder: 'Acme',
        company: 'Acme Pvt Ltd',
        clientEmail: 'name+acme@sbcllp.in',
        startPhase: 'Registrations',
        trackFrom: 'Apr 2026',
        incorporationDate: '01-04-2020',
        cin: '',
        lead: 'l@sbcllp.in',
        manager: 'm@sbcllp.in',
        parentCompany: '',
        registeredAddress: '',
      },
    });
  });

  it('keeps quoted commas and line breaks inside one cell, trims cells and skips blank lines', () => {
    const csv = 'Company,Client email,Start phase,Lead,Manager,Registered address\r\n\r\n"Acme, India",  a@sbcllp.in ,Compliances,L,M,"1 Main Road,\nHyderabad"\r\n';
    const read = readOnboardingCsv(csv);
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]!.values.company).toBe('Acme, India');
    expect(read.rows[0]!.values.clientEmail).toBe('a@sbcllp.in');
    expect(read.rows[0]!.values.registeredAddress).toBe('1 Main Road,\nHyderabad');
  });

  it('takes the first of two columns with the same meaning and lists the second as ignored', () => {
    const read = readOnboardingCsv('Company,Client email,Email,Start phase,Lead,Manager\nAcme,a@sbcllp.in,b@sbcllp.in,Compliances,L,M\n');
    expect(read.rows[0]!.values.clientEmail).toBe('a@sbcllp.in');
    expect(read.ignored).toEqual(['Email']);
  });

  it('reads an empty file as one with every required column missing', () => {
    expect(readOnboardingCsv('')).toMatchObject({ rows: [], missing: ['company', 'clientEmail', 'startPhase', 'lead', 'manager'] });
  });

  it('strips a UTF-8 byte order mark, as Excel writes one', () => {
    const read = readOnboardingCsv('﻿Company,Client email,Start phase,Lead,Manager\nAcme,a@sbcllp.in,Compliances,L,M\n');
    expect(read.headerMode).toBe('names');
    expect(read.rows[0]!.values.company).toBe('Acme');
  });
});

describe('onboardingCsvTemplate', () => {
  it('reads back as the nine template columns with one example row', () => {
    const read = readOnboardingCsv(onboardingCsvTemplate());
    expect(read.headerMode).toBe('names');
    expect(read.missing).toEqual([]);
    expect(read.ignored).toEqual([]);
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]!.values.clientEmail).toMatch(/@sbcllp\.in$/);
  });
});

describe('onboardingCsvTemplate file format', () => {
  it('starts with a BOM and CRLF lines, and still reads back by header name', () => {
    const text = onboardingCsvTemplate();
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text.trimEnd().split('\r\n')).toHaveLength(2);
    expect(readOnboardingCsv(text).headerMode).toBe('names');
  });
});

describe('onboarding CSV guard apostrophe', () => {
  it('reads an old guarded file back without the apostrophe', () => {
    const read = readOnboardingCsv("Folder,Company,Registered address\r\nF1,Acme,'- Plot 4\r\n");
    expect(read.rows[0]?.values.registeredAddress).toBe('- Plot 4');
  });

  it('writes the template without a guard apostrophe', () => {
    expect(onboardingCsvTemplate()).not.toContain("'");
  });
});
