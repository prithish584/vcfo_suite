import { describe, expect, it } from 'vitest';

import { trackerObligations } from './profile';

describe('trackerObligations', () => {
  it('counts catalogue filings the tracker names now, and skips old, ignored, unmapped and unknown rows', () => {
    expect(
      trackerObligations([
        { obligationId: 'gst-gstr-3b', outcome: 'matched' },
        { obligationId: 'gst-gstr-1', outcome: 'matched' },
        { obligationId: 'gst-gstr-1', outcome: 'duplicate' },
        { obligationId: 'gst-gstr-1', outcome: 'before_start' },
        { obligationId: 'gst-gstr-9', outcome: 'ignored' },
        { obligationId: 'not-in-catalogue', outcome: 'matched' },
        { obligationId: null, outcome: 'unmapped' },
      ]),
    ).toEqual([
      { obligationId: 'gst-gstr-1', rows: 2 },
      { obligationId: 'gst-gstr-3b', rows: 1 },
    ]);
  });
});
