import { pageMetadata } from '@/lib/shell/page-metadata';
import { systemDemoRequestForLink } from '@/db/repositories/demo-requests';
import { verifyDemoBookingLink } from '@/lib/growth/demo-booking-link';
import { DemoTimeChooser } from '@/components/marketing/DemoTimeChooser';

export const metadata = pageMetadata('Pick a demo time', 'Pick or change the time of your VCFO Suite demo');
export const dynamic = 'force-dynamic';

type Props = { searchParams: Promise<{ t?: string }> };

/**
 * Pick or change a demo time (no sign-in), opened from the "Pick a time" or "Change time" button
 * in the demo confirmation email. The signed link names the request
 * (`src/lib/growth/demo-booking-link.ts`); opening it changes nothing until a time is saved.
 */
export default async function DemoTimePage({ searchParams }: Props) {
  const { t } = await searchParams;
  const id = t ? verifyDemoBookingLink(t) : null;
  const request = id ? await systemDemoRequestForLink(id) : null;
  return (
    <main className="flex min-h-screen flex-col items-center gap-5 bg-surface-sunken px-4 py-12 text-ink">
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/sbc-logo-light.png" alt="SBC" className="h-6 w-auto" />
        <span className="h-6 w-px bg-line" aria-hidden />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/client-portal/vcfo-logo-on-white.png" alt="VCFO Suite" className="h-7 w-auto" />
      </div>
      <section className="w-full max-w-lg rounded-md border border-line bg-surface p-6">
        {!request || !t ? (
          <>
            <h1 className="text-xl font-medium">This link does not work</h1>
            <p className="mt-2 text-sm text-ink-muted">It may be out of date. Reply to our email and we will fix a time.</p>
          </>
        ) : (
          <DemoTimeChooser token={t} firstName={request.name.split(/\s+/)[0] ?? request.name} current={request.slotStart} />
        )}
      </section>
    </main>
  );
}
