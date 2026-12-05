'use client';

import { RouteErrorPanel } from '@/components/shell/RouteErrorPanel';

export default function AdminProjectError({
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
      logTag="admin/projects/[slug]"
      title="Couldn't load this project"
      body="Something went wrong. Reload the page."
      backHref="/app/manager/projects"
      backLabel="Back to projects"
    />
  );
}
