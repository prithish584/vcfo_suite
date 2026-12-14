'use client';

import { useMyAccess } from '@/hooks/use-my-access';
import { fillsCompanySetup } from '@/lib/access/company-setup';

/**
 * The signed-in person's "Company setup forms" Edit box (Zoho profiles, Z2), for the step gates.
 * Undefined while the keys load: the gates then keep the old rule (the lead fills, others wait), so
 * nothing opens early. The server makes the real check on save and submit.
 */
export function useFillsCompanySetup(): boolean | undefined {
  const access = useMyAccess();
  return access.ready ? fillsCompanySetup(access.holder) : undefined;
}
