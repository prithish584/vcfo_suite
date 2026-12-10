import { z } from 'zod';

/** `[stepId]` and `?engagementId=` of the registration documents routes. */
export const registrationDocumentsParams = z.object({
  stepId: z.string().regex(/^reg-\d{1,3}$/),
  engagementId: z.string().trim().min(1).max(80).optional(),
});

export function parseRegistrationDocumentsParams(request: Request, stepId: string) {
  const engagementId = new URL(request.url).searchParams.get('engagementId') ?? undefined;
  return registrationDocumentsParams.safeParse({ stepId, engagementId: engagementId || undefined });
}
