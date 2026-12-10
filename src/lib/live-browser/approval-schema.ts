import { z } from 'zod';

/**
 * One approved field in a G13 approval (LB-05): a recipe field key and the SHA-256 of the value
 * the person saw. Shared by the start route and the chat's `agents.start`, so both accept the same
 * shape. A key that names an object's prototype is refused (LB-03).
 */
export const approvedFieldSchema = z
  .object({
    key: z
      .string()
      .min(1)
      .max(160)
      .refine((k) => !/(^|[.[])(__proto__|constructor|prototype)([.\]]|$)/.test(k), { message: 'bad_profile_key' }),
    valueSha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();

/** At most this many fields in one approval; the largest recipe has far fewer. */
export const MAX_APPROVED_FIELDS = 500;

export const approvedListSchema = z.array(approvedFieldSchema).max(MAX_APPROVED_FIELDS);
