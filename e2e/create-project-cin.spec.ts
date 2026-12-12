import { expect, test, type Locator, type Page } from '@playwright/test';
import { closeLivePopups, login, onLocalDb } from './helpers/login';

/**
 * CIN first: an admin types the CIN of a company that exists, presses Fetch, and the New project
 * form fills itself from MCA. On create, the capital and the registered office land in the
 * checklist and the directors in the company's director list.
 *
 * FalconeBiz is not called. The browser's lookup is stubbed with a normalised record, and the same
 * record is put in `cin_lookup_cache`, which is where the create reads it from. Needs
 * `npm run db:seed-demo` and migration 0082 on the local database.
 */
const RUN = Date.now().toString(36);
const CIN = `U93000MH2015PTC${String(Date.now()).slice(-6)}`;
const COMPANY = `CIN E2E ${RUN.toUpperCase()} PRIVATE LIMITED`;
const MCA_EMAIL = `e2e+cin-${RUN}@sbcllp.in`;

const record = {
  cin: CIN,
  name: COMPANY,
  status: 'Active',
  roc: 'RoC-Mumbai',
  category: 'Company limited by Shares',
  subCategory: 'Non-govt company',
  companyClass: 'Private',
  listed: 'Unlisted',
  incorporationDate: '2015-08-06',
  authorisedCapital: '1000000',
  paidUpCapital: '100000',
  address: '12 Marine Drive, Fort, Mumbai, Maharashtra',
  pincode: '400001',
  state: 'Maharashtra',
  email: MCA_EMAIL,
  activity: 'Other service activities',
  lastAgmDate: '',
  lastBalanceSheetDate: '',
  directors: [
    { din: '07182956', name: 'ASHA RAO', designation: 'Director', appointmentDate: '2015-08-06' },
    { din: '07182957', name: 'VIKRAM SETH', designation: 'Director', appointmentDate: '2015-08-06' },
  ],
};

async function pick(page: Page, trigger: Locator, option: string | RegExp) {
  await trigger.click();
  await page.getByRole('option', { name: option }).first().click();
}

test.beforeAll(async () => {
  await onLocalDb((db) =>
    db.query(
      `insert into cin_lookup_cache (cin, data) values ($1, $2)
       on conflict (cin) do update set data = excluded.data, fetched_at = now()`,
      [CIN, JSON.stringify(record)],
    ),
  );
});

test('a CIN fills the New project form, and create saves capital, office and directors', async ({ page }) => {
  // Sign-in, the form and the project page each compile on first use under `next dev`.
  test.setTimeout(180_000);
  await page.route('**/api/tools/cin-lookup', (route) =>
    route.fulfill({ json: { ok: true, data: record, cached: true, fetchedAt: new Date().toISOString() } }),
  );
  await closeLivePopups(page);
  await login(page, 'admin');
  await page.goto('/app/admin/projects/new');
  await page.evaluate(() => window.localStorage.removeItem('vcfo.create-project.draft.v3'));
  await page.reload();

  // The CIN box comes first, before the project name.
  await page.locator('#create-cin').fill(CIN.toLowerCase());
  await page.getByRole('button', { name: 'Fetch', exact: true }).first().click();
  await expect(page.getByText('2 directors')).toBeVisible();

  // The form filled itself: the name, a Compliance start, the date of incorporation, Company.
  await expect(page.getByRole('button', { name: COMPANY })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Compliance', exact: true })).toBeChecked();
  await expect(page.locator('#create-incorporation-date')).toHaveValue('2015-08-06');
  await expect(page.getByRole('radio', { name: 'Company (Pvt Ltd)' })).toBeChecked();

  await page.getByRole('radio', { name: 'Standalone' }).click();

  await page.getByRole('tab', { name: 'Team' }).click();
  const manager = page.getByRole('combobox').filter({ hasText: /manager/i }).first();
  if (await manager.count()) await pick(page, manager, /pm-anita@/);
  await pick(page, page.locator('#create-intern'), /lead-divya@/);

  await page.getByRole('tab', { name: 'Client portal' }).click();
  await expect(page.locator('#create-client-email')).toHaveValue(MCA_EMAIL);

  // The questionnaire can be answered later; its deferral button creates the project.
  await page.getByRole('tab', { name: 'Questionnaire' }).click();
  await page.getByRole('button', { name: /Fill these later and create project|^Create project$/ }).click();
  await page.waitForURL((u) => /\/app\/admin\/projects\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith('/new'), { timeout: 30_000 });
  const slug = new URL(page.url()).pathname.split('/').pop() ?? '';
  expect(slug).not.toBe('');

  await onLocalDb(async (db) => {
    const { rows } = await db.query<{ id: string; state: Record<string, { status: string; responses?: Record<string, string> }> }>(
      `select id, checklist_state as state from engagements where slug = $1`,
      [slug],
    );
    const [project] = rows;
    expect(project).toBeTruthy();
    expect(project!.state['pre-12']?.responses).toMatchObject({ cin: CIN, incorporatedCompanyName: COMPANY });
    expect(project!.state['pre-1']?.responses).toMatchObject({ authorisedShareCapital: '10,00,000', paidUpShareCapital: '1,00,000' });
    expect(project!.state['pre-14']?.responses).toMatchObject({ registeredOfficeState: 'Maharashtra' });

    const directors = await db.query<{ name: string; din: string; source: string }>(
      `select name, din, source from company_directors where engagement_id = $1 order by name`,
      [project!.id],
    );
    expect(directors.rows).toEqual([
      { name: 'ASHA RAO', din: '07182956', source: 'mca' },
      { name: 'VIKRAM SETH', din: '07182957', source: 'mca' },
    ]);
  });
});
