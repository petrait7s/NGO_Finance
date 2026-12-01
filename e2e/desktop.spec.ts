import { test, expect } from '@playwright/test';
import { demoLogin, go, see } from './helpers';

test.describe.configure({ mode: 'serial' });

test('demo login shows role dashboard', async ({ page }) => {
  await demoLogin(page, 'Super Admin');
  await expect(see(page, 'Portfolio outstanding')).toBeVisible();
  await expect(see(page, 'PAR ≥ 30 days')).toBeVisible();
});

test('username/password login and lockout message', async ({ page }) => {
  await page.goto('/');
  await expect(see(page, 'Choose a demo role')).toBeVisible({ timeout: 150_000 });
  await page.getByRole('textbox', { name: 'Username' }).fill('bm.mirzapur');
  await page.getByRole('textbox', { name: 'Password' }).fill('wrong-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(see(page, /Incorrect username or password/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Password' }).fill('Demo@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(see(page, /Good (morning|afternoon|evening)/)).toBeVisible();
});

test('create member, apply, approve, disburse, collect, receipt', async ({ page }) => {
  await demoLogin(page, 'Field Officer');
  await go(page, '/members/new');
  await page.getByRole('combobox').first().click();
  await page.getByRole('option').first().click();
  await page.getByRole('textbox', { name: /^Name/ }).fill('Playwright Test Begum');
  await page.getByLabel(/Father's \/ Husband's name/).fill('Test Husband Mia');
  await page.getByLabel(/Date of birth/).fill('1991-04-12');
  await page.getByRole('textbox', { name: /^NID/ }).fill('5551234567');
  await page.getByRole('textbox', { name: /^Mobile/ }).fill('01755512345');
  await page.getByRole('textbox', { name: /^Occupation/ }).fill('Tailoring');
  await page.getByRole('textbox', { name: /^Nominee name/ }).fill('Test Husband Mia');
  await page.getByRole('textbox', { name: /^Relation/ }).fill('Husband');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(see(page, 'Member admitted')).toBeVisible();
  await page.getByRole('button', { name: 'New loan' }).click();
  await page.getByRole('combobox', { name: /^Product/ }).click();
  await page.getByRole('option', { name: /Rural Microcredit/ }).click();
  await page.getByRole('textbox', { name: /^Amount/ }).fill('20000');
  await page.getByRole('textbox', { name: /^Purpose/ }).fill('Sewing machine and cloth');
  await expect(see(page, 'Total repayable')).toBeVisible();
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect(see(page, 'Loan application submitted')).toBeVisible();
  const loanUrl = page.url();

  // switch role → Branch Manager approves and disburses
  await page.getByRole('button', { name: /Habibullah|Field Officer/ }).last().click();
  await page.getByRole('menuitem', { name: 'Switch role' }).click();
  await page.getByRole('menuitem', { name: /Sabrina Sultana/ }).click();
  await page.goto(loanUrl);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(see(page, /sent for approval/)).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('textbox').last().fill('Business verified');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(see(page, 'Loan approved')).toBeVisible();
  await page.getByRole('button', { name: 'Disburse' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disburse' }).click();
  await expect(see(page, /Disbursed – net cash/)).toBeVisible();
  await expect(see(page, 'Repayment schedule')).toBeVisible();

  // repay with receipt
  await page.getByRole('button', { name: 'Repay' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Collect/ }).click();
  await expect(see(page, /Collected ৳/)).toBeVisible();
});

test('collection sheet one-tap collect shows receipt', async ({ page }) => {
  await demoLogin(page, 'Field Officer');
  await go(page, '/collection');
  await page.locator('section').filter({ hasText: 'Due' }).first().click();
  const collect = page.getByRole('button', { name: /^৳/ }).first();
  await collect.click();
  await expect(page.getByRole('dialog').getByText('Collected')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/Only$/).first()).toBeVisible();
});

test('report runs and exports CSV', async ({ page }) => {
  await demoLogin(page, 'Super Admin');
  await go(page, '/reports/par_report');
  await expect(see(page, 'PAR Report by Branch')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'PAR30' })).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV' }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.csv$/);
});

test('role switch changes menus (auditor is read-only)', async ({ page }) => {
  await demoLogin(page, 'Auditor');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByText('Audit Log')).toBeVisible();
  await expect(nav.getByText('Role Builder')).toHaveCount(0);
  await expect(nav.getByText('Collection Sheet')).toHaveCount(0);
});

test('offline collection queues and syncs', async ({ page }) => {
  await demoLogin(page, 'Field Officer');
  await go(page, '/admin/sync');
  await page.getByRole('switch', { name: /Network/ }).click();
  await expect(see(page, 'Offline – changes will queue locally')).toBeVisible();
  await go(page, '/collection');
  await page.locator('section').filter({ hasText: 'Due' }).first().click();
  await page.getByRole('button', { name: /^৳/ }).first().click();
  await expect(page.getByRole('dialog').getByText('Collected')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await go(page, '/admin/sync');
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  await page.getByRole('switch', { name: /Network/ }).click();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeEnabled();
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(see(page, /Synced \d+ changes/)).toBeVisible();
});
