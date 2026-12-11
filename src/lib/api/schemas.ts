import { z } from 'zod';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limits';
import {
  engagementHealthSchema,
  engagementStageSchema,
  internIdSchema,
} from '@/lib/api/engagement-schemas';
import { CIN_REGEX } from '@/lib/cin-lookup/validate';
import {
  HELD_REGISTRATION_KINDS,
  START_POINTS,
  START_POINT_STAGE,
  monthStartOf,
} from '@/lib/projects/start-point';

/** Normalized work email for auth and welcome flows. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('invalid_email')
  .max(160);

/** Initial client portal password (edge function enforces the same rules). */
/** The shared temporary password; the client must change it at first sign-in (audit I-058). */
export const DEFAULT_CLIENT_TEMP_PASSWORD = 'SBC@2026';
export const clientPasswordSchema = z
  .string()
  .min(8, 'password_too_short')
  .max(128)
  .default(DEFAULT_CLIENT_TEMP_PASSWORD);

export const companyNameSchema = z.string().trim().min(1, 'company_required').max(120);

/** Full legal name of the parent entity (as on incorporation documents). */
export const parentEntityNameSchema = z
  .string()
  .trim()
  .min(1, 'parent_entity_name_required')
  .max(240);

/** Full registered address of the parent entity. */
export const parentEntityAddressSchema = z
  .string()
  .trim()
  .min(1, 'parent_entity_address_required')
  .max(2000);

/** India subsidiary / GCC entity legal name (Registration / Compliance). */
export const subsidiaryLegalNameSchema = z
  .string()
  .trim()
  .min(1, 'subsidiary_legal_name_required')
  .max(240);

/** India subsidiary registered address (Registration / Compliance). */
export const subsidiaryRegisteredAddressSchema = z
  .string()
  .trim()
  .min(1, 'subsidiary_registered_address_required')
  .max(2000);

/** India-incorporated vs overseas parent / FEMA track. */
export const companyTypeSchema = z.enum(['domestic', 'foreign']);

/** Dependent (has a parent entity) vs independent (standalone, no parent asked). */
export const ownershipTypeSchema = z.enum(['subsidiary', 'independent']);

/** Indian parent lends its name only, or subscribes to shares (Indian subsidiary). */
export const parentIndianRelationshipSchema = z.enum(['name_only', 'investing']);

/** Shown when an Indian subsidiary has no parent role chosen. */
const PARENT_INDIAN_RELATIONSHIP_REQUIRED =
  'Choose whether the Indian parent lends its name or invests.';

/** Indian legal form for compliance applicability. */
export const entityLegalFormSchema = z.enum(['company', 'llp', 'partnership', 'proprietorship']);

export const welcomeEmailBodySchema = z.object({
  clientEmail: emailSchema,
  clientName: z.string().trim().min(1).max(120),
  companyName: companyNameSchema,
  stage: z.string().trim().min(1).max(64),
  health: z.string().trim().min(1).max(32),
  createdAt: z.string().trim().min(1).max(64),
  clientPassword: clientPasswordSchema,
  /** When set, merges engagement progress_cc_emails with RESEND_PROGRESS_CC. */
  engagementId: z.string().trim().min(1).max(128).optional(),
});

export const resendWelcomeEmailBodySchema = z.object({
  engagementId: z.string().trim().min(1).max(128),
});

/** Up to 10 extra CC addresses per engagement (merged with RESEND_PROGRESS_CC on send). */
const progressCcEmailsSchema = z
  .array(emailSchema)
  .max(10, 'too_many_cc')
  .transform((emails) => [...new Set(emails.map((e) => e.toLowerCase()))]);

export const progressCcPatchBodySchema = z.object({
  emails: progressCcEmailsSchema,
});

/** Body for `create-client-engagement` edge function (mirrored server-side in Deno). */
const internPasswordSchema = clientPasswordSchema;

/**
 * A staff phone number: an optional leading "+", then digits with optional
 * spaces or dashes, 10 to 15 digits in all ("+91 98765 43210", "9876543210").
 */
const staffPhoneSchema = z
  .string()
  .trim()
  .max(32)
  .refine((value) => {
    if (!/^\+?[\d\s-]+$/.test(value)) return false;
    const digits = value.replace(/\D/g, '').length;
    return digits >= 10 && digits <= 15;
  }, 'invalid_phone');

export const createInternBodySchema = z.object({
  email: emailSchema,
  password: internPasswordSchema,
  fullName: z.string().trim().min(1, 'name_required').max(120).optional(),
  phone: staffPhoneSchema.optional(),
});

/** A calendar date `YYYY-MM-DD` that exists (no 31 June). */
export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'invalid_date');

/** Where SBC's work starts for the client (`src/lib/projects/start-point.ts`). */
export const startPointSchema = z.enum(START_POINTS);

/** One registration the company already holds when it joins: kind, number and date of registration. */
export const heldRegistrationSchema = z.object({
  kind: z.enum(HELD_REGISTRATION_KINDS),
  number: z.string().trim().max(64).optional(),
  date: isoDateSchema.optional(),
});

/** The first month the compliance calendar tracks, stored as the 1st of that month. */
export const trackFromSchema = isoDateSchema.transform(monthStartOf);

export const createProjectBodySchema = z
  .object({
    companyName: companyNameSchema,
    companyType: companyTypeSchema,
    ownershipType: ownershipTypeSchema.default('subsidiary'),
    /** Required for Indian subsidiary; ignored (stored null) otherwise. */
    parentIndianRelationship: parentIndianRelationshipSchema.nullable().optional(),
    entityLegalForm: entityLegalFormSchema.default('company'),
    /** Required for a subsidiary (any stage); ignored for a standalone company. */
    parentEntityName: z.string().trim().max(240).default(''),
    parentEntityAddress: z.string().trim().max(2000).default(''),
    clientEmail: emailSchema,
    clientPassword: clientPasswordSchema,
    clientName: z.string().trim().max(120).optional(),
    /** WhatsApp destination in E.164 (+919876543210). Optional — email is the record. */
    clientPhoneE164: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{7,14}$/, 'invalid_phone_e164')
      .optional(),
    /** Explicit, un-ticked-by-default WhatsApp consent. DPDP evidence. */
    clientWhatsappConsent: z.boolean().optional(),
    /** Primary lead (legacy). Prefer internIds. */
    internId: internIdSchema.optional(),
    /** One or more project leads; first becomes primary. */
    internIds: z.array(internIdSchema).max(20).optional(),
    /** Primary manager (legacy). Prefer managerIds. */
    managerId: z.string().uuid().optional(),
    /** One or more project managers; first becomes primary (admins). Managers always include self. */
    managerIds: z.array(z.string().uuid()).max(20).optional(),
    stage: engagementStageSchema.optional(),
    health: engagementHealthSchema.optional(),
    /** Required when stage is Registration or Compliance. */
    subsidiaryLegalName: z.string().trim().max(240).optional(),
    subsidiaryRegisteredAddress: z.string().trim().max(2000).optional(),
    /** Already incorporated: GSTIN and CIN, seeded into the registration and certificate steps. */
    gstin: z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/, 'invalid_gstin').optional(),
    cin: z.string().trim().toUpperCase().regex(CIN_REGEX, 'invalid_cin').optional(),
    /** The company's PAN, kept on the certificate step (pre-12) for a later start. */
    pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'invalid_pan').optional(),
    /** Compliance questionnaire answers (question id → yes/no, count, or pick). */
    complianceQuestionnaire: z
      .record(z.string(), z.union([z.boolean(), z.number(), z.string()]))
      .optional(),
    /**
     * Where SBC's work starts (client onboarding). It sets the stage and closes the checklist steps
     * done before onboarding. Missing = the start the stage stands for.
     */
    startPoint: startPointSchema.optional(),
    /** Required for a Registrations or Compliances start: the company already exists. */
    incorporationDate: isoDateSchema.optional(),
    /** "Track compliances from": earlier periods stay out of the app. Defaults to 1 April of this financial year. */
    trackFrom: trackFromSchema.optional(),
    /** Registrations already held, recorded as completed steps with their number and date. */
    registrations: z.array(heldRegistrationSchema).max(HELD_REGISTRATION_KINDS.length).optional(),
    /** One client login for several projects: the project joins this existing client instead of creating one. */
    existingClientUserId: z.string().uuid().optional(),
    /** Send the client the welcome email (default). Bulk onboarding turns it off. */
    sendWelcomeEmail: z.boolean().optional(),
  })
  .refine(
    (d) => Boolean(d.internId?.trim()) || (d.internIds?.some((id) => id.trim()) ?? false),
    { message: 'intern_required', path: ['internId'] },
  )
  .superRefine((d, ctx) => {
    // A later start joins a company that already exists, so its date of incorporation is known.
    // Only an explicit start point asks for it; a stage alone keeps the older create flow working.
    if (d.startPoint && d.startPoint !== 'incorporation' && !d.incorporationDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'incorporation_date_required', path: ['incorporationDate'] });
    }
    if (d.registrations && new Set(d.registrations.map((r) => r.kind)).size !== d.registrations.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'duplicate_registration', path: ['registrations'] });
    }
  })
  .superRefine((d, ctx) => {
    const independent = d.ownershipType === 'independent';
    if (!independent && d.companyType === 'domestic' && !d.parentIndianRelationship) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: PARENT_INDIAN_RELATIONSHIP_REQUIRED,
        path: ['parentIndianRelationship'],
      });
    }
    if (independent) return;
    // A subsidiary names its parent at creation; SPICe+ Part A prefills from it.
    if (!d.parentEntityName.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'parent_entity_name_required',
        path: ['parentEntityName'],
      });
    }
    if (!d.parentEntityAddress.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'parent_entity_address_required',
        path: ['parentEntityAddress'],
      });
    }
    // The start point, when given, decides the stage (the repository does the same).
    const stage = d.startPoint ? START_POINT_STAGE[d.startPoint] : (d.stage ?? 'Pre-Incorporation');
    if (stage === 'Pre-Incorporation') return;
    const name = d.subsidiaryLegalName?.trim() ?? '';
    const address = d.subsidiaryRegisteredAddress?.trim() ?? '';
    if (!name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'subsidiary_legal_name_required',
        path: ['subsidiaryLegalName'],
      });
    } else if (name.length > 240) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'subsidiary_legal_name_too_long',
        path: ['subsidiaryLegalName'],
      });
    }
    if (!address) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'subsidiary_registered_address_required',
        path: ['subsidiaryRegisteredAddress'],
      });
    } else if (address.length > 2000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'subsidiary_registered_address_too_long',
        path: ['subsidiaryRegisteredAddress'],
      });
    }
  });

export const knowledgeBankIdParamSchema = z.object({
  id: z.uuid('invalid_id'),
});

export const documentIdParamSchema = z.object({
  id: z.uuid('invalid_id'),
});

const knowledgeBankTitleSchema = z
  .string()
  .trim()
  .min(1, 'title_required')
  .max(200, 'title_too_long');

const knowledgeBankDescriptionSchema = z
  .string()
  .trim()
  .max(2000, 'description_too_long')
  .optional();

/** Register a Knowledge Bank file after direct Storage upload (avoids Vercel body limit). */
export const knowledgeBankRegisterBodySchema = z.object({
  id: z.uuid('invalid_id'),
  title: knowledgeBankTitleSchema,
  description: knowledgeBankDescriptionSchema,
  storagePath: z.string().trim().min(3).max(512),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(128),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(MAX_UPLOAD_BYTES, 'file_too_large'),
  folderId: z.uuid('invalid_folder_id').nullable().optional(),
});

const knowledgeBankFolderNameSchema = z
  .string()
  .trim()
  .min(1, 'name_required')
  .max(80, 'name_too_long');

export const knowledgeBankCreateFolderBodySchema = z.object({
  name: knowledgeBankFolderNameSchema,
  parentId: z.uuid('invalid_parent_id').nullable().optional(),
});

/** Register a documents-table index row (optional metadata for S3 objects). */
export const createDocumentBodySchema = z.object({
  engagementId: z.string().trim().min(1).max(128),
  fileName: z.string().trim().min(1).max(255),
  objectKey: z.string().trim().min(3).max(512),
  category: z.string().trim().max(64).optional().nullable(),
  contentType: z.string().trim().max(128).optional().nullable(),
  sizeBytes: z
    .number()
    .int()
    .nonnegative()
    .max(MAX_UPLOAD_BYTES, 'file_too_large')
    .optional()
    .nullable(),
  stepId: z.string().trim().max(128).optional().nullable(),
  sharedWithClient: z.boolean().optional(),
});
