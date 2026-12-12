import { Suspense } from 'react';
import { pageMetadata } from '@/lib/shell/page-metadata';
import AgentsPage from '@/views/agents/AgentsPage';

export const metadata = pageMetadata('Agents', 'VCFO, the eight leads and their workers');

export default function Page() {
  return (
    <Suspense>
      <AgentsPage />
    </Suspense>
  );
}
