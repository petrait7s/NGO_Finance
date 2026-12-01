import { test, expect } from '@playwright/test';
import { demoLogin, see } from './helpers';

test('phone layout: bottom navigation and collection', async ({ page }) => {
  await demoLogin(page, 'Field Officer');
  const bottom = page.getByRole('navigation', { name: 'Main' });
  await expect(bottom).toBeVisible();
  await bottom.getByRole('button', { name: /Collection/ }).click();
  await expect(see(page, 'Collection Sheet')).toBeVisible();
  await bottom.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('button', { name: 'Samity' })).toBeVisible();
});
