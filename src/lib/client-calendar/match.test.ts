import { describe, expect, it } from 'vitest';

import { matchClient } from './match';

const client = { name: 'Acme Private Limited', cin: 'U72900KA2020PTC123456', pan: 'AABCA1234B' };

describe('matchClient', () => {
  it('matches by CIN first', () => {
    expect(matchClient(client, { cin: 'U72900KA2020PTC123456', pan: '', companyName: 'Anything' }).match).toBe('cin');
    expect(matchClient(client, { cin: 'U11111MH2019PTC000001', pan: 'AABCA1234B', companyName: 'Acme' }).match).toBe('mismatch');
  });

  it('falls back to PAN when the project has no CIN', () => {
    expect(matchClient(client, { cin: '', pan: 'AABCA1234B', companyName: '' }).match).toBe('pan');
  });

  it('falls back to the company name, without Private Limited', () => {
    expect(matchClient({ ...client, cin: '', pan: '' }, { cin: '', pan: '', companyName: 'ACME PVT LTD' }).match).toBe('name');
    expect(matchClient({ ...client, cin: '', pan: '' }, { cin: '', pan: '', companyName: 'Zenith Pvt Ltd' }).match).toBe('mismatch');
  });

  it('says so when the workbook names no client', () => {
    expect(matchClient(null, { cin: 'X', pan: 'Y', companyName: 'Z' }).match).toBe('none');
  });
});
