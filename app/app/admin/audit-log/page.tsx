import { pageMetadata } from "@/lib/shell/page-metadata";
import { SuperAuditTabs } from "@/components/shell/ShellTabLinks";
import AuditLog from "@/views/admin/AuditLog";

export const metadata = pageMetadata("Audit log", "Firm audit trail");

export default function Page() {
  return (
    <>
      <SuperAuditTabs />
      <AuditLog />
    </>
  );
}
