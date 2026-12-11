import { DocumentsTabs } from "@/components/shell/ShellTabLinks";
import KnowledgeBankPage from "@/views/knowledge-bank/KnowledgeBankPage";

export default function Page() {
  return (
    <>
      <DocumentsTabs base="/app/manager" />
      <KnowledgeBankPage basePath="/app/manager/knowledge-bank" />
    </>
  );
}
