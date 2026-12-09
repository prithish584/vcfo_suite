/**
 * The period hint reader moved to `src/lib/dates/period-hint.ts`, because the onboarding tracker
 * import and the Ask drop pipeline use it as well. This file only re-exports it, so an import that
 * still names the old path keeps working. New code imports the shared module directly.
 */
export { parsePeriodHint, type PeriodHint } from '@/lib/dates/period-hint';
