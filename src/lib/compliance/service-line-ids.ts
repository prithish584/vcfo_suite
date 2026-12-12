/**
 * The service-line ids in menu order, with no other imports, so the export schema can validate
 * `?line=` without loading the register code. `service-lines.ts` holds the labels and the mapping.
 */
export const SERVICE_LINE_IDS = ['gst', 'corporate-tax', 'tds', 'roc', 'payroll', 'fema'] as const;
export type ServiceLineId = (typeof SERVICE_LINE_IDS)[number];
