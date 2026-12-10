import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PrintDocFooter, PrintDocHeader } from './PrintDocFrame';

describe('print header and footer', () => {
  it('carries both logos, the title, the client and the kit-format date', () => {
    const html = renderToStaticMarkup(<PrintDocHeader title="Ask VCFO answer" client="Acme Advisory" on="2026-11-05" />);
    expect(html).toContain('/sbc-logo-light.png');
    expect(html).toContain('/client-portal/vcfo-logo-on-white.webp');
    expect(html).toContain('Ask VCFO answer');
    expect(html).toContain('Acme Advisory');
    expect(html).toContain('05-Nov-2026');
  });

  it('leaves the client out when it is not known, and prints the prepared-with line', () => {
    expect(renderToStaticMarkup(<PrintDocHeader title="T" on="2026-11-05" />)).not.toContain('doc-print-client');
    expect(renderToStaticMarkup(<PrintDocFooter />)).toContain('Prepared with VCFO Suite by SBC');
  });
});
