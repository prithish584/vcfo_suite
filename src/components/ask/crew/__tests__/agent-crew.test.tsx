import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { closeCrew, handTo, newCrew, type AgentCrew } from '@/lib/ask/agent/crew';
import { AgentCrewPanel, crewName, wirePath } from '../AgentCrew';

const NOW = new Date('2026-12-13T05:00:00Z');

function working(): AgentCrew {
  return handTo(handTo(newCrew(), 'intake', 1, NOW), 'applicability', 2, NOW);
}

describe('AgentCrewPanel', () => {
  it('shows all six agents, the one holding the work, and what it is doing', () => {
    const { container } = render(<AgentCrewPanel crew={working()} />);
    const nodes = [...container.querySelectorAll('[data-agent]')].map((n) => n.getAttribute('data-agent'));
    expect(nodes).toEqual(['vcfo', 'intake', 'applicability', 'calendar', 'drafter', 'reporter']);
    expect(container.querySelector('[data-agent="applicability"]')?.getAttribute('data-mood')).toBe('working');
    expect(container.querySelector('[data-agent="intake"]')?.getAttribute('data-mood')).toBe('speaking');
    expect(container.querySelector('[data-agent="vcfo"]')?.getAttribute('data-mood')).toBe('done');
    expect(container.querySelector('[data-agent="calendar"]')?.className).toContain('acp-node-dim');
    expect(screen.getByTestId('ask-agent-crew-line').textContent).toBe('Applicability: Checking which laws apply');
  });

  it('lights a wire per hand-off, animates the newest, and flies a packet with what was handed', () => {
    const { container } = render(<AgentCrewPanel crew={working()} />);
    const wires = [...container.querySelectorAll('[data-wire]')];
    expect(wires.map((w) => w.getAttribute('data-wire'))).toEqual(['vcfo>intake', 'intake>applicability']);
    expect(wires[1]?.getAttribute('class')).toContain('acp-wire-live');
    expect(wires[0]?.getAttribute('class')).not.toContain('acp-wire-live');
    expect(screen.getByTestId('ask-agent-crew-packet').textContent).toBe('client details');
  });

  it('logs who handed what to whom', () => {
    render(<AgentCrewPanel crew={working()} />);
    const items = [...screen.getByTestId('ask-agent-crew-log').querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['VCFOhands the plan to Intake', 'Intakehands client details to Applicability']);
  });

  it('settles when the answer is back with VCFO: no packet, no moving wire', () => {
    const { container } = render(<AgentCrewPanel crew={closeCrew(working(), 3, NOW)} />);
    expect(screen.getByTestId('ask-agent-crew-line').textContent).toBe('The answer is back with VCFO');
    expect(screen.queryByTestId('ask-agent-crew-packet')).toBeNull();
    expect(container.querySelector('.acp-wire-live')).toBeNull();
    expect(container.querySelector('[data-agent="vcfo"]')?.getAttribute('data-mood')).toBe('done');
    expect(container.querySelector('[data-agent="drafter"]')?.getAttribute('data-mood')).toBe('idle');
  });
});

describe('crew helpers', () => {
  it('names agents shortly and arcs the return wire over the top', () => {
    expect(crewName('applicability')).toBe('Applicability');
    expect(crewName('vcfo')).toBe('VCFO');
    expect(wirePath('reporter', 'vcfo')).toMatch(/C920 0 90 0/);
  });
});
