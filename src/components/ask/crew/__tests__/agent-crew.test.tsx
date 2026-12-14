import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { closeCrew, handTo, newCrew, type AgentCrew } from '@/lib/ask/agent/crew';
import { AgentCrewPanel, crewName, railPercent, spanText } from '../AgentCrew';

const T0 = new Date('2026-12-13T05:00:00Z');
const at = (s: number) => new Date(T0.getTime() + s * 1000);

function working(): AgentCrew {
  return handTo(handTo(newCrew(), 'intake', 1, T0), 'applicability', 2, at(4));
}

describe('AgentCrewPanel', () => {
  it('shows all six agents in a row, the one holding the work, and what it is doing', () => {
    const { container } = render(<AgentCrewPanel crew={working()} />);
    const nodes = [...container.querySelectorAll('[data-agent]')].map((n) => n.getAttribute('data-agent'));
    expect(nodes).toEqual(['vcfo', 'intake', 'applicability', 'calendar', 'drafter', 'reporter']);
    expect(container.querySelector('[data-agent="applicability"]')?.getAttribute('data-mood')).toBe('working');
    expect(container.querySelector('[data-agent="applicability"]')?.className).toContain('acp-node-active');
    expect(container.querySelector('[data-agent="intake"]')?.getAttribute('data-mood')).toBe('speaking');
    expect(container.querySelector('[data-agent="vcfo"]')?.getAttribute('data-mood')).toBe('done');
    expect(container.querySelector('[data-agent="calendar"]')?.className).toContain('acp-node-dim');
    expect(screen.getByTestId('ask-agent-crew-line').textContent).toBe('Applicability: Checking which laws apply');
    expect(screen.getByTestId('ask-agent-crew-meta').textContent).toBe('2 agents · 4s');
  });

  it('slides a packet with what was handed from the giver to the taker', () => {
    render(<AgentCrewPanel crew={working()} />);
    const packet = screen.getByTestId('ask-agent-crew-packet');
    expect(packet.textContent).toBe('client details');
    expect(packet.style.getPropertyValue('--acp-from')).toBe(`${railPercent('intake')}%`);
    expect(packet.style.getPropertyValue('--acp-to')).toBe(`${railPercent('applicability')}%`);
  });

  it('lists who handed what to whom, with the time from the start, the newest one live', () => {
    render(<AgentCrewPanel crew={working()} />);
    const items = [...screen.getByTestId('ask-agent-crew-log').querySelectorAll('li')];
    expect(items.map((li) => li.textContent)).toEqual(['VCFO hands the plan to Intake0s', 'Intake hands client details to Applicability4s']);
    expect(items[1]?.className).toContain('acp-step-live');
    expect(items[0]?.className).not.toContain('acp-step-live');
  });

  it('shows the newest six steps and opens the earlier ones on request', () => {
    let crew = newCrew();
    const order = ['intake', 'applicability', 'calendar', 'drafter', 'intake', 'calendar', 'drafter', 'reporter'] as const;
    order.forEach((a, i) => (crew = handTo(crew, a, i + 1, at(i))));
    render(<AgentCrewPanel crew={crew} />);
    const log = screen.getByTestId('ask-agent-crew-log');
    expect(log.querySelectorAll('li')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 earlier steps' }));
    expect(log.querySelectorAll('li')).toHaveLength(8);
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
  });
});

describe('crew helpers', () => {
  it('names agents shortly, places them left to right, and writes short times', () => {
    expect(crewName('applicability')).toBe('Applicability');
    expect(crewName('vcfo')).toBe('VCFO');
    expect(railPercent('vcfo')).toBeLessThan(railPercent('reporter'));
    expect(spanText(14.2)).toBe('14s');
    expect(spanText(65)).toBe('1:05');
  });
});
