import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AgentMascot, type MascotState } from '@/components/agents/mascot/AgentMascot';
import { CHASSIS, MASCOT_CHASSIS } from '@/lib/card-agents/mascot-chassis';

describe('AgentMascot', () => {
  it('draws the small head on a square grid with no gradient ids, and the full figure with its own ids', () => {
    const { container, rerender } = render(<AgentMascot chassis="host" accent="oklch(var(--brand))" size={32} />);
    let svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('14 11 92 92');
    expect(svg.getAttribute('height')).toBe('32');
    expect(svg.getAttribute('class')).toContain('am-head');
    expect(container.querySelector('defs')).toBeNull();
    expect(container.innerHTML).not.toContain('url(#');

    rerender(<AgentMascot chassis="host" accent="oklch(var(--brand))" size={120} />);
    svg = container.querySelector('svg')!;
    expect(svg.getAttribute('class')).toContain('am-full');
    expect(svg.getAttribute('viewBox')).toBe('0 0 120 140');
    expect(container.querySelector('defs linearGradient')).not.toBeNull();
    expect(container.querySelector('.am-badge text')!.textContent).toBe('VCFO');
  });

  it('gives every chassis its own head and keeps the three VCFO bars in the visor', () => {
    const heads = new Set(MASCOT_CHASSIS.map((c) => CHASSIS[c].head.join(',')));
    expect(heads.size).toBe(MASCOT_CHASSIS.length);
    for (const chassis of MASCOT_CHASSIS) {
      const { container, unmount } = render(<AgentMascot chassis={chassis} accent="oklch(var(--agent-teal))" />);
      expect(container.querySelector('svg')!.getAttribute('data-chassis')).toBe(chassis);
      expect(container.querySelectorAll('.am-bar')).toHaveLength(3);
      expect(container.innerHTML).toContain('oklch(var(--agent-teal))');
      unmount();
    }
  });

  it('shows each state', () => {
    const at = (state: MascotState) => render(<AgentMascot chassis="dish" accent="oklch(var(--agent-coral))" state={state} />).container;
    expect(at('idle').querySelector('.am-check, .am-mark, .am-rings, .am-orbit')).toBeNull();
    expect(at('working').querySelector('svg')!.getAttribute('class')).toContain('am-working');
    expect(at('thinking').querySelector('.am-orbit')).not.toBeNull();
    expect(at('speaking').querySelectorAll('.am-rings circle')).toHaveLength(2);
    expect(at('done').querySelector('.am-check')!.getAttribute('stroke')).toBe('oklch(var(--positive-mid))');
    expect(at('review').querySelector('.am-mark')!.getAttribute('fill')).toBe('oklch(var(--warning-mid))');
    expect(at('blocked').querySelector('.am-mark')!.getAttribute('fill')).toBe('oklch(var(--warning-mid))');
    expect(at('error').querySelector('.am-mark')!.getAttribute('fill')).toBe('oklch(var(--danger-mid))');
  });

  it('draws a role badge only when given a glyph', () => {
    const { container, rerender } = render(<AgentMascot chassis="binder" accent="oklch(var(--agent-indigo))" />);
    expect(container.querySelector('.am-role')).toBeNull();
    rerender(<AgentMascot chassis="binder" accent="oklch(var(--agent-indigo))" glyph="umbrella" />);
    expect(container.querySelector('.am-role')!.getAttribute('data-glyph')).toBe('umbrella');
  });

  it('is an image with a name when labelled, decoration otherwise', () => {
    const { container } = render(<AgentMascot chassis="flag" accent="oklch(var(--agent-teal))" />);
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    render(<AgentMascot chassis="flag" accent="oklch(var(--agent-teal))" label="Reporter Agent" />);
    expect(screen.getByRole('img', { name: 'Reporter Agent' })).toBeInTheDocument();
  });
});
