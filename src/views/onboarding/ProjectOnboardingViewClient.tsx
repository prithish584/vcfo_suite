'use client';

import dynamic from 'next/dynamic';
import { AuthBootScreen } from '@/components/common/AuthBootScreen';

const ProjectOnboardingView = dynamic(() => import('@/views/onboarding/ProjectOnboardingView'), {
  ssr: false,
  loading: () => <AuthBootScreen label="Loading onboarding…" />,
});

/** Client-only entry, like the document pack: the view reads route params and the session. */
export default function ProjectOnboardingViewClient() {
  return <ProjectOnboardingView />;
}
