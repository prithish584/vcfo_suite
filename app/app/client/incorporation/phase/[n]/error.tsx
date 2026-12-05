'use client';

import { RouteErrorPanel } from '@/components/shell/RouteErrorPanel';

export default function ClientIncorporationError({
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
      logTag="client/incorporation"
      title="Couldn't load incorporation"
      body="Something went wrong. Reload the page."
      backHref="/app/client"
      backLabel="Back to home"
    />
  );
}
