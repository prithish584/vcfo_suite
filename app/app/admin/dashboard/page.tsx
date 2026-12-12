import { pageMetadata } from "@/lib/shell/page-metadata";
import { HomeSwitch } from '@/views/home/HomeSwitch';
import FirmDashboard from "@/views/admin/FirmDashboard";

export const metadata = pageMetadata("Admin home", "Firm-wide portfolio pulse and attention queue");

export default function Page() {
  return <HomeSwitch legacy={<FirmDashboard />} />;
}
