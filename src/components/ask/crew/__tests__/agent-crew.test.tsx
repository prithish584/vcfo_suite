import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { closeCrew, handTo, newCrew, type AgentCrew } from '@/lib/ask/agent/crew';
import { AgentCrewPanel, BRANCHES, branchPercent, crewName, nodeStates, spanText } from '../AgentCrew';

const T0 = new Date('2026-12-13T05:00:00Z');
const at = (s: number) => new Date(T0.getTime() + s * 1000);

function working(): AgentCrew {
  return handTo(handTo(newCrew(), 'intake', 1, T0), 'applicability', 2, at(4));
}

describe('AgentCrewPanel', () => {
  it('draws VCFO on top as the lead and the five agents under it, each with its own state', () => {
    const { container } = render(<AgentCrewPanel crew={working()} />);
    const hub = container.querySelector('[data-agent="vcfo"]');
    expect(hub?.className).toContain('acp-hub');
    const branches = [...container.querySelectorAll('.acp-branch')].map((n) => n.getAttribute('data-agent'));
    expect(branches).toEqual(['intake', 'applicability', 'calendar', 'drafter', 'reporter']);
    expect(container.querySelector('[data-agent="applicability"]')?.getAttribute('data-state')).toBe('working');
    expect(container.querySelector('[data-agent="applicability"]')?.className).toContain('acp-node-active');
    expect(container.querySelector('[data-agent="intake"]')?.getAttribute('data-state')).toBe('done');
    expect(container.querySelector('[data-agent="calendar"]')?.getAttribute('data-state')).toBe('idle');
    expect(container.querySelector('[data-agent="calendar"]')?.className).toContain('acp-node-idle');
    expect(hub?.getAttribute('data-state')).toBe('leading');
    expect(container.querySelector('[data-agent="intake"] .acp-sub')?.textContent).toBe('Done');
    expect(container.querySelector('[data-agent="calendar"] .acp-sub')?.textContent).toBe('Idle');
    expect(container.querySelector('[data-wire="applicability"]')?.getAttribute('class')).toContain('acp-wire-working');
    expect(container.querySelector('[data-wire="calendar"]')?.getAttribute('class')).toContain('acp-wire-idle');
    expect(screen.getByTestId('ask-agent-crew-line').textContent).toBe('Applicability: Checking which laws apply');
    expect(screen.getByTestId('ask-agent-crew-meta').textContent).toBe('2 agents · 4s');
  });

  it('rides a packet with what was handed between VCFO and the agent', () => {
    render(<AgentCrewPanel crew={working()} />);
    const packet = screen.getByTestId('ask-agent-crew-packet');
    expect(packet.textContent).toBe('the plan');
    expect(packet.style.getPropertyValue('--acp-from-x')).toBe(`${branchPercent('vcfo')}%`);
    expect(packet.style.getPropertyValue('--acp-to-x')).toBe(`${branchPercent('applicability')}%`);
  });

  it('lists who handed what to whom, with the time from the start, the newest one live', () => {
    render(<AgentCrewPanel crew={working()} />);
    const items = [...screen.getByTestId('ask-agent-crew-log').querySelectorAll('li')];
    expect(items.map((li) => li.textContent)).toEqual([
      'VCFO hands the plan to Intake0s',
      'Intake hands client details to VCFO4s',
      'VCFO hands the plan to Applicability4s',
    ]);
    expect(items[2]?.className).toContain('acp-step-live');
    expect(items[0]?.className).not.toContain('acp-step-live');
  });

  it('shows the newest six steps and opens the earlier ones on request', () => {
    let crew = newCrew();
    const order = ['intake', 'applicability', 'calendar', 'drafter', 'intake', 'calendar', 'drafter', 'reporter'] as const;
    order.forEach((a, i) => (crew = handTo(crew, a, i + 1, at(i))));
    render(<AgentCrewPanel crew={crew} />);
    const log = screen.getByTestId('ask-agent-crew-log');
    // 8 moves through VCFO make 15 hand-offs: the newest 6 show, 9 wait behind the button.
    expect(log.querySelectorAll('li')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Show 9 earlier steps' }));
    expect(log.querySelectorAll('li')).toHaveLength(15);
  });

  it('stays settled when the answer is back with VCFO: no packet, no pulse, and it can be folded', () => {
    const { container } = render(<AgentCrewPanel crew={closeCrew(working(), 3, at(9))} />);
    expect(screen.getByTestId('ask-agent-crew').getAttribute('data-done')).toBe('true');
    expect(screen.getByTestId('ask-agent-crew-line').textContent).toBe('The answer is back with VCFO');
    expect(screen.getByTestId('ask-agent-crew-meta').textContent).toBe('3 agents · 9s');
    expect(screen.queryByTestId('ask-agent-crew-packet')).toBeNull();
    expect(container.querySelector('.acp-step-live')).toBeNull();
    expect(container.querySelector('[data-agent="vcfo"]')?.getAttribute('data-mood')).toBe('done');
    expect(container.querySelector('[data-agent="drafter"]')?.getAttribute('data-mood')).toBe('idle');
    expect(container.querySelector('[data-agent="vcfo"]')?.getAttribute('data-state')).toBe('done');
    expect(container.querySelector('[data-agent="reporter"]')?.getAttribute('data-state')).toBe('done');
    expect(container.querySelector('[data-agent="drafter"]')?.getAttribute('data-state')).toBe('idle');
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByTestId('ask-agent-crew-log')).toBeNull();
    expect(screen.getByTestId('ask-agent-crew-line').textContent).toBe('The answer is back with VCFO');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByTestId('ask-agent-crew-log')).toBeTruthy();
  });
});

describe('AgentCrewPanel on a message', () => {
  it('reads as paused, with nothing moving, when the run stopped for the person part way', () => {
    const { container } = render(<AgentCrewPanel crew={working()} settled />);
    expect(screen.getByTestId('ask-agent-crew').getAttribute('data-settled')).toBe('true');
    expect(screen.getByTestId('ask-agent-crew-line').textContent).toBe('Paused with Applicability: waiting for you');
    expect(screen.queryByTestId('ask-agent-crew-packet')).toBeNull();
    expect(container.querySelector('.acp-step-live')).toBeNull();
    expect(container.querySelector('.acp-node-active')).toBeNull();
    expect(container.querySelector('[data-agent="applicability"]')?.getAttribute('data-state')).toBe('waiting');
  });
});

describe('crew helpers', () => {
  it('names agents shortly, puts VCFO in the middle and the five agents left to right, and writes short times', () => {
    expect(crewName('applicability')).toBe('Applicability');
    expect(crewName('vcfo')).toBe('VCFO');
    expect(BRANCHES).toEqual(['intake', 'applicability', 'calendar', 'drafter', 'reporter']);
    expect(branchPercent('vcfo')).toBe(50);
    expect(branchPercent('intake')).toBe(10);
    expect(branchPercent('reporter')).toBe(90);
    expect(spanText(14.2)).toBe('14s');
    expect(spanText(65)).toBe('1:05');
  });

  it('marks the lead as planning when it holds the work, and done when the answer is back', () => {
    expect(nodeStates(newCrew()).vcfo).toBe('working');
    expect(nodeStates(closeCrew(working(), 3, at(9))).vcfo).toBe('done');
  });
});
