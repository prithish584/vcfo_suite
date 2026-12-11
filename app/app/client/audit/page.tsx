import { SuperAuditTabs } from "@/components/shell/ShellTabLinks";
import AuditLog from "@/views/admin/AuditLog";
import { ClientAuditEntry } from "@/components/client-portal/pages/team";

export default function ClientAuditPage() {
  return (
    <>
      <SuperAuditTabs />
      <ClientAuditEntry legacy={<AuditLog />} />
    </>
  );
}
