import ProjectOnboardingViewClient from '@/views/onboarding/ProjectOnboardingViewClient';
import { pageMetadata } from '@/lib/shell/page-metadata';

export const metadata = pageMetadata('Onboarding', 'Bring an existing client onto VCFO');

export default function Page() {
  return <ProjectOnboardingViewClient />;
}
