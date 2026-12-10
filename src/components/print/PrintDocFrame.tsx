import { date } from '@/lib/doc-kit/format';
import { PREPARED_WITH } from '@/lib/doc-kit/tokens';

/**
 * The print-only header and footer of a web page that people print or save as PDF, in the look of
 * the SBC document kit: both logos, the title in navy with an orange rule, the client when known,
 * the date, and "Prepared with VCFO Suite by SBC" at the foot of every page. It is hidden on
 * screen; the rules are in `app/globals.css` (`.doc-print-*`).
 */
export function PrintDocHeader({ title, client, subtitle, on }: { title: string; client?: string | null; subtitle?: string | null; on: Date | string }) {
  return (
    <div className="doc-print-head">
      <div className="doc-print-logos">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/sbc-logo-light.png" alt="SBC" />
        <span className="doc-print-divider" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/client-portal/vcfo-logo-on-white.webp" alt="VCFO Suite" />
      </div>
      <div className="doc-print-title">
        <p className="doc-print-h1">{title}</p>
        {client ? <p className="doc-print-client">{client}</p> : null}
        {subtitle ? <p className="doc-print-sub">{subtitle}</p> : null}
      </div>
      <p className="doc-print-date">{date(on)}</p>
    </div>
  );
}

export function PrintDocFooter() {
  return <p className="doc-print-foot">{PREPARED_WITH}</p>;
}
