import InternToday from "@/views/intern/Today";
import { HomeSwitch } from '@/views/home/HomeSwitch';

import { pageMetadata } from "@/lib/shell/page-metadata";

export const metadata = pageMetadata("Today", "Intern daily queue");


export default function Page() {
  return <HomeSwitch legacy={<InternToday />} />;
}
