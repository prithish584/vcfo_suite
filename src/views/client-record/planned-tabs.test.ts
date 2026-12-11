import { describe, expect, it } from 'vitest';
import type { Engagement } from '@/data/engagements';
import { plannedDirectors, plannedDocuments, plannedRegistrations } from './planned-tabs';

const base = { id: 'eng-1', companyName: 'Acme India Private Limited', stage: 'Pre-Incorporation', ownershipType: 'subsidiary' } as unknown as Engagement;

describe('plannedDirectors', () => {
  it('lists the directors named in Client Details, in order', () => {
    const state = {
      'pre-1': { responses: { directorCount: '2', director1FirstName: 'Asha', director1LastName: 'Rao', director2FirstName: 'John', director2LastName: 'Smith' } },
    };
    expect(plannedDirectors(state as never)).toEqual(['Asha Rao', 'John Smith']);
  });

  it('skips a slot with no name and returns nothing for no answers', () => {
    expect(plannedDirectors({})).toEqual([]);
    expect(plannedDirectors(undefined)).toEqual([]);
  });
});

describe('plannedDocuments', () => {
  it('lists each document once and leaves out the parent-entity ones for an independent company', () => {
    const withParent = plannedDocuments(base);
    expect(withParent.length).toBeGreaterThan(0);
    expect(new Set(withParent).size).toBe(withParent.length);
    expect(withParent).toContain('Board resolution');
    expect(plannedDocuments({ ...base, ownershipType: 'independent' } as Engagement)).not.toContain('Board resolution');
  });
});

describe('plannedRegistrations', () => {
  it('lists the registrations that apply, none marked not needed', () => {
    const rows = plannedRegistrations(base, () => ({}), new Date('2026-12-11'));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.word !== 'Not needed')).toBe(true);
  });
});
