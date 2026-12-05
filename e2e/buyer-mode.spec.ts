import { expect, test } from '@playwright/test';

test('example report: ?intent=buyer deep link, keyboard toggle and URL update', async ({ page }) => {
  await page.goto('/app/example?intent=buyer');
  await expect(page.getByRole('heading', { name: 'What to factor into your offer' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Thinking of buying it' })).toBeChecked();

  await page.getByRole('radio', { name: 'Thinking of buying it' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: 'I own this car' })).toBeChecked();
  await expect(page.getByText(/Prepare from/)).toBeVisible();
  await expect(page).toHaveURL(/\/app\/example$/);

  await page.getByRole('radio', { name: 'Thinking of buying it' }).click();
  await expect(page).toHaveURL(/\/app\/example\?intent=buyer$/);
});
