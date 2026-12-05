'use client';

import { RouteErrorPanel } from '@/components/shell/RouteErrorPanel';

export default function AdminProjectStepError({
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
      logTag="admin/projects/[slug]/step/[stepId]"
      title="Couldn't load this step"
      body="Something went wrong. Reload the page."
      backLabel="Go back"
    />
  );
}
