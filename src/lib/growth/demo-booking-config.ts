import 'server-only';

import { systemDemoHolidayDates } from '@/db/repositories/demo-requests';
import { demoBookingConfig, type DemoBookingConfig } from '@/lib/growth/demo-slots';

/**
 * The demo calendar as the routes use it (17 Dec 2026): the env hours and days from
 * `demoBookingConfig`, plus the firm's holidays from Firm settings > Holidays, so the slot list
 * and every booking route close the same days. India's fixed-date holidays are always closed
 * (`NATIONAL_HOLIDAYS` in `demo-slots.ts`). If the firm list cannot be read, only those apply.
 */
export async function liveDemoBookingConfig(env: Record<string, string | undefined> = process.env): Promise<DemoBookingConfig> {
  const cfg = demoBookingConfig(env);
  try {
    return { ...cfg, holidays: await systemDemoHolidayDates() };
  } catch (err) {
    console.error('[demo-slots] holiday read failed', err instanceof Error ? err.message : err);
    return cfg;
  }
}
