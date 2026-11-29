import { describe, expect, it } from 'vitest';
import { stepSlugForItemId } from '@/lib/slug';
import { assistRunPath, assistStepPath } from './step-link';

describe('Fix in Suite step link', () => {
  const project = { slug: 'acme-labs', id: 'eng-1' };
  const slug = stepSlugForItemId('pre-4');

  it('opens the step in the shell each staff role can open', () => {
    expect(assistStepPath('intern', project, 'pre-4')).toBe(`/app/lead/engagements/acme-labs/step/${slug}`);
    expect(assistStepPath('manager', project, 'pre-4')).toBe(`/app/manager/projects/acme-labs/step/${slug}`);
    expect(assistStepPath('admin', project, 'pre-4')).toBe(`/app/admin/projects/acme-labs/step/${slug}`);
    // The super admin has no project routes of their own; the admin shell admits them.
    expect(assistStepPath('super_admin', project, 'pre-4')).toBe(`/app/admin/projects/acme-labs/step/${slug}`);
  });

  it('falls back to the engagement page for an unknown or missing step, and to the id without a slug', () => {
    expect(assistStepPath('intern', project, 'nope')).toBe('/app/lead/engagements/acme-labs');
    expect(assistStepPath('manager', { id: 'eng-1' }, null)).toBe('/app/manager/projects/eng-1');
  });

  it('sends any other role home', () => {
    expect(assistStepPath('client', project, 'pre-4')).toBe('/app/client/overview');
  });
});

describe('Open in Suite run link', () => {
  const run = '0A1B2C3D-0000-4000-8000-000000000001';

  it('opens the Assist runs page in the shell each staff role has, the lead under /app/lead', () => {
    expect(assistRunPath('intern', run)).toBe(`/app/lead/assist-runs?run=${run.toLowerCase()}`);
    expect(assistRunPath('manager', run)).toBe(`/app/manager/assist-runs?run=${run.toLowerCase()}`);
    expect(assistRunPath('admin', run)).toBe(`/app/admin/assist-runs?run=${run.toLowerCase()}`);
    expect(assistRunPath('super_admin', run)).toBe(`/app/super/assist-runs?run=${run.toLowerCase()}`);
  });

  it('gives no link for a client, a developer or a malformed id', () => {
    expect(assistRunPath('client', run)).toBeNull();
    expect(assistRunPath('developer' as never, run)).toBeNull();
    expect(assistRunPath('admin', 'not-a-uuid')).toBeNull();
    expect(assistRunPath('admin', null)).toBeNull();
  });
});
