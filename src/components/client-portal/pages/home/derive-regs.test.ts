import { describe, expect, it } from 'vitest';
import { buildIncorporationModel } from '@/lib/client-portal/step-model';
import { CLIENT_REG_WORD } from '@/lib/registrations/client-status';
import { buildRegistrations, regsDrill } from './derive';

describe('home registrations: the shared client status words', () => {
  const m = buildIncorporationModel({}, null, '2026-12-12');
  const phase = m.phases.find((p) => p.no === 4)!;
  phase.steps = phase.steps.map((s, i) => ({ ...s, kind: i === 0 ? 'done' : i === 1 ? 'you' : i === 2 ? 'with' : 'up' }));

  it('uses the same words as the Registrations page', () => {
    const regs = buildRegistrations(m);
    expect(regs[0]).toMatchObject({ state: 'approved', status: CLIENT_REG_WORD.approved });
    expect(regs[1]).toMatchObject({ state: 'needs-you', status: CLIENT_REG_WORD['needs-you'] });
    expect(regs[2]).toMatchObject({ state: 'in-progress', status: 'In progress' });
    expect(regs.at(-1)).toMatchObject({ state: 'not-started', status: 'Not started' });
    expect(regs.map((r) => r.status)).not.toContain('Registered');
  });

  it('labels the drill tabs and chips with them', () => {
    const drill = regsDrill(buildRegistrations(m));
    expect(drill.tabs.map((t) => t.label)).toEqual(['All', 'Approved', 'In progress', 'Not started']);
    expect(drill.sub).toMatch(/approved$/);
    expect(drill.tabs[0]!.rows[1]!.chip).toBe('Needs you');
  });
});
