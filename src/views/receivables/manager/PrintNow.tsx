'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Opens the print box once the print view has rendered, and offers a Print button after that.
 * With `auto={false}` it is only the button (the Ask VCFO answer page opens to read first).
 */
export function PrintNow({ auto = true, label = 'Print' }: { auto?: boolean; label?: string } = {}) {
  useEffect(() => {
    if (!auto) return;
    const t = window.setTimeout(() => window.print(), 300);
    return () => window.clearTimeout(t);
  }, [auto]);
  return (
    <Button size="sm" variant="secondary" className="print:hidden" onClick={() => window.print()}>
      {label}
    </Button>
  );
}
