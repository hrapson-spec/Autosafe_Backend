/**
 * Report page layout: sticky "Get this report & reminders" bar must never cover
 * the prediction card (390x844, 632x655), and the garage modal must keep a
 * visible breathing margin with a fixed header and CTA footer.
 *
 * Overlap is asserted from bounding boxes, not by eye. Screenshots go to
 * WP2_SCREENSHOT_DIR (default e2e-artifacts/, untracked) for the receipts.
 */
import { test, expect } from './helpers/setup';
import { mockGetReport } from './helpers/mockApi';
import { fixtureVehiclePrediction } from '../fixtures/reportResponses';
import type { Locator, Page } from '@playwright/test';

const SHOTS = process.env.WP2_SCREENSHOT_DIR ?? 'e2e-artifacts';
const TOKEN = fixtureVehiclePrediction.report_token as string;
const BREATHING_PX = 24;

async function openReport(page: Page) {
  await mockGetReport(page, TOKEN, fixtureVehiclePrediction, 200);
  await page.goto(`/app/report/${TOKEN}`);
  await expect(page.getByTestId('vehicle-prediction-result')).toBeVisible();
  // Let the 0.4s page fade-in finish so geometry is final.
  await page.waitForTimeout(600);
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

function overlaps(a: { y: number; height: number }, b: { y: number; height: number }) {
  return a.y < b.y + b.height && b.y < a.y + a.height;
}

const stickyBar = (page: Page) => page.locator('div.fixed.bottom-0');

for (const viewport of [
  { width: 390, height: 844 },
  { width: 632, height: 655 },
]) {
  test.describe(`sticky bar at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('does not cover the prediction card on first paint, appears after the actions scroll away, hides when they return', async ({ page }) => {
      await openReport(page);
      const bar = stickyBar(page);
      const lastCardLine = page.getByText(/before test day\./);
      await expect(lastCardLine).toBeVisible();

      // First paint: bar is translated below the viewport and inert.
      await expect(bar).toHaveAttribute('aria-hidden', 'true');
      expect((await box(bar)).y).toBeGreaterThanOrEqual(viewport.height);
      await page.screenshot({ path: `${SHOTS}/sticky-${viewport.width}x${viewport.height}-top.png` });

      // The card's last line scrolled to the bottom edge: bar still hidden (old behaviour covered it here).
      await lastCardLine.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await expect(bar).toHaveAttribute('aria-hidden', 'true');
      await page.evaluate(() => window.scrollTo(0, 0));

      // With the "Check these first" rows open (real usage) there is a stretch of page
      // between the action buttons and the reminder form where the bar is useful.
      for (const name of [/^Brakes/, /^Tyres/, /^Suspension/]) {
        await page.getByRole('button', { name }).click();
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      const geometry = await page.evaluate(() => {
        const actions = Array.from(document.querySelectorAll('button')).find((b) => /Set an MOT reminder/.test(b.textContent ?? ''))!
          .parentElement!.parentElement!;
        const reminder = document.querySelector('input[type="email"]')!.closest('.grid')!;
        return {
          actionsBottom: actions.getBoundingClientRect().bottom + window.scrollY,
          reminderTop: reminder.getBoundingClientRect().top + window.scrollY,
          reminderBottom: reminder.getBoundingClientRect().bottom + window.scrollY,
        };
      });
      expect(geometry.reminderTop - viewport.height).toBeGreaterThan(geometry.actionsBottom + 1);
      await page.evaluate((y) => window.scrollTo(0, y), geometry.actionsBottom + 40);
      await expect(bar).toHaveAttribute('aria-hidden', 'false');
      await expect
        .poll(async () => {
          const shown = await box(bar);
          return shown.y + shown.height;
        })
        .toBeLessThanOrEqual(viewport.height + 1);
      await page.screenshot({ path: `${SHOTS}/sticky-${viewport.width}x${viewport.height}-scrolled.png` });

      // Invariant over the whole page: whenever the bar is showing, it covers neither the
      // card's last line nor anything above the action row, and the reminder form is not on screen.
      const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      for (let y = 0; y <= max; y += 90) {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await page.waitForTimeout(400);
        if ((await bar.getAttribute('aria-hidden')) === 'false') {
          const b = await box(bar);
          const line = await lastCardLine.boundingBox();
          if (line) expect(overlaps(line, b)).toBe(false);
          expect(y).toBeGreaterThan(geometry.actionsBottom);
          // The reminder form is not on screen: wholly below the viewport, or (with the
          // three-column site footer the page now continues past the form) wholly above it.
          const formBelow = y + viewport.height < geometry.reminderTop + 1;
          const formAbove = y > geometry.reminderBottom - 1;
          expect(formBelow || formAbove).toBe(true);
        }
      }

      // Back to the top: hidden again.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(bar).toHaveAttribute('aria-hidden', 'true');
    });

    test('reserves bar height + 24px at the bottom of the page', async ({ page }) => {
      await openReport(page);
      const barHeight = await stickyBar(page).evaluate((el) => (el as HTMLElement).offsetHeight);
      const padding = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="vehicle-prediction-result"]')!.closest('.max-w-5xl') as HTMLElement;
        return parseFloat(getComputedStyle(root).paddingBottom);
      });
      expect(padding).toBeGreaterThanOrEqual(barHeight + BREATHING_PX);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const lastBlock = page.getByText('How this result was calculated');
      const lastBox = await box(lastBlock);
      // Even if the bar were showing, nothing it could cover sits within its height of the viewport bottom.
      expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(viewport.height - barHeight - BREATHING_PX + 1);
      await page.screenshot({ path: `${SHOTS}/sticky-${viewport.width}x${viewport.height}-bottom.png` });
    });
  });
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 632, height: 655 },
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
]) {
  test.describe(`garage modal at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('fits with breathing room, fixed header and footer, scrolling middle', async ({ page }) => {
      await openReport(page);
      // Open from a component row so the pre-tagged path is covered too.
      await page.getByRole('button', { name: /^Brakes/ }).click();
      await page.getByRole('button', { name: 'Get quotes for Brakes' }).click();

      const dialog = page.getByRole('dialog', { name: 'Get matched with a garage' });
      await expect(dialog).toBeVisible();
      const d = await box(dialog);
      expect(d.y).toBeGreaterThanOrEqual(BREATHING_PX);
      expect(d.y + d.height).toBeLessThanOrEqual(viewport.height - BREATHING_PX);
      await expect(dialog).not.toContainText('%');

      const submit = dialog.getByRole('button', { name: /find garages near me|book a pre-mot check|request a pre-mot inspection/i });
      const s = await box(submit);
      expect(s.y + s.height).toBeLessThanOrEqual(viewport.height - BREATHING_PX);
      expect(s.y + s.height).toBeLessThanOrEqual(d.y + d.height);

      // Reveal the long step-2 form; the footer CTA must stay on screen while the middle scrolls.
      await dialog.getByLabel(/^email/i).fill('driver@example.com');
      await dialog.getByLabel(/^postcode/i).fill('SW1A 1AA');
      await expect(dialog.getByLabel(/Anything else the garage should know/)).toBeVisible();
      const d2 = await box(dialog);
      expect(d2.y).toBeGreaterThanOrEqual(BREATHING_PX);
      expect(d2.y + d2.height).toBeLessThanOrEqual(viewport.height - BREATHING_PX);
      const header = await box(dialog.getByRole('heading', { name: 'Get matched with a garage' }));
      expect(header.y).toBeGreaterThanOrEqual(d2.y);
      const middle = dialog.locator('.overflow-y-auto');
      const scrollable = await middle.evaluate((el) => el.scrollHeight > el.clientHeight);
      if (viewport.height <= 900) expect(scrollable).toBe(true);
      await dialog.getByText(/I agree AutoSafe may share/).click();
      const s2 = await box(submit);
      expect(s2.y + s2.height).toBeLessThanOrEqual(viewport.height - BREATHING_PX);
      await expect(submit).toBeEnabled();
      await page.screenshot({ path: `${SHOTS}/modal-${viewport.width}x${viewport.height}.png` });

      // Esc closes and focus returns to the quote button's row.
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('button', { name: 'Get quotes for Brakes' })).toBeFocused();
    });
  });
}
