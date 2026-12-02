import type { Metadata } from 'next';
import { Suspense } from 'react';
import { systemOpenShareLink } from '@/db/repositories/mis';
import { pageMetadata } from '@/lib/shell/page-metadata';
import { SharedMisView } from '@/views/mis/shared/SharedMisView';

/** A shared MIS is never indexed and never sends its address (the token) on in a Referer header. */
export const metadata: Metadata = {
  ...pageMetadata('Shared MIS', 'A monthly MIS shared from VCFO Suite'),
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ token: string }> };

/**
 * /mis/s/<token> — a month's published MIS shared with the user's seniors (owner, 2 Dec 2026).
 * Anyone with the link may open it (the proxy does not guard /mis); an unknown, revoked or expired
 * link, or a month no longer published, gets one "does not work" page. Each opening is logged.
 */
export default async function SharedMisPage({ params }: Props) {
  const { token } = await params;
  const shared = await systemOpenShareLink(token, { log: true });
  if (!shared) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="text-[18px] font-semibold text-ink">This link does not work</h1>
        <p className="text-[14px] text-ink-muted">It may have expired or been replaced. Ask the person who shared it for a new link.</p>
      </main>
    );
  }
  return (
    <Suspense>
      <SharedMisView shared={shared} token={token} />
    </Suspense>
  );
}
