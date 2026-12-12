import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AgentBot } from '@/components/card-agent/AgentBot';
import { Robot } from '@/components/card-agent/Robot';
import { AgentsAvatar } from '@/components/agents/agent-faces';
import { AGENT_KINDS, agentAccent, agentKindOf, type AgentKind } from '@/lib/card-agents/agent-kinds';
import { cardTasksFor, toCardAgentInfo } from '@/lib/card-agents/card-agents';
import { allSubAgents } from '@/lib/assist-agents/catalog';

describe('AgentBot', () => {
  it('draws the shared head: 24 grid, 2px currentColor stroke, transparent fill, two square eyes, an antenna dot', () => {
    const { container } = render(<AgentBot kind="gst" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.getAttribute('fill')).toBe('none');
    const head = svg.querySelector('rect[rx="3.5"]')!;
    expect(head.getAttribute('stroke')).toBe('currentColor');
    expect(head.getAttribute('stroke-width')).toBe('2');
    expect(head.getAttribute('fill')).toBeNull();
    expect(svg.querySelectorAll('rect[width="2.8"][height="2.8"]')).toHaveLength(2);
    expect(svg.querySelector('.ab-dot')!.getAttribute('fill')).toBe('oklch(var(--agent-green))');
    // Decoration without a label.
    expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('fills the role badge with the kind accent and draws its glyph', () => {
    const kinds = Object.keys(AGENT_KINDS) as AgentKind[];
    for (const kind of kinds) {
      const { container, unmount } = render(<AgentBot kind={kind} />);
      const badge = container.querySelector('circle[cx="18.5"][r="5"]')!;
      expect(badge.getAttribute('fill')).toBe(agentAccent(kind));
      expect(container.querySelector('.ab-glyph')!.getAttribute('data-glyph')).toBe(AGENT_KINDS[kind].glyph);
      unmount();
    }
  });

  it('gives each registration kind its own accent and glyph', () => {
    const kinds: AgentKind[] = ['intake', 'drafter', 'reporter', 'gst', 'pf-esi', 'msme', 'pt', 'shops', 'lut'];
    expect(new Set(kinds.map((k) => AGENT_KINDS[k].token)).size).toBe(kinds.length);
    expect(new Set(kinds.map((k) => AGENT_KINDS[k].glyph)).size).toBe(kinds.length);
    for (const k of kinds) expect(AGENT_KINDS[k].token).toMatch(/^agent-/);
  });

  it('shows the states: working pulses the dot, review rings amber, error rings red', () => {
    const { container, rerender } = render(<AgentBot kind="lut" />);
    expect(container.querySelector('.ab-ring')).toBeNull();
    rerender(<AgentBot kind="lut" state="working" />);
    expect(container.querySelector('svg')!.getAttribute('class')).toContain('ab-working');
    rerender(<AgentBot kind="lut" state="review" />);
    expect(container.querySelector('.ab-ring')!.getAttribute('stroke')).toBe('oklch(var(--warning-mid))');
    rerender(<AgentBot kind="lut" state="error" />);
    expect(container.querySelector('.ab-ring')!.getAttribute('stroke')).toBe('oklch(var(--danger-mid))');
    expect(container.querySelector('.ab-dot')!.getAttribute('fill')).toBe('oklch(var(--danger-mid))');
  });

  it('is an image with a name when labelled', () => {
    render(<AgentBot kind="msme" label="MSME Agent" />);
    expect(screen.getByRole('img', { name: 'MSME Agent' })).toBeInTheDocument();
  });
});

describe('Robot uses the agent avatar for the registration agents', () => {
  it('draws AgentBot for a registration task, in its kind colour, not the lead colour', () => {
    const { container } = render(<Robot color="oklch(var(--data-4))" agentId="gst-reg-01" mood="working" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-kind')).toBe('gst');
    expect(svg.getAttribute('data-state')).toBe('working');
    expect(container.innerHTML).not.toContain('--data-4');
  });

  it('keeps the older character for agents outside the registrations', () => {
    const { container } = render(<Robot color="oklch(var(--data-2))" agentId="spice-a" />);
    expect(container.querySelector('svg')!.getAttribute('data-kind')).toBeNull();
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 64 64');
  });

  it('maps every registration step task to a kind, and GST and LUT apart', () => {
    const regTasks = allSubAgents().filter((t) => t.stepId?.startsWith('reg-'));
    expect(regTasks.length).toBeGreaterThan(10);
    for (const t of regTasks) expect(agentKindOf(t.id), t.id).not.toBeNull();
    expect(agentKindOf('gst-reg-01')).toBe('gst');
    expect(agentKindOf('lut')).toBe('lut');
    expect(agentKindOf('pf-registration')).toBe(agentKindOf('esi-registration'));
  });

  it('colours the card agent info by kind', () => {
    const [gst] = cardTasksFor({ stepId: 'reg-4' });
    const [lut] = cardTasksFor({ stepId: 'reg-5' });
    expect(toCardAgentInfo(gst!, 'prepare')).toMatchObject({ name: 'GST Agent', colour: 'oklch(var(--agent-green))' });
    expect(toCardAgentInfo(lut!, 'coming').colour).toBe('oklch(var(--agent-cyan))');
  });
});

describe('AgentsAvatar', () => {
  it('is the agent avatar with the group badge, not the plain shared robot', () => {
    const { container } = render(<AgentsAvatar />);
    expect(container.querySelector('svg')!.getAttribute('data-kind')).toBe('agents');
  });
});
