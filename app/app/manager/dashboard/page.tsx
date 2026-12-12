import AdminDashboard from "@/views/admin/Dashboard";
import { HomeSwitch } from '@/views/home/HomeSwitch';

import { pageMetadata } from "@/lib/shell/page-metadata";

export const metadata = pageMetadata("Dashboard", "Admin dashboard");


export default function Page() {
  return <HomeSwitch legacy={<AdminDashboard />} />;
}
