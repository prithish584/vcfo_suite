import AskTeachQueue from "@/views/admin/ask/AskTeachQueue";

import { pageMetadata } from "@/lib/shell/page-metadata";

export const metadata = pageMetadata("Teach Ask VCFO", "Review what Ask VCFO was asked to learn");

export default function Page() {
  return <AskTeachQueue />;
}
