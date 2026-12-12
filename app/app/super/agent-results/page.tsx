import { redirect } from 'next/navigation';

/** Agent results moved onto the Agents page (time saved this month), owner plan 5 Dec 2026. */
export default function Page() {
  redirect('/app/super/agents');
}
