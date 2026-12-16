'use client';

import { ConnectorLogo, logoOfConnector } from '@/components/connections/ConnectorLogo';
import { buttonVariants } from '@/components/ui/button-variants';
import { CONNECTOR_LABEL, type ConnectorId } from '@/data/connections';
import type { Role } from '@/lib/auth';
import { connectionsPath } from '@/lib/connections/paths';

/**
 * Under an answer whose connector tool found the connector off (fix_plan 4.4): one short line and
 * one Connect button that opens Settings > Connections, where the existing flow starts.
 */
export function ConnectPrompt({ connector, userRole }: { connector: ConnectorId; userRole: Role }) {
  const label = CONNECTOR_LABEL[connector];
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border-1.5 border-line bg-surface-raised px-3 py-2" data-connect={connector}>
      <ConnectorLogo id={logoOfConnector(connector)} size={24} />
      <span className="min-w-0 flex-1 text-[13px] text-ink">{label} is not connected.</span>
      <a href={connectionsPath(userRole)} className={buttonVariants({ size: 'sm' })}>
        Connect
      </a>
    </div>
  );
}
