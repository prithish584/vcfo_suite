'use client';

import { useMemo, type ReactNode } from 'react';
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
import { homeWidgetsFor, type HomeWidgetDef, type HomeWidgetId } from '@/lib/home/widgets';
import type { SuperInsights } from '@/lib/super/super-insights-model';

/**
 * ONE HOME (docs/specs/access-control/ONE-APP.md, P5): the same board of cards for every staff
 * person. The cards come from `homeWidgetsFor`, so a person sees only the cards whose module they
 * hold, in their role's default order. Each card loads its own data.
 */
export default function HomeBoard({ onClassic }: { onClassic?: () => void }) {
  const { user } = useApp();
  const access = useMyAccess();
  const widgets = useMemo(() => homeWidgetsFor(access.holder), [access.holder]);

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
          {onClassic ? (
            <Button variant="outline" onClick={onClassic}>
              Back to the old Home
            </Button>
          ) : null}
        </DashHero>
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
