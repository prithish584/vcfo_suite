import AskTemplateGallery from "@/views/admin/ask/AskTemplateGallery";

import { pageMetadata } from "@/lib/shell/page-metadata";

export const metadata = pageMetadata("Ask VCFO answer templates", "Every predefined template an Ask VCFO answer can use");

export default function Page() {
  return <AskTemplateGallery />;
}
