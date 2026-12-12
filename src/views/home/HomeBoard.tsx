'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/context/AppContext';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { DashHero } from '@/components/dash/DashHero';
import { Button } from '@/components/ui/button';
import { MyDayCard } from '@/views/my-day/MyDayCard';
import { FirmProjectsPanel } from '@/views/admin/FirmProjectsPanel';
import { BoardMeetingsCard } from '@/views/board-meetings/BoardMeetingsCard';
import { TeamTodosPanel } from '@/components/staff/TeamTodosPanel';
import { ComplianceMonthCard } from '@/components/metrics/practice-cards';
import { usePracticeMetrics } from '@/components/metrics/use-metrics';
import { EscalationsPanel } from '@/components/super/escalations/EscalationsPanel';
import { SuperPracticeCards, SuperTopRisks } from '@/components/super/overview/SuperPracticeCards';
import { SuperPracticeAreasPanel } from '@/components/super/overview/SuperPracticeAreasPanel';
import { SuperTeamLoadPanel } from '@/components/super/overview/SuperTeamLoadPanel';
import { useSuperInsights } from '@/views/super/use-super-insights';
import { useMyAccess } from '@/hooks/use-my-access';
import { internFirstName, internGreeting, internGreetingHour } from '@/lib/intern/intern-work';
import { DEFAULT_HOME_LAYOUTS, availableHomeWidgets, homeWidgetsFor, isHomeRole, type HomeWidgetDef, type HomeWidgetId } from '@/lib/home/widgets';
import { hideCard, moveCard, readHomeLayout, showCard, writeHomeLayout } from '@/lib/home/layout-prefs';
import type { SuperInsights } from '@/lib/super/super-insights-model';

/**
 * ONE HOME (docs/specs/access-control/ONE-APP.md, P5): the same board of cards for every staff
 * person. The cards come from `homeWidgetsFor`, so a person sees only the cards whose module they
 * hold, in their role's default order. Each card loads its own data.
 */
export default function HomeBoard({ onClassic }: { onClassic?: () => void }) {
  const { user } = useApp();
  const access = useMyAccess();
  // P7: the person's own layout, kept in this browser; null means the role's default.
  const [layout, setLayout] = useState<string[] | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (user?.id) setLayout(readHomeLayout(user.id));
  }, [user?.id]);
  const widgets = useMemo(() => homeWidgetsFor(access.holder, layout), [access.holder, layout]);
  const saveLayout = (next: string[] | null) => {
    setLayout(next);
    if (user?.id) writeHomeLayout(user.id, next);
  };

  const greeting = useMemo(() => {
    const first = internFirstName(user?.name ?? '');
    const greet = internGreeting(internGreetingHour(new Date()));
    return first ? `Good ${greet}, ${first}` : 'Today';
  }, [user?.name]);

  const main = widgets.filter((w) => w.column === 'main');
  const side = widgets.filter((w) => w.column === 'side');

  return (
    <PageTransition>
      <SEO title="Today — VCFO Suite" description="Your cards for today." path="/app/home" />
      <div className="flex flex-col gap-5">
        <DashHero title={greeting}>
          <Button variant="outline" onClick={() => setEditing((v) => !v)}>
            {editing ? 'Done' : 'Edit cards'}
          </Button>
          {onClassic ? (
            <Button variant="outline" onClick={onClassic}>
              Back to the old Home
            </Button>
          ) : null}
        </DashHero>
        {editing && access.ready ? (
          <CardEditor
            role={access.holder?.role}
            available={availableHomeWidgets(access.holder)}
            shown={widgets.map((w) => w.id)}
            onChange={saveLayout}
          />
        ) : null}
        {!access.ready ? (
          <Shapes count={2} />
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-5">
              {main.map((w) => (
                <Widget key={w.id} def={w} />
              ))}
            </div>
            <div className="flex min-w-0 flex-col gap-5">
              {side.map((w) => (
                <Widget key={w.id} def={w} />
              ))}
            </div>
          </div>
        )}
      </div>
    </PageTransition>
  );
}

/** The staff base each role's links use (the firm calendar for the owner is the admin one). */
function homeBase(role: string | undefined): string {
  if (role === 'manager') return '/app/manager';
  if (role === 'intern') return '/app/lead';
  return '/app/admin';
}

function Widget({ def }: { def: HomeWidgetDef }) {
  const render = WIDGETS[def.id];
  return <>{render()}</>;
}

const WIDGETS: Record<HomeWidgetId, () => ReactNode> = {
  firm_pulse: () => <InsightsCard render={(i) => <SuperPracticeCards insights={i} />} count={3} />,
  my_day: () => <MyDayCard />,
  clients: () => <FirmProjectsPanel title="Clients" />,
  practice_areas: () => <InsightsCard render={(i) => <SuperPracticeAreasPanel insights={i} />} />,
  escalations: () => <EscalationsCard />,
  top_risks: () => <InsightsCard render={(i) => <SuperTopRisks insights={i} />} />,
  team_load: () => <InsightsCard render={(i) => <SuperTeamLoadPanel insights={i} />} />,
  compliance_month: () => <ComplianceCard />,
  board_meetings: () => <BoardMeetingsCard />,
  team_todos: () => <TeamTodosCard />,
};

/** A card drawn from the firm insights read; grey shapes while it loads, nothing if it fails. */
function InsightsCard({ render, count = 1 }: { render: (insights: SuperInsights) => ReactNode; count?: number }) {
  const query = useSuperInsights();
  if (query.isPending) return <Shapes count={count} />;
  if (!query.data) return null;
  return <>{render(query.data)}</>;
}

function EscalationsCard() {
  const { user } = useApp();
  const canResolve = user?.role === 'super_admin' || user?.role === 'admin';
  return <EscalationsPanel canResolve={canResolve} limit={6} />;
}

function ComplianceCard() {
  const { user } = useApp();
  const practice = usePracticeMetrics();
  return <ComplianceMonthCard practice={practice.data} loading={practice.isPending} base={homeBase(user?.role)} />;
}

function TeamTodosCard() {
  const { user } = useApp();
  return user ? <TeamTodosPanel userId={user.id} /> : null;
}

function Shapes({ count }: { count: number }) {
  return (
    <div className={count > 1 ? 'grid grid-cols-1 gap-5 md:grid-cols-3' : undefined} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="block h-[220px] animate-pulse rounded-md bg-surface-sunken" />
      ))}
    </div>
  );
}

/**
 * P7: the person picks their cards. Each card the person may see can be shown or hidden and moved
 * up or down. "Use the default" goes back to the role's layout.
 */
function CardEditor({
  role,
  available,
  shown,
  onChange,
}: {
  role: string | undefined;
  available: HomeWidgetDef[];
  shown: HomeWidgetId[];
  onChange: (layout: string[] | null) => void;
}) {
  const hidden = available.filter((w) => !shown.includes(w.id));
  const byId = new Map(available.map((w) => [w.id, w]));
  const rows = [...shown.map((id) => byId.get(id)).filter((w): w is HomeWidgetDef => Boolean(w)), ...hidden];
  const fallback = isHomeRole(role) ? DEFAULT_HOME_LAYOUTS[role] : [];
  return (
    <DashSection title="Your cards" meta="Kept in this browser">
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {rows.map((w) => {
          const on = shown.includes(w.id);
          const at = shown.indexOf(w.id);
          return (
            <li key={w.id} className="flex items-center gap-2 text-[13.5px] text-ink">
              <Checkbox
                checked={on}
                aria-label={`Show ${w.title}`}
                onCheckedChange={(v) => onChange(v === true ? showCard(shown, w.id) : hideCard(shown, w.id))}
              />
              <span className="flex-1">{w.title}</span>
              <Button variant="ghost" size="icon" aria-label={`Move ${w.title} up`} disabled={!on || at === 0} onClick={() => onChange(moveCard(shown, w.id, -1))}>
                <ArrowUp aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Move ${w.title} down`}
                disabled={!on || at === shown.length - 1}
                onClick={() => onChange(moveCard(shown, w.id, 1))}
              >
                <ArrowDown aria-hidden />
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="mt-3">
        <Button variant="outline" onClick={() => onChange(null)} disabled={fallback.length === 0}>
          Use the default
        </Button>
      </div>
    </DashSection>
  );
}
