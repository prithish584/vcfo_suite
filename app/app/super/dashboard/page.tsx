import SuperOverview from '@/views/super/SuperOverview';
import { HomeSwitch } from '@/views/home/HomeSwitch';

export default function Page() {
  return <HomeSwitch legacy={<SuperOverview />} />;
}
