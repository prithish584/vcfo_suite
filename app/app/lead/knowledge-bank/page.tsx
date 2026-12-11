import { DocumentsTabs } from "@/components/shell/ShellTabLinks";
import KnowledgeBankPage from "@/views/knowledge-bank/KnowledgeBankPage";

import { pageMetadata } from "@/lib/shell/page-metadata";

export const metadata = pageMetadata("Knowledge bank", "Internal knowledge base");


export default function Page() {
  return (
    <>
      <DocumentsTabs base="/app/lead" />
      <KnowledgeBankPage basePath="/app/lead/knowledge-bank" />
    </>
  );
}
