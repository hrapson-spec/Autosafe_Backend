import { test, expect } from './helpers/setup';

// WP6: the shared SPA header. The server-rendered and static surfaces are
// covered by tests/test_wp6_nav.py; these checks run the React menu in a
// real browser (no horizontal overflow, menu opens and closes).
const links = ['Check a car', 'Car reliability', 'MOT guides', 'For business'];

for (const viewport of [
  { width: 390, height: 844 },
  { width: 632, height: 655 },
]) {
  test.describe(`header menu at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('collapses into a menu button that opens, closes on Escape and never overflows', async ({ page }) => {
      await page.goto('/');
      const nav = page.getByRole('navigation', { name: 'Main' });
      const button = page.getByRole('button', { name: 'Menu' });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await expect(nav.getByRole('link', { name: 'For business' })).toBeHidden();
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      for (const name of links) await expect(nav.getByRole('link', { name })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await expect(nav.getByRole('link', { name: 'For business' })).toBeHidden();
    });
  });
}

test.describe('header at desktop width', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('shows the four links inline with no menu button, and one footer with three columns', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
    for (const name of links) await expect(nav.getByRole('link', { name })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Check a car' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('site-footer').getByRole('list')).toHaveCount(3);
  });
});
