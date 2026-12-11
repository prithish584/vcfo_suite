import { expect, test, type Page } from '@playwright/test';
import { closeLivePopups, login, type DemoRole } from './helpers/login';

/**
 * Taste sweep P01 replaces NV-02: the staff sidebar no longer has an Incorporation item, so from a
 * SPICe+ Part A step there is no sidebar click to the main page. The Incorporation main page is
 * still reachable at the role's address. Same result for the Lead, the Manager and the Admin.
 *
 * Needs the demo data (`npm run db:seed && npm run db:seed-demo`).
 */

const ROLES: Array<{ role: DemoRole; main: string }> = [
  { role: 'lead', main: '/app/lead/incorporation' },
  { role: 'manager', main: '/app/manager/incorporation' },
  { role: 'admin', main: '/app/admin/incorporation' },
];

/** The slug of `pre-1` (the name application), a SPICe+ Part A step of every incorporation. */
const FIRST_PART_A_STEP = 'name-application';

/**
 * Opens a SPICe+ Part A step page of one of this person's clients. A row of the Incorporation
 * grid is not a link: the whole row opens on a click. In the Part A view it opens the client's
 * current Part A step. A person with no client on Part A today (the demo lead's one client is
 * past it) opens a client from the full list and then that client's first Part A step.
 */
async function openPartAStep(page: Page, main: string): Promise<void> {
  const rows = page.locator('main tbody tr');
  const clientRows = page.locator('main tbody tr[tabindex="0"]');

  await page.goto(`${main}?view=part-a`);
  await expect(rows.first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => {});
  if (await clientRows.count()) {
    await clientRows.first().click();
  } else {
    await page.goto(main);
    await expect(clientRows.first()).toBeVisible();
    await clientRows.first().click();
    await page.waitForURL(/\/(projects|engagements)\/[^/?#]+$/);
    await page.goto(`${new URL(page.url()).pathname}/step/${FIRST_PART_A_STEP}`);
  }
  // A step page of a client: no list, project or main page address.
  await expect(page).toHaveURL(/\/(projects|engagements)\/[^/]+\/step\/[a-z0-9-]+$/);
}

/** The Incorporation group id the sidebar used to carry (`SidebarNavGroup` marks each group with its id). */
function incorporationItem(page: Page) {
  return page.locator('[data-sidebar-nav-group^="incorporation:"]');
}

for (const { role, main } of ROLES) {
  test(`${role}: the staff sidebar has no Incorporation item; the main page is reached from the Incorporation page itself`, async ({ page }) => {
    await closeLivePopups(page);
    await login(page, role);
    await openPartAStep(page, main);

    // Taste sweep P01: Incorporation left the staff sidebar (its parts are tabs of the page).
    await expect(incorporationItem(page)).toHaveCount(0);
    await expect(page.locator('aside nav').first().getByRole('link', { name: /^Incorporation/ })).toHaveCount(0);

    await page.goto(main);
    await expect(page).toHaveURL((url) => url.pathname === main);
    await expect(page.locator('main').first()).not.toBeEmpty();
  });
}
