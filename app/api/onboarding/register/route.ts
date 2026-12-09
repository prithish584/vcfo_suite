import { NextResponse } from 'next/server';
import { requireAdminOrManager } from '@/auth/guards';
import { publicErrorMessage } from '@/lib/api-error';
import { loadOnboardingRegister } from '@/lib/onboarding/bulk/run';

/**
 * GET /api/onboarding/register: every SharePoint client folder next to its project, with where each
 * project's onboarding stands (client onboarding M5). Firm admins see every project and managers
 * their own. SharePoint is read as the signed-in person; without a Microsoft 365 connection the
 * register lists the projects only and `sharepoint.state` is `off` with the reason.
 */
export async function GET() {
  const guard = await requireAdminOrManager();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  try {
    return NextResponse.json(await loadOnboardingRegister(guard.ctx));
  } catch (err) {
    const message = publicErrorMessage(err, 'register_failed');
    return NextResponse.json({ error: message }, { status: message === 'not_permitted' ? 403 : 500 });
  }
}
