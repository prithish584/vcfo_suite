'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useMyAccess } from '@/hooks/use-my-access';
import { canUseAsk } from '@/lib/ask/access';
import { isAdminOrManager } from '@/lib/auth';
import { CardAgentLauncher } from '@/components/card-agent/CardAgentLauncher';
import { CardAgentPanel } from '@/components/card-agent/CardAgentPanel';
import { CardAgentProvider } from '@/components/card-agent/CardAgentProvider';
import { AskAvatarLauncher } from './AskAvatarLauncher';
import { AskFocusHandler } from './AskFocusHandler';
import { AskPanel } from './AskPanel';
import { BackToAskPill } from './BackToAskPill';
import { useAskPushPadding } from './use-ask-layout';
import { AskProvider } from './AskProvider';
import { LiveFillPlayer } from './fill/LiveFillPlayer';
import { NavigatorPlayer } from './navigator/NavigatorPlayer';

/**
 * Mounts Ask VCFO for the roles `canUseAsk` admits (client, project lead, manager,
 * admin, super admin) — gated on the real session role, never the route, because
 * admin and manager share views. The robot in the bottom-right corner opens the pop-up; the
 * sidebar link opens the full page. The developer gets their children untouched.
 *
 * Staff also get the card agent (docs/specs/live-portal-browser/CARD-AGENTS.md): on a card page
 * its robot sits left of the Ask VCFO robot and opens its own panel; only one of the two panels
 * is open at a time. Clients never get a card agent.
 */
export function AskShellMount({ userRole, children }: { userRole: string | null | undefined; children: ReactNode }) {
  // Access control (docs/specs/access-control/PLAN.md): Ask VCFO and the card robots are modules.
  const access = useMyAccess();
  const askOn = access.can('ask.view');
  const cardsOn = access.can('agent_runs.view');
  if (!canUseAsk(userRole) || (!askOn && !cardsOn)) return <>{children}</>;
  return (
    <AskProvider>
      <CardAgentProvider enabled={cardsOn && (isAdminOrManager(userRole ?? undefined) || userRole === 'intern')}>
        {children}
        {askOn ? <AskPanel /> : null}
        {cardsOn ? <CardAgentPanel /> : null}
        {cardsOn ? <CardAgentLauncher /> : null}
        {askOn ? <AskAvatarLauncher /> : null}
        {askOn ? <BackToAskPill /> : null}
        {askOn ? <AskFocusHandler /> : null}
        <LiveFillPlayer />
        {/* The in-app navigator: carries out the agent's screen steps (docs/context/notes/ask-navigator.md). */}
        {askOn ? <NavigatorPlayer /> : null}
      </CardAgentProvider>
    </AskProvider>
  );
}

/**
 * The shell's content column. The floating Ask card sits over it; the docked side panel pushes
 * it by the panel's current width (useAskPushPadding), which follows the panel's resize handle.
 */
export function AskPushColumn({
  className,
  style,
  children,
}: {
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const pad = useAskPushPadding();
  return (
    <div className={className} style={pad ? { ...style, paddingRight: pad } : style}>
      {children}
    </div>
  );
}
