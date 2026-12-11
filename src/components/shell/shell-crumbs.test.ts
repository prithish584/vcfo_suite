import { describe, expect, it } from 'vitest';
import {
  pageTitleRepeatsTrail,
  resolveShellCrumbCurrent,
  shellBreadcrumb,
  shellCrumbParent,
} from './shell-crumbs';
import { PAGE_ROUTES, isPage, routeSamples } from '@/test/page-routes';

function labels(pathname: string) {
  return shellBreadcrumb(pathname).segments.map((seg) => seg.label);
}

function hrefs(pathname: string) {
  return shellBreadcrumb(pathname).segments.map((seg) => seg.href);
}

describe('shellBreadcrumb', () => {
  it('names the role home after its first sidebar row', () => {
    expect(shellBreadcrumb('/app/lead/today')).toEqual({ icon: 'home', segments: [{ label: 'Today', href: null }] });
    expect(labels('/app/manager/dashboard')).toEqual(['Today']);
    expect(labels('/app/admin/dashboard')).toEqual(['Today']);
    expect(labels('/app/client/overview')).toEqual(['Home']);
    expect(labels('/app/super/dashboard')).toEqual(['Overview']);
  });

  it('never starts with a Home crumb', () => {
    expect(labels('/app/lead/clients')).toEqual(['Clients']);
    expect(labels('/app/lead/tasks')).toEqual(['Work']);
    expect(labels('/app/lead/mail')).toEqual(['Email']);
    expect(labels('/app/admin/people')).toEqual(['People']);
  });

  it('shows announcements, notifications and official updates as one crumb (the bell holds them)', () => {
    expect(labels('/app/lead/announcements')).toEqual(['Announcements']);
    expect(labels('/app/lead/watch')).toEqual(['Official updates']);
    expect(shellCrumbParent('announcements')).toBeNull();
    expect(shellBreadcrumb('/app/manager/notifications').icon).toBe('bell');
  });

  it('nests vault and knowledge bank under Documents', () => {
    expect(labels('/app/lead/vault')).toEqual(['Documents', 'Vault']);
    expect(labels('/app/manager/knowledge-bank')).toEqual(['Documents', 'Knowledge bank']);
    expect(shellCrumbParent('knowledge-bank')).toBe('Documents');
    expect(shellCrumbParent('compliances')).toBe('Compliances');
  });

  it('NV-03: a record or step page shows the list, the client, the SPICe+ part and the page', () => {
    // The client's real name replaces the slug once the projects load (resolveShellCrumbSegments).
    expect(labels('/app/lead/engagements/pexpo-inc')).toEqual(['Clients', 'Pexpo inc']);
    expect(labels('/app/lead/engagements/pexpo-inc/step/name-application')).toEqual([
      'Clients',
      'Pexpo inc',
      'SPICe+ Part A',
      'Client Details',
    ]);
    expect(labels('/app/manager/projects/pexpo-inc/step/kyc-review-and-dsc-creation')[0]).toBe('Projects');
    expect(labels('/app/client/incorporation/step/name-application')).toEqual(['Incorporation', 'SPICe+ Part A', 'Client Details']);
  });

  it('NV-03: every segment but the last is a link, for the same client', () => {
    expect(hrefs('/app/lead/engagements/pexpo-inc/step/name-application')).toEqual([
      '/app/lead/clients',
      '/app/lead/engagements/pexpo-inc',
      '/app/lead/engagements/pexpo-inc/step/name-application',
      null,
    ]);
    expect(hrefs('/app/client/incorporation/step/name-application')).toEqual([
      '/app/client/incorporation',
      '/app/client/incorporation/phase/1',
      null,
    ]);
  });

  it('names the pages that have no sidebar row', () => {
    expect(labels('/app/lead/engagements/pexpo-inc/documents')).toEqual(['Clients', 'Pexpo inc', 'Incorporation Documents']);
    expect(labels('/app/manager/projects/pexpo-inc/board-resolution')).toEqual(['Projects', 'Pexpo inc', 'Board resolution']);
    expect(labels('/app/client/board-resolution')).toEqual(['Incorporation', 'Board resolution']);
    expect(labels('/app/admin/projects/new')).toEqual(['Projects', 'New project']);
  });

  it('never shows a raw id', () => {
    expect(labels('/app/manager/registrations/0c3489fd-fb41-4b22-9e1a-111111111111~reg-4')).toEqual(['Registrations']);
  });

  it('nests Calendar and Filings under Compliances for every shell', () => {
    expect(labels('/app/lead/compliances/filings')).toEqual(['Compliances', 'Filings']);
    expect(hrefs('/app/lead/compliances/filings')).toEqual(['/app/lead/compliances/calendar', null]);
    // The calendar has its own sidebar entry ("Compliance calendar"), so it gets one crumb.
    expect(labels('/app/admin/compliances/calendar')).toEqual(['Compliance calendar']);
    expect(shellBreadcrumb('/app/client/compliances/filings').icon).toBe('calendar');
  });
});

describe('pageTitleRepeatsTrail', () => {
  it('treats route names that match the last crumb as redundant', () => {
    expect(pageTitleRepeatsTrail('Compliance calendar', '/app/lead/compliances/calendar')).toBe(true);
    expect(pageTitleRepeatsTrail('filings', '/app/manager/compliances/filings')).toBe(true);
    expect(pageTitleRepeatsTrail('Work', '/app/lead/tasks')).toBe(true);
    expect(pageTitleRepeatsTrail('Email', '/app/lead/mail')).toBe(true);
    expect(pageTitleRepeatsTrail('New project', '/app/admin/projects/new')).toBe(true);
  });

  it('keeps titles that add information beyond the trail leaf', () => {
    expect(pageTitleRepeatsTrail('Statutory calendar', '/app/lead/compliances/calendar')).toBe(false);
    expect(pageTitleRepeatsTrail("Bird's-eye overview", '/app/super/dashboard')).toBe(false);
  });
});

describe('resolveShellCrumbCurrent', () => {
  it('reads the leaf of the trail', () => {
    expect(resolveShellCrumbCurrent(shellBreadcrumb('/app/lead/engagements/acme-holdings/documents'), [])).toBe('Incorporation Documents');
    expect(resolveShellCrumbCurrent(shellBreadcrumb('/app/lead/clients'), [])).toBe('Clients');
  });
});

/* NV-03: every crumb but the last links to a page that exists. The routes are read from the
   `app/app` folder, so a new or removed page is checked without editing this test. */
const ROUTES = PAGE_ROUTES;

describe('NV-03: crumb links', () => {
  it('reads the page routes', () => {
    expect(ROUTES).toContain('/app/client/incorporation/phase/[n]');
    expect(isPage('/app/client/incorporation/phase')).toBe(false);
  });

  it.each(ROUTES.flatMap(routeSamples))('links every crumb but the last to a real page on %s', (pathname) => {
    const segments = shellBreadcrumb(pathname).segments;
    expect(segments.at(-1)?.href).toBeNull();
    const dead = segments.slice(0, -1).filter((s) => s.href !== null && !isPage(s.href));
    expect(dead).toEqual([]);
  });

  it('names the client phase page after its SPICe+ part and links Incorporation', () => {
    expect(labels('/app/client/incorporation/phase/1')).toEqual(['Incorporation', 'SPICe+ Part A']);
    expect(hrefs('/app/client/incorporation/phase/1')).toEqual(['/app/client/incorporation', null]);
  });
});
