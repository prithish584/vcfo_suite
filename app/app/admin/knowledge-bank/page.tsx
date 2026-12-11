import { pageMetadata } from "@/lib/shell/page-metadata";
import { DocumentsTabs } from "@/components/shell/ShellTabLinks";
import KnowledgeBankPage from "@/views/knowledge-bank/KnowledgeBankPage";

export const metadata = pageMetadata("Knowledge Bank", "Templates and reference docs");

export default function Page() {
  return (
    <>
      <DocumentsTabs base="/app/admin" />
      <KnowledgeBankPage basePath="/app/admin/knowledge-bank" />
    </>
  );
}
