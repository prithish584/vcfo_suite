import { Suspense } from 'react';
import { pageMetadata } from '@/lib/shell/page-metadata';
import { MisManager } from '@/views/mis/MisManager';

export const metadata = pageMetadata('MIS', 'Monthly P&L, service lines and salary split, client by client');

export default function Page() {
  return (
    <Suspense>
      <MisManager shellBase="/app/super/practice" />
    </Suspense>
  );
}
