import { Globe, Mail } from 'lucide-react';
import type { ConnectorId } from '@/data/connections';
import type { FetchSource } from '@/lib/ask/fetch-trail';
import { cn } from '@/lib/utils';

/**
 * The one logo tile for a connector or a data source (owner, 16 Dec 2026: "in the settings there
 * is connector section ... there should be a logo"). Used by Settings > Connections, the chat's
 * Connect prompt and the fetch diagram in Ask VCFO, so a source looks the same everywhere.
 *
 * Where the logos come from (brand names and logos stay their owners' trademarks; they only label
 * the connector):
 *   - Microsoft 365: Iconify "logos" set, `microsoft-icon` (CC0 1.0).
 *   - Outlook: vscode-icons, `file-type-outlook` (MIT).
 *   - Zoho and WhatsApp: Simple Icons 16.41, `zoho` and `whatsapp` (CC0 1.0), in their brand colours.
 *   - SharePoint, Tally and GSTZen: no logo under an open licence exists, so each is a letter tile
 *     in its brand colour, drawn here.
 *   - Email and Web search: lucide `Mail` and `Globe` (ISC), already used across the app.
 *   - VCFO Suite: the app's own mark (`public/icon.svg`).
 */

export type LogoId = 'microsoft365' | 'outlook' | 'sharepoint' | 'zoho' | 'gstzen' | 'tally' | 'whatsapp' | 'email' | 'web' | 'app';

/** The logo of a Settings connector. */
export function logoOfConnector(id: ConnectorId): LogoId {
  if (id === 'zoho_mcp') return 'zoho';
  if (id === 'web_search') return 'web';
  return id;
}

/** The logo of a fetch source in the Ask VCFO diagram. */
export function logoOfSource(source: FetchSource): LogoId {
  return source;
}

const LETTER: Partial<Record<LogoId, { letter: string; color: string }>> = {
  sharepoint: { letter: 'S', color: '#038387' },
  tally: { letter: 'T', color: '#1F4E9E' },
  gstzen: { letter: 'G', color: '#0E7C66' },
};

function Glyph({ id }: { id: LogoId }) {
  switch (id) {
    case 'microsoft365':
      return (
        <svg viewBox="0 0 256 256" className="h-[62%] w-[62%]" focusable="false" aria-hidden>
          <path fill="#f1511b" d="M121.666 121.666H0V0h121.666z" />
          <path fill="#80cc28" d="M256 121.666H134.335V0H256z" />
          <path fill="#00adef" d="M121.663 256.002H0V134.336h121.663z" />
          <path fill="#fbbc09" d="M256 256.002H134.335V134.336H256z" />
        </svg>
      );
    case 'outlook':
      return (
        <svg viewBox="0 0 32 32" className="h-[78%] w-[78%]" focusable="false" aria-hidden>
          <path fill="#0072c6" d="M19.484 7.937v5.477l1.916 1.205a.5.5 0 0 0 .21 0l8.238-5.554a1.174 1.174 0 0 0-.959-1.128Z" />
          <path
            fill="#0072c6"
            d="m19.484 15.457l1.747 1.2a.52.52 0 0 0 .543 0c-.3.181 8.073-5.378 8.073-5.378v10.066a1.408 1.408 0 0 1-1.49 1.555h-8.874zm-9.044-2.525a1.61 1.61 0 0 0-1.42.838a4.13 4.13 0 0 0-.526 2.218A4.05 4.05 0 0 0 9.02 18.2a1.6 1.6 0 0 0 2.771.022a4 4 0 0 0 .515-2.2a4.37 4.37 0 0 0-.5-2.281a1.54 1.54 0 0 0-1.366-.809"
          />
          <path
            fill="#0072c6"
            d="M2.153 5.155v21.427L18.453 30V2Zm10.908 14.336a3.23 3.23 0 0 1-2.7 1.361a3.19 3.19 0 0 1-2.64-1.318A5.460 5.460 0 0 1 6.706 16.1a5.87 5.87 0 0 1 1.036-3.616a3.27 3.27 0 0 1 2.744-1.384a3.12 3.12 0 0 1 2.610 1.321a5.64 5.64 0 0 1 1 3.484a5.76 5.76 0 0 1-1.035 3.586"
          />
        </svg>
      );
    case 'zoho':
      return (
        <svg viewBox="0 0 24 24" className="h-[82%] w-[82%]" focusable="false" aria-hidden>
          <path
            fill="#E42527"
            d="M8.66 6.897a1.299 1.299 0 0 0-1.205.765l-.642 1.44-.062-.385A1.291 1.291 0 0 0 5.27 7.648l-4.185.678A1.291 1.291 0 0 0 .016 9.807l.678 4.18a1.293 1.293 0 0 0 1.27 1.087c.074 0 .143-.01.216-.017l4.18-.678c.436-.07.784-.351.96-.723l2.933 1.307a1.304 1.304 0 0 0 .988.026c.321-.12.575-.365.716-.678l.28-.629.038.276a1.297 1.297 0 0 0 1.455 1.103l3.712-.501a1.29 1.29 0 0 0 1.03.514h4.236c.713 0 1.29-.58 1.291-1.291V9.545c0-.712-.58-1.291-1.291-1.291h-4.236c-.079 0-.155.008-.23.022a1.309 1.309 0 0 0-.275-.288c-.275-.21-.614-.3-.958-.253l-4.197.571c-.155.021-.3.07-.432.14L9.159 7.01a1.27 1.27 0 0 0-.499-.113zm-.025.705c.077 0 .159.013.24.052l2.971 1.324c-.128.238-.18.508-.142.782l.357 2.596h.002l-.745 1.672a.59.59 0 0 1-.777.296l-3.107-1.385-.004-.041-.41-2.526L8.1 7.95a.589.589 0 0 1 .536-.348zm-3.159.733c.125 0 .245.039.343.112.13.09.21.227.237.382l.234 1.446-.56 1.259a1.27 1.27 0 0 0-.026.987c.12.322.364.575.678.717l.295.131a.585.585 0 0 1-.428.314l-4.185.678a.59.59 0 0 1-.674-.485l-.678-4.18a.588.588 0 0 1 .485-.674l4.185-.678c.03-.004.064-.01.094-.01zm11.705.09a.59.59 0 0 1 .415.173 1.287 1.287 0 0 0-.416.947v4.237c0 .033.003.065.005.097l-3.55.482a.586.586 0 0 1-.66-.502l-.191-1.403.899-2.017a1.29 1.29 0 0 0-.333-1.5l3.754-.51c.026-.004.051-.004.077-.004zm1.3.532h4.227c.326 0 .588.266.588.588v4.237a.589.589 0 0 1-.588.588h-4.237a.564.564 0 0 1-.12-.013c.47-.246.758-.765.684-1.318zm-5.988.309.254.113c.296.133.43.48.296.777l-.432.97-.207-1.465a.58.58 0 0 1 .09-.395zm5.39.538.453 3.325a.583.583 0 0 1-.453.65zM6.496 11.545l.17 1.052a.588.588 0 0 1-.293-.776zm3.985 4.344a.588.588 0 0 0-.612.603c0 .358.244.61.601.61a.582.582 0 0 0 .607-.608c0-.35-.242-.605-.596-.605zm5.545 0a.588.588 0 0 0-.612.603c0 .358.245.61.602.61a.582.582 0 0 0 .606-.608c0-.35-.24-.605-.596-.605zm-8.537.018a.047.047 0 0 0-.048.047v.085c0 .026.021.047.048.047h.52l-.623.9a.052.052 0 0 0-.009.027v.027c0 .026.021.047.048.047h.815a.047.047 0 0 0 .047-.047v-.085a.047.047 0 0 0-.047-.047h-.55l.606-.9a.05.05 0 0 0 .008-.026v-.028a.047.047 0 0 0-.047-.047zm5.303 0a.047.047 0 0 0-.047.047v1.086c0 .026.02.047.047.047h.135a.047.047 0 0 0 .047-.047v-.454h.545v.454c0 .026.02.047.047.047h.134a.047.047 0 0 0 .047-.047v-1.086a.047.047 0 0 0-.047-.047h-.134a.047.047 0 0 0-.047.047v.453h-.545v-.453a.047.047 0 0 0-.047-.047zm-2.324.164c.25 0 .372.194.372.425 0 .219-.109.425-.358.426-.242 0-.375-.197-.375-.419 0-.235.108-.432.36-.432zm5.545 0c.25 0 .372.194.372.425 0 .219-.108.425-.358.426-.242 0-.374-.197-.374-.419 0-.235.108-.432.36-.432z"
          />
        </svg>
      );
    case 'whatsapp':
      return (
        <svg viewBox="0 0 24 24" className="h-[66%] w-[66%]" focusable="false" aria-hidden>
          <path
            fill="#25D366"
            d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"
          />
        </svg>
      );
    case 'email':
      return <Mail className="h-[56%] w-[56%] text-ink-2" strokeWidth={1.75} aria-hidden />;
    case 'web':
      return <Globe className="h-[56%] w-[56%] text-ink-2" strokeWidth={1.75} aria-hidden />;
    case 'app':
      return (
        <svg viewBox="-14 -94 802 802" className="h-[70%] w-[70%]" focusable="false" aria-hidden>
          <path fill="#f65f00" d="M429,158 L334,224 L334,326 L378,381 L429,344Z" />
          <path fill="#f65f00" d="M544,79 L449,144 L449,333 L544,272Z" />
          <path fill="#f65f00" d="M664,1 L565,65 L565,260 L664,199Z" />
          <path className="fill-ink" d="M286,598 L370,395 C292,275 142,209 1,226 C104,344 193,473 286,598Z" />
          <path fill="#f65f00" d="M774,150 L378,403 L371,397 L288,599 L297,612 L300,613Z" />
        </svg>
      );
    default: {
      const tile = LETTER[id];
      if (!tile) return null;
      return (
        <span className="grid h-[70%] w-[70%] place-items-center rounded-[22%] font-semibold leading-none text-white" style={{ backgroundColor: tile.color, fontSize: '0.62em' }}>
          {tile.letter}
        </span>
      );
    }
  }
}

/**
 * A square tile with the logo, on the raised surface with a hairline so it sits right in light and
 * dark mode. `size` is the side in pixels. Decorative: the name always sits beside it in text.
 */
export function ConnectorLogo({ id, size = 32, className }: { id: LogoId; size?: number; className?: string }) {
  return (
    <span
      data-logo={id}
      aria-hidden
      className={cn('grid flex-none place-items-center overflow-hidden rounded-md border border-line bg-surface-raised', className)}
      style={{ width: size, height: size, fontSize: size }}
    >
      <Glyph id={id} />
    </span>
  );
}
