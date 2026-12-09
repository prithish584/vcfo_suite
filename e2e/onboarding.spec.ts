import { expect, test, type Locator, type Page } from '@playwright/test';
import { closeLivePopups, login } from './helpers/login';

/**
 * Client onboarding M1: an admin creates a project for an existing company that starts at
 * Compliance, with its date of incorporation and a GST registration held. The record's stage
 * shows Compliance, and the admin, the manager and the project lead each open the one onboarding
 * page; only the admin and the manager may mark it live.
 *
 * Needs `npm run db:seed-demo` (the demo admin, manager Anita and lead Divya). The client email is
 * a plus address on the firm's test domain, and the client messages gate keeps every email and
 * WhatsApp message from going out.
 */
const COMPANY = `Onboarding E2E ${Date.now().toString(36)} Private Limited`;
const CLIENT_EMAIL = `e2e+onboarding-${Date.now().toString(36)}@sbcllp.in`;

async function pick(page: Page, trigger: Locator, option: string | RegExp) {
  await trigger.click();
  await page.getByRole('option', { name: option }).first().click();
}

test.describe.configure({ mode: 'serial' });

let projectSlug = '';

test('an admin creates a Compliance-start project with its registrations held', async ({ page }) => {
  await closeLivePopups(page);
  await login(page, 'admin');
  await page.goto('/app/admin/projects/new');
  await page.evaluate(() => window.localStorage.removeItem('vcfo.create-project.draft.v3'));
  await page.reload();

  await page.locator('#create-company-name').fill(COMPANY);
  await page.keyboard.press('Enter');
  await page.getByRole('radio', { name: 'Standalone' }).click();
  await page.getByRole('radio', { name: 'Compliance', exact: true }).click();

  // A later start asks for the date of incorporation, the track-from month and the registrations held.
  await expect(page.locator('#create-start-point-fields')).toBeVisible();
  await page.locator('#create-incorporation-date').fill('2021-06-14');
  await page.locator('#create-track-from').fill('2026-04');
  await page.locator('#create-reg-gst').click();
  await page.getByLabel('GST number').fill('29AAICW1234A1Z5');
  await page.getByLabel('GST date of registration').fill('2021-08-02');
  await page.getByRole('radio', { name: 'Company (Pvt Ltd)' }).click();

  await page.getByRole('tab', { name: 'Team' }).click();
  const manager = page.getByRole('combobox').filter({ hasText: /manager/i }).first();
  if (await manager.count()) await pick(page, manager, /Anita/);
  await pick(page, page.locator('#create-intern'), /Divya/);

  await page.getByRole('tab', { name: 'Client portal' }).click();
  await page.locator('#create-client-contact').fill('Onboarding Test');
  await page.locator('#create-client-email').fill(CLIENT_EMAIL);

  for (let i = 0; i < 4; i++) {
    const create = page.getByRole('button', { name: 'Create project' });
    if ((await create.isVisible().catch(() => false)) && (await create.isEnabled())) break;
    const next = page.getByRole('button', { name: 'Next' });
    if (await next.isVisible().catch(() => false)) await next.click();
  }
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.waitForURL((u) => /\/app\/admin\/projects\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith('/new'), { timeout: 30_000 });
  projectSlug = new URL(page.url()).pathname.split('/').pop() ?? '';
  expect(projectSlug).not.toBe('');

  // The record head names the stage: the project is already incorporated and at Compliance.
  await expect(page.getByText('Compliance', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Onboarding' })).toBeVisible();
});

test('the admin sees the onboarding steps and may mark the project live', async ({ page }) => {
  test.skip(!projectSlug, 'the project was not created');
  await closeLivePopups(page);
  await login(page, 'admin');
  await page.goto(`/app/admin/projects/${projectSlug}/onboarding`);
  await expect(page.getByRole('heading', { name: 'Onboarding', level: 1 })).toBeVisible();
  for (const title of ['1. Start point', '2. Registrations held', '3. Build calendar', '4. Mark live']) {
    await expect(page.getByRole('region', { name: title })).toBeVisible();
  }
  await expect(page.getByLabel('GST number')).toHaveValue('29AAICW1234A1Z5');
  await expect(page.getByRole('button', { name: 'Mark live' })).toBeVisible();
});

test('the manager opens the same page from the manager shell', async ({ page }) => {
  test.skip(!projectSlug, 'the project was not created');
  await closeLivePopups(page);
  await login(page, 'manager');
  await page.goto(`/app/manager/projects/${projectSlug}/onboarding`);
  await expect(page.getByRole('heading', { name: 'Onboarding', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark live' })).toBeVisible();
});

test('the project lead opens it too, and leaves Mark live to an admin or manager', async ({ page }) => {
  test.skip(!projectSlug, 'the project was not created');
  await closeLivePopups(page);
  await login(page, 'lead');
  await page.goto(`/app/lead/engagements/${projectSlug}/onboarding`);
  await expect(page.getByRole('heading', { name: 'Onboarding', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: '3. Build calendar' })).toBeVisible();
  await expect(page.getByText('An admin or manager marks the project live')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark live' })).toHaveCount(0);
});
