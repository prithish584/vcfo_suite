/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IdPortalLink } from './identity';

describe('IdPortalLink', () => {
  it.each([
    ['gstin', 'https://services.gst.gov.in/services/searchtp', 'GST portal'],
    ['cin', 'https://www.mca.gov.in/', 'MCA portal'],
    ['din', 'https://www.mca.gov.in/', 'MCA portal'],
    ['pan', 'https://www.incometax.gov.in/', 'Income-tax portal'],
  ] as const)('%s opens its official portal in a new tab', (kind, url, name) => {
    render(<IdPortalLink kind={kind} />);
    const link = screen.getByRole('link', { name: `Official portal · ${name}` });
    expect(link).toHaveAttribute('href', url);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });
});
