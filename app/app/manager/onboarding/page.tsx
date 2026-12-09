import { pageMetadata } from '@/lib/shell/page-metadata';
import OnboardingRegisterView from '@/views/onboarding/OnboardingRegisterView';

export const metadata = pageMetadata('Onboarding', 'Every SharePoint client folder and where its onboarding stands');

/** Route shell only: the onboarding register (client onboarding M5), one view for every staff role that may open it. */
export default function Page() {
  return <OnboardingRegisterView path="/app/manager/onboarding" />;
}
