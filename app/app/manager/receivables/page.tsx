import { pageMetadata } from '@/lib/shell/page-metadata';
import { ReceivablesManagerPage } from '@/views/receivables/manager/ReceivablesManagerPage';

export const metadata = pageMetadata('Receivables', 'Keep the client receivables sheet current');
export const dynamic = 'force-dynamic';

/** Route shell only: Receivables inside the staff shell. */
export default function Page({ searchParams }: { searchParams: Promise<{ sheet?: string }> }) {
  return <ReceivablesManagerPage shellBase="/app/manager" searchParams={searchParams} />;
}
