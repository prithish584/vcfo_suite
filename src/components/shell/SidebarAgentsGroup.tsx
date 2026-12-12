'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { m, useReducedMotion } from 'framer-motion';
import { useAskOptional } from '@/components/ask/ask-context';
import { LeadWorkersHover } from '@/components/agents/LeadWorkersHover';
import { MotionActivePill, SidebarHoverGlass, sidebarHoverAttrs, type SidebarHoverFollow } from '@/components/shell/MotionActivePill';
import {
  SidebarNavCountBadge,
  SidebarNavDisclosure,
  SidebarNavGroupRail,
  SidebarRailUrgentBadge,
  isSidebarLeafActive,
  sidebarActiveTextClass,
  sidebarPillClass,
  type SidebarInk,
} from '@/components/shell/SidebarNavGroup';
import type { NavGroupDef } from '@/components/shell/sidebar-items';
import { useAgentCounts } from '@/hooks/use-agent-counts';
import { useAgentSettingsPage } from '@/hooks/use-agent-runs';
import { isLeadId, type AssistAgentId } from '@/lib/assist-agents/catalog';
import type { AgentCounts } from '@/lib/assist-agents/leads';
import { fadeOpacity, sidebarPanelStagger } from '@/lib/shell/motion';
import { cn } from '@/lib/utils';

/**
 * THE AGENTS GROUP in the staff sidebar (owner plan, 5 Dec 2026): VCFO and the eight leads, each
 * with a tiny avatar. The group's count is everything waiting on a person; a lead shows its own
 * count only when it is above zero. Hover a lead for its workers; click it for `/agents?lead=<id>`.
 * VCFO opens the Ask VCFO chat. On the rail only the Agents avatar shows; hovering it opens the list.
 */

const leadOfHref = (to: string): AssistAgentId | null => {
  const lead = new URLSearchParams(to.split('?')[1] ?? '').get('lead');
  return lead && isLeadId(lead) ? lead : null;
};

function AgentsRow({
  leaf,
  base,
  pathname,
  counts,
  tasksOff,
  ink,
  hoverFollow,
  layoutIdPrefix,
  groupId,
  reduceMotion,
  onNavigate,
}: {
  leaf: NavGroupDef['items'][number];
  base: string;
  pathname: string;
  counts: AgentCounts | null;
  tasksOff: readonly string[];
  ink: SidebarInk;
  hoverFollow?: SidebarHoverFollow;
  layoutIdPrefix: string;
  groupId: string;
  reduceMotion: boolean;
  onNavigate?: () => void;
}) {
  const search = useSearchParams()?.toString() ?? '';
  const ask = useAskOptional();
  const lead = leadOfHref(leaf.to);
  const active = lead ? isSidebarLeafActive(pathname, search, leaf.to) : false;
  const count = lead ? (counts?.byLead[lead].yourTurn ?? 0) : (counts?.vcfo.yourTurn ?? 0);
  const itemId = `agents:${leaf.to}`;
  const Icon = leaf.icon;
  const className = cn(
    'relative flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
    active
      ? sidebarActiveTextClass(ink)
      : ink === 'light'
        ? cn('text-side-muted hover:text-white', !hoverFollow && 'hover:bg-side-hover')
        : cn('text-ink-muted hover:text-ink', !hoverFollow && 'hover:bg-surface-sunken'),
  );
  const face = (
    <>
      {hoverFollow ? <SidebarHoverGlass itemId={itemId} follow={hoverFollow} /> : null}
      {active ? <MotionActivePill layoutId={`${layoutIdPrefix}-${groupId}-leaf-active`} reduced={reduceMotion} className={sidebarPillClass(ink)} /> : null}
      <Icon className="relative z-10 h-4 w-4 flex-none" />
      <span className="relative z-10 min-w-0 flex-1 truncate leading-tight">{leaf.label}</span>
      <SidebarNavCountBadge count={count} ink={ink} />
    </>
  );

  if (!lead) {
    // VCFO: the Ask VCFO chat pop-up when Ask is on here, else the Ask page.
    return ask?.enabled ? (
      <button
        type="button"
        className={className}
        onClick={() => {
          ask.setOpen(true);
          onNavigate?.();
        }}
        {...(hoverFollow ? sidebarHoverAttrs(itemId) : undefined)}
      >
        {face}
      </button>
    ) : (
      <Link href={leaf.to} onClick={onNavigate} className={className} {...(hoverFollow ? sidebarHoverAttrs(itemId) : undefined)}>
        {face}
      </Link>
    );
  }

  return (
    <LeadWorkersHover lead={lead} base={base} counts={counts} tasksOff={tasksOff} onNavigate={onNavigate}>
      <Link
        href={leaf.to}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={className}
        {...(hoverFollow ? sidebarHoverAttrs(itemId) : undefined)}
      >
        {face}
      </Link>
    </LeadWorkersHover>
  );
}

export function SidebarAgentsGroup({
  group,
  expanded,
  pathname,
  layoutIdPrefix,
  onNavigate,
  ink = 'dark',
  hoverFollow,
  stacked = false,
}: {
  group: NavGroupDef;
  expanded: boolean;
  pathname: string;
  layoutIdPrefix: string;
  onNavigate?: () => void;
  ink?: SidebarInk;
  hoverFollow?: SidebarHoverFollow;
  stacked?: boolean;
}) {
  const { counts } = useAgentCounts();
  const settings = useAgentSettingsPage();
  const tasksOff = settings.data?.settings.tasksOff ?? [];
  const osReduce = Boolean(useReducedMotion());
  const sectionActive = Boolean(group.activeAlso?.test(pathname));
  const waiting = counts?.total.yourTurn ?? 0;
  const base = group.id.slice(group.id.indexOf(':') + 1);

  return (
    <SidebarNavDisclosure
      id={group.id}
      label={group.label}
      icon={group.icon}
      iconTone={group.iconTone}
      sidebarExpanded={expanded}
      sectionActive={sectionActive}
      layoutIdPrefix={layoutIdPrefix}
      ink={ink}
      hoverFollow={hoverFollow}
      hoverKey={`group:${group.id}`}
      onNavigate={onNavigate}
      stacked={stacked}
      defaultOpen
      flyoutOnHover
      badge={waiting}
      countSlot={<SidebarNavCountBadge count={waiting} hot ink={ink} />}
      railSlot={<SidebarRailUrgentBadge count={waiting} ink={ink} />}
      panel={({ showRail, ink: panelInk, onNavigate: panelNav, hoverFollow: panelHover, open }) => (
        <SidebarNavGroupRail showRail={showRail} ink={panelInk}>
          <m.div className="grid py-0.5 pr-0.5" variants={sidebarPanelStagger} initial={false} animate={open ? 'show' : 'hidden'}>
            {group.items.map((leaf) => (
              <m.div key={leaf.to} variants={fadeOpacity}>
                <AgentsRow
                  leaf={leaf}
                  base={base}
                  pathname={pathname}
                  counts={counts}
                  tasksOff={tasksOff}
                  ink={panelInk}
                  hoverFollow={panelHover}
                  layoutIdPrefix={layoutIdPrefix}
                  groupId={group.id}
                  reduceMotion={osReduce || !showRail}
                  onNavigate={panelNav}
                />
              </m.div>
            ))}
          </m.div>
        </SidebarNavGroupRail>
      )}
    />
  );
}
