import { expect, type Page } from '@playwright/test';

export async function demoLogin(page: Page, role: string) {
  await page.goto('/');
  await expect(page.getByText('Choose a demo role')).toBeVisible({ timeout: 150_000 });
  await page.getByRole('button', { name: new RegExp(role) }).first().click();
  await expect(page.locator('#mf-content')).toBeVisible();
}
export async function go(page: Page, route: string) {
  await page.goto('/#' + route);
}
export const see = (page: Page, t: string | RegExp) => page.getByText(t).first();
