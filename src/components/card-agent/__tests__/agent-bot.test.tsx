import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AgentBot } from '@/components/card-agent/AgentBot';
import { Robot } from '@/components/card-agent/Robot';
import { AgentsAvatar } from '@/components/agents/agent-faces';
import { AGENT_FAMILY, AGENT_KINDS, agentAccent, agentKindOf, type AgentKind } from '@/lib/card-agents/agent-kinds';
import { cardTasksFor, toCardAgentInfo } from '@/lib/card-agents/card-agents';
import { allSubAgents } from '@/lib/assist-agents/catalog';

describe('AgentBot', () => {
  it('draws the agent mascot on its kind chassis, small and flat in lists', () => {
    const { container } = render(<AgentBot kind="gst" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('class')).toContain('am-head');
    expect(svg.getAttribute('data-kind')).toBe('gst');
    expect(svg.getAttribute('data-chassis')).toBe(AGENT_KINDS.gst.chassis);
    expect(svg.querySelectorAll('.am-bar')).toHaveLength(3);
    // Decoration without a label.
    expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('gives the registration kinds a role badge in the kind accent, and the onboarding family none', () => {
    const kinds = Object.keys(AGENT_KINDS) as AgentKind[];
    for (const kind of kinds) {
      const { container, unmount } = render(<AgentBot kind={kind} />);
      const badge = container.querySelector('.am-role');
      if (AGENT_FAMILY.includes(kind)) {
        expect(badge, kind).toBeNull();
      } else {
        expect(badge!.getAttribute('data-glyph')).toBe(AGENT_KINDS[kind].glyph);
        expect(badge!.querySelector('circle[r="17"]')!.getAttribute('fill')).toBe(agentAccent(kind));
      }
      unmount();
    }
  });

  it('draws the onboarding family on six different chassis', () => {
    expect(new Set(AGENT_FAMILY.map((k) => AGENT_KINDS[k].chassis)).size).toBe(6);
  });

  it('gives each registration kind its own accent and glyph', () => {
    const kinds: AgentKind[] = ['intake', 'drafter', 'reporter', 'gst', 'pf-esi', 'msme', 'pt', 'shops', 'lut'];
    expect(new Set(kinds.map((k) => AGENT_KINDS[k].token)).size).toBe(kinds.length);
    expect(new Set(kinds.map((k) => AGENT_KINDS[k].glyph)).size).toBe(kinds.length);
    for (const k of kinds) expect(AGENT_KINDS[k].token).toMatch(/^agent-/);
  });

  it('shows the states: working climbs the bars, review shows an amber mark, error a red one', () => {
    const { container, rerender } = render(<AgentBot kind="lut" />);
    expect(container.querySelector('.am-mark')).toBeNull();
    rerender(<AgentBot kind="lut" state="working" />);
    expect(container.querySelector('svg')!.getAttribute('class')).toContain('am-working');
    rerender(<AgentBot kind="lut" state="review" />);
    expect(container.querySelector('.am-mark')!.getAttribute('fill')).toBe('oklch(var(--warning-mid))');
    rerender(<AgentBot kind="lut" state="error" />);
    expect(container.querySelector('.am-mark')!.getAttribute('fill')).toBe('oklch(var(--danger-mid))');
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

  it('draws other agents as the mascot in their lead colour, on a chassis of their own', () => {
    const { container } = render(<Robot color="oklch(var(--data-2))" agentId="spice-a" size={36} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-kind')).toBeNull();
    expect(svg.getAttribute('data-chassis')).not.toBeNull();
    expect(container.innerHTML).toContain('oklch(var(--data-2))');
  });

  it('draws Ask VCFO as the VCFO host', () => {
    const { container } = render(<Robot color="oklch(var(--brand))" agentId="ask-vcfo" size={24} />);
    expect(container.querySelector('svg')!.getAttribute('data-kind')).toBe('vcfo');
    expect(container.querySelector('svg')!.getAttribute('data-chassis')).toBe('host');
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
  it('is the VCFO host mascot with the group badge', () => {
    const { container } = render(<AgentsAvatar />);
    expect(container.querySelector('svg')!.getAttribute('data-kind')).toBe('agents');
    expect(container.querySelector('.am-role')!.getAttribute('data-glyph')).toBe('grid');
  });
});
