import { Suspense } from 'react';
import { pageMetadata } from '@/lib/shell/page-metadata';
import { MisViewPage } from '@/views/mis/MisViewPage';

export const metadata = pageMetadata('MIS view', 'One section of the MIS dashboard, expanded');

export default function Page() {
  return (
    <Suspense>
      <MisViewPage />
    </Suspense>
  );
}
