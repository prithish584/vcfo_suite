import { describe, expect, it } from 'vitest';
import { closeCrew, CREW_LOG_MAX, crewAfterTurn, crewAgentForTool, crewOfState, crewViewEnabled, handTo, newCrew } from './crew';

const NOW = new Date('2026-12-13T05:00:00Z');

describe('crewAgentForTool', () => {
  it('gives each kind of read to the agent that owns it', () => {
    expect(crewAgentForTool({ kind: 'read', source: 'clients.profile', name: 'getClientProfile' })).toBe('intake');
    expect(crewAgentForTool({ kind: 'read', source: 'obligations', name: 'listObligations' })).toBe('applicability');
    expect(crewAgentForTool({ kind: 'read', source: 'deadlines', name: 'listOverdueAndDueSoon' })).toBe('calendar');
    expect(crewAgentForTool({ kind: 'read', source: 'reports', name: 'profitabilityReport' })).toBe('reporter');
    expect(crewAgentForTool({ kind: 'read', source: 'queryRecords', name: 'queryRecords' })).toBe('intake');
  });

  it('gives writes to the Drafter, or Calendar for tasks and dates; memory stays where it is', () => {
    expect(crewAgentForTool({ kind: 'action', source: 'engagements.update', name: 'do_engagements_update' })).toBe('drafter');
    expect(crewAgentForTool({ kind: 'action', source: 'tasks.create', name: 'do_tasks_create' })).toBe('calendar');
    expect(crewAgentForTool({ kind: 'memory', source: 'memory', name: 'recall' })).toBeNull();
  });
});

describe('hand-offs', () => {
  it('records a hand-off only when the work changes hands', () => {
    const a = handTo(newCrew(), 'intake', 1, NOW);
    expect(a.handoffs).toEqual([{ from: 'vcfo', to: 'intake', label: 'the plan', turn: 1, at: NOW.toISOString() }]);
    expect(handTo(a, 'intake', 2, NOW)).toBe(a);
    expect(handTo(a, null, 2, NOW)).toBe(a);
  });

  it('closes through the Reporter back to VCFO, and reopens if the work goes on', () => {
    const closed = closeCrew(handTo(undefined, 'calendar', 1, NOW), 2, NOW);
    expect(closed.done).toBe(true);
    expect(closed.active).toBe('vcfo');
    expect(closed.handoffs.map((h) => `${h.from}>${h.to}`)).toEqual(['vcfo>calendar', 'calendar>vcfo', 'vcfo>reporter', 'reporter>vcfo']);
    expect(handTo(closed, 'reporter', 3, NOW).done).toBeUndefined();
  });

  it('sends work between two agents back through VCFO, the lead (hub and spoke)', () => {
    const crew = handTo(handTo(newCrew(), 'intake', 1, NOW), 'calendar', 2, NOW);
    expect(crew.active).toBe('calendar');
    expect(crew.handoffs.map((h) => `${h.from}>${h.to}:${h.label}`)).toEqual([
      'vcfo>intake:the plan',
      'intake>vcfo:client details',
      'vcfo>calendar:the plan',
    ]);
  });

  it('reads a turn in order: tools, then the plan or the answer', () => {
    const crew = crewAfterTurn(
      undefined,
      [{ kind: 'read', source: 'clients', name: 'getClient' }, { kind: 'memory', source: 'memory', name: 'recall' }, { kind: 'plan' }],
      1,
      NOW,
    );
    expect(crew.handoffs.map((h) => `${h.from}>${h.to}`)).toEqual(['vcfo>intake', 'intake>vcfo']);
    expect(crewAfterTurn(crew, [], 2, NOW)).toBe(crew);
    expect(crewAfterTurn(crew, [{ kind: 'answer' }], 2, NOW).done).toBe(true);
  });

  it('keeps only the newest hand-offs', () => {
    let crew = newCrew();
    for (let i = 0; i < CREW_LOG_MAX + 10; i++) crew = handTo(crew, i % 2 ? 'intake' : 'calendar', i, NOW);
    expect(crew.handoffs).toHaveLength(CREW_LOG_MAX);
  });
});

describe('the crew view switch and state', () => {
  it('is on unless ASK_AGENT_CREW_VIEW is off', () => {
    expect(crewViewEnabled({})).toBe(true);
    expect(crewViewEnabled({ ASK_AGENT_CREW_VIEW: 'on' })).toBe(true);
    expect(crewViewEnabled({ ASK_AGENT_CREW_VIEW: ' OFF ' })).toBe(false);
  });

  it('reads the crew from a run state, and nothing from a drop or an older run', () => {
    const crew = handTo(undefined, 'intake', 1, NOW);
    expect(crewOfState({ agent: { crew } })).toEqual(crew);
    expect(crewOfState({ agent: { messages: [] } })).toBeNull();
    expect(crewOfState({ files: [] })).toBeNull();
    expect(crewOfState(null)).toBeNull();
  });
});
