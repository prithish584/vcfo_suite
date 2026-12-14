import { describe, expect, it } from 'vitest';
import { PROOF_SHAREPOINT_COPY, proofSharepointPath } from './proof-path';

describe('proofSharepointPath', () => {
  it('puts the proof in a folder named after the filing', () => {
    expect(proofSharepointPath('GSTR-3B · Nov 2026', 'Challan Nov.pdf')).toEqual({
      folder: 'Compliance proofs/GSTR-3B · Nov 2026',
      relative: 'Compliance proofs/GSTR-3B · Nov 2026/Challan Nov.pdf',
    });
  });

  it('replaces the characters SharePoint refuses and never leaves an empty name', () => {
    expect(proofSharepointPath('TDS: 24Q / Q3', ' ..ack?.pdf. ').relative).toBe('Compliance proofs/TDS- 24Q - Q3/ack-.pdf');
    expect(proofSharepointPath('***', '...').relative).toBe('Compliance proofs/-/proof');
    expect(proofSharepointPath('', '').relative).toBe('Compliance proofs/Filing/proof');
  });

  it('says nothing when saving is off, and a reason otherwise', () => {
    expect(PROOF_SHAREPOINT_COPY.off).toBe('');
    expect(PROOF_SHAREPOINT_COPY.no_folder).toContain('SharePoint folder');
  });
});
