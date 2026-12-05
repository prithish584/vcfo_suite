'use client';

import { RouteErrorPanel } from '@/components/shell/RouteErrorPanel';

export default function InternEngagementError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteErrorPanel
      error={error}
      reset={reset}
      logTag="intern/engagements/[id]"
      title="Couldn't load this engagement"
      body="Something went wrong. Reload the page."
      backHref="/app/lead/clients"
      backLabel="Back to clients"
    />
  );
}
