import { Suspense } from "react";
import { ObligationPage } from "@/views/compliances/CompliancePages";
import { pageMetadata } from "@/lib/shell/page-metadata";

export const metadata = pageMetadata("Compliance", "One statutory compliance across your clients");

/** Route shell only. `id` is the obligation id; `?company=` narrows to one client. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="p-6 text-sm text-ink-muted">Loading compliance…</div>}>
      <ObligationPage basePath="/app/manager/compliances" obligationId={decodeURIComponent(id)} />
    </Suspense>
  );
}
