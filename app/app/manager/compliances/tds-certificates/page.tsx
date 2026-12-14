import { Suspense } from 'react';
import { pageMetadata } from '@/lib/shell/page-metadata';
import { TdsCertificatesPage } from '@/views/tds-certificates/TdsCertificatesPage';

export const metadata = pageMetadata('TDS certificates', 'Form 16 and Form 16A, matched by PAN and emailed after a manager approves');

export default function Page() {
  return (
    <Suspense>
      <TdsCertificatesPage />
    </Suspense>
  );
}
