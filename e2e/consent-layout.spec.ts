/**
 * Cookie banner / measurement panel / garage modal layout (SITE_SPEC QA fixes A1-A4).
 *
 * The banner is the inline bootstrap in index.html. Geometry is asserted from
 * bounding boxes and elementFromPoint, not by eye. Consent semantics are
 * asserted as well: nothing is stored and no tag loads until a choice is made.
 */
import { test, expect } from './helpers/setup';
import { registrationInput } from './helpers/heroForm';
import { mockCreateReport, mockGetReport } from './helpers/mockApi';
import { fixtureErrorEnvelopes, fixtureVehiclePrediction } from '../fixtures/reportResponses';
import type { Page } from '@playwright/test';

const TOKEN = fixtureVehiclePrediction.report_token as string;

test.beforeEach(async ({ page }) => {
  // Registered after setup.ts's 'declined' seed (init scripts run in order): first visit.
  await page.addInitScript(() => window.localStorage.removeItem('autosafe_consent'));
});

const bannerTop = (page: Page) =>
  page.evaluate(() => document.getElementById('consent-banner')!.getBoundingClientRect().top);

async function openExample(page: Page) {
  await page.goto('/app/example');
  await expect(page.locator('#consent-banner')).toBeVisible();
  await page.waitForTimeout(600); // page fade-in
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 720 },
]) {
  test.describe(`A1 reserved space at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('banner publishes --consent-h, pads the page, and the last footer link scrolls clear of it', async ({ page }) => {
      await openExample(page);
      const h = await page.evaluate(() => document.documentElement.style.getPropertyValue('--consent-h'));
      const top = await bannerTop(page);
      expect(parseFloat(h)).toBeGreaterThanOrEqual(viewport.height - top - 1);
      expect(parseFloat(h)).toBeGreaterThan(20);
      expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe(`${parseFloat(h)}px`);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(300);
      const lastLinkBottom = await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('footer a, footer button')).filter((e) => e.getBoundingClientRect().height > 0);
        return Math.max(...els.map((e) => e.getBoundingClientRect().bottom));
      });
      expect(lastLinkBottom).toBeLessThanOrEqual((await bannerTop(page)) + 0.5);
      // Nothing was stored or loaded by merely showing the banner.
      expect(await page.evaluate(() => window.localStorage.getItem('autosafe_consent'))).toBeNull();
      expect(await page.evaluate(() => !!document.querySelector('script[src*="googletagmanager"]'))).toBe(false);

      // An explicit choice removes the banner and the reservation.
      await page.getByRole('button', { name: 'Decline' }).click();
      await expect(page.locator('#consent-banner')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--consent-h'))).toBe('');
      expect(await page.evaluate(() => window.localStorage.getItem('autosafe_consent'))).toBe('declined');
    });
  });
}

test.describe('A2 garage modal at 390x844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the banner is hidden while the dialog is open, returns after, and no choice is implied', async ({ page }) => {
    await mockGetReport(page, TOKEN, fixtureVehiclePrediction, 200);
    await page.goto(`/app/report/${TOKEN}`);
    await expect(page.getByTestId('vehicle-prediction-result')).toBeVisible();
    await expect(page.locator('#consent-banner')).toBeVisible();
    await page.getByRole('button', { name: /^Brakes/ }).click();
    await page.getByRole('button', { name: 'Get quotes for Brakes' }).click();
    const dialog = page.getByRole('dialog', { name: 'Get matched with a garage' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('#consent-banner')).toBeHidden();
    await dialog.getByLabel(/^email/i).fill('driver@example.com');
    await dialog.getByLabel(/^postcode/i).fill('SW1A 1AA');
    await dialog.getByText(/I agree AutoSafe may share/).click();
    const submit = dialog.getByRole('button', { name: /find garages near me|book a pre-mot check|request a pre-mot inspection/i });
    const covered = await submit.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !(t && (t === el || el.contains(t)));
    });
    expect(covered).toBe(false);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#consent-banner')).toBeVisible();
    expect(await page.evaluate(() => window.localStorage.getItem('autosafe_consent'))).toBeNull();
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-as-modal-open'))).toBe(false);
  });
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  test.describe(`A3 measurement panel above the banner at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('both sets of controls are usable (not covered, not overlapping)', async ({ page }) => {
      await openExample(page);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.getByRole('link', { name: 'Measurement choices' }).evaluate((e) => (e as HTMLElement).click());
      const panel = page.locator('#autosafe-measurement-control');
      await expect(panel).toBeVisible();
      const geometry = await page.evaluate(() => {
        const p = document.getElementById('autosafe-measurement-control')!.getBoundingClientRect();
        const b = document.getElementById('consent-banner')!.getBoundingClientRect();
        const reachable = (sel: string) => Array.from(document.querySelectorAll(sel)).every((el) => {
          const r = el.getBoundingClientRect();
          const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!t && (t === el || el.contains(t));
        });
        return {
          panelBottom: p.bottom, bannerTop: b.top,
          panelControls: reachable('#autosafe-measurement-control button, #autosafe-measurement-control a'),
          bannerControls: reachable('#consent-accept, #consent-decline'),
        };
      });
      expect(geometry.panelBottom).toBeLessThanOrEqual(geometry.bannerTop);
      expect(geometry.panelControls).toBe(true);
      expect(geometry.bannerControls).toBe(true);
    });
  });
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 632, height: 655 },
]) {
  test.describe(`A5 sticky CTA vs consent banner at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('the bar sits directly above the banner while it shows, never covers "before test day.", and returns to the bottom after a choice', async ({ page }) => {
      await mockGetReport(page, TOKEN, fixtureVehiclePrediction, 200);
      await page.goto(`/app/report/${TOKEN}`);
      await expect(page.getByTestId('vehicle-prediction-result')).toBeVisible();
      await expect(page.locator('#consent-banner')).toBeVisible();
      await page.waitForTimeout(600); // page fade-in
      for (const name of [/^Brakes/, /^Tyres/, /^Suspension/]) {
        await page.getByRole('button', { name }).click();
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      const bar = page.getByTestId('sticky-cta');
      const rect = (sel: string) =>
        page.evaluate((s) => {
          const r = document.querySelector(s)!.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        }, sel);
      const lastLine = page.getByText(/before test day\./);
      const vh = viewport.height;

      // Hidden (actions still on screen): the bar is fully below the viewport, so it never peeks above the banner.
      await expect(bar).toHaveAttribute('aria-hidden', 'true');
      await expect.poll(async () => (await rect('[data-testid="sticky-cta"]')).top).toBeGreaterThanOrEqual(vh - 0.5);

      // Scroll until the primary actions are above the viewport: the bar shows.
      const actionsBottom = await page.evaluate(() => {
        const a = Array.from(document.querySelectorAll('button')).find((b) => /Set an MOT reminder/.test(b.textContent ?? ''))!
          .parentElement!.parentElement!;
        return a.getBoundingClientRect().bottom + window.scrollY;
      });
      await page.evaluate((y) => window.scrollTo(0, y), actionsBottom + 40);
      await expect(bar).toHaveAttribute('aria-hidden', 'false');
      await expect
        .poll(async () => (await rect('[data-testid="sticky-cta"]')).bottom, { message: 'bar starts its slide-in' })
        .toBeLessThanOrEqual(vh + 1);
      // Measure only once the slide-in transition has finished (a mid-transition
      // rect sits between the hidden and final positions on slower pages).
      await page.evaluate(() =>
        Promise.all(document.querySelector('[data-testid="sticky-cta"]')!.getAnimations().map((a) => a.finished)),
      );

      const h = parseFloat(await page.evaluate(() => document.documentElement.style.getPropertyValue('--consent-h')));
      const banner = await rect('#consent-banner');
      const barRect = await rect('[data-testid="sticky-cta"]');
      if (h > 0) {
        // Banner at the bottom (390x844): the bar is lifted by exactly the banner height and touches it.
        expect(banner.bottom).toBeGreaterThanOrEqual(vh - 0.5);
        expect(barRect.bottom).toBeLessThanOrEqual(banner.top + 0.5);
        expect(barRect.bottom).toBeGreaterThan(banner.top - 2);
      } else {
        // Banner at the top (short viewport, 632x655): no reservation, bar stays on the bottom edge.
        expect(banner.bottom).toBeLessThan(vh / 2);
        expect(barRect.bottom).toBeGreaterThan(vh - 2);
        expect(barRect.top).toBeGreaterThanOrEqual(banner.bottom);
      }
      // The bar's button is reachable (not under the banner).
      const reachable = await bar.getByRole('button').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!t && (t === el || el.contains(t));
      });
      expect(reachable).toBe(true);

      // "before test day." is never under the bar or the banner whenever the bar is showing.
      const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      for (let y = Math.ceil(actionsBottom + 1); y <= max; y += 120) {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await page.waitForTimeout(350);
        if ((await bar.getAttribute('aria-hidden')) !== 'false') continue;
        const line = await lastLine.boundingBox();
        if (!line) continue;
        const b = await rect('[data-testid="sticky-cta"]');
        const bn = await rect('#consent-banner');
        expect(line.y + line.height <= b.top || line.y >= b.bottom).toBe(true);
        expect(line.y + line.height <= bn.top || line.y >= bn.bottom).toBe(true);
      }

      // An explicit choice drops the bar to the bottom edge.
      await page.evaluate((y) => window.scrollTo(0, y), actionsBottom + 40);
      await page.getByRole('button', { name: 'Decline' }).click();
      await expect(page.locator('#consent-banner')).toHaveCount(0);
      await expect(bar).toHaveAttribute('aria-hidden', 'false');
      await expect
        .poll(async () => Math.abs((await rect('[data-testid="sticky-cta"]')).bottom - vh))
        .toBeLessThan(1.5);
    });
  });
}

test.describe('A4 reminder form at 768x1024', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('the report has no horizontal overflow', async ({ page }) => {
    await mockGetReport(page, TOKEN, fixtureVehiclePrediction, 200);
    await page.goto(`/app/report/${TOKEN}`);
    await expect(page.getByTestId('vehicle-prediction-result')).toBeVisible();
    await page.waitForTimeout(600);
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(o.sw).toBeLessThanOrEqual(o.cw);
  });
});

test.describe('B1 short viewport: banner stays at the bottom, header and homepage CTA stay usable', () => {
  for (const viewport of [
    { width: 632, height: 655 },
    { width: 390, height: 844 },
  ]) {
    test.describe(`${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });

      test('first visit: registration input, Check This Car and Try an example car are uncovered above the banner; the menu opens', async ({ page }) => {
        await page.goto('/app');
        await expect(page.locator('#consent-banner')).toBeVisible();
        await page.waitForTimeout(600);
        const top = await bannerTop(page);
        expect(top).toBeGreaterThan(viewport.height / 2); // a bottom bar at every size, never a top bar
        const targets = [
          registrationInput(page),
          page.getByRole('button', { name: /check this car/i }),
          page.getByRole('link', { name: /try an example car/i }),
        ];
        for (const target of targets) {
          const b = (await target.boundingBox())!;
          expect(b.y + b.height).toBeLessThanOrEqual(top);
          const covered = await target.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !(t && (t === el || el.contains(t)));
          });
          expect(covered).toBe(false);
        }
        if (viewport.width < 768) {
          const menu = page.getByRole('button', { name: 'Menu' });
          await menu.click(); // not covered by the banner: a real click lands
          await expect(menu).toHaveAttribute('aria-expanded', 'true');
        }
        expect(await page.evaluate(() => window.localStorage.getItem('autosafe_consent'))).toBeNull();
      });
    });
  }
});

test.describe('B2 anchor jumps land below the sticky header', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('report sections', async ({ page }) => {
    await mockGetReport(page, TOKEN, fixtureVehiclePrediction, 200);
    await page.goto(`/app/report/${TOKEN}`);
    await expect(page.getByTestId('vehicle-prediction-result')).toBeVisible();
    await page.waitForTimeout(600);
    for (const id of ['repair-cost-heading', 'mot-history-heading']) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate((hash) => { window.location.hash = hash; }, `#${id}`);
      await page.waitForTimeout(400);
      const m = await page.evaluate((target) => ({
        top: document.getElementById(target)!.getBoundingClientRect().top,
        header: document.querySelector('header')!.getBoundingClientRect().bottom,
        atMax: window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2,
      }), id);
      if (!m.atMax) expect(m.top).toBeGreaterThanOrEqual(m.header);
    }
  });
});

/** Wait for every finite CSS transition/animation to finish (infinite spinners are not geometry). */
async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}

// QA F1: on common short phones the first-visit stack (measurement notice + sticky header + hero + cookie
// banner) left "Check this car" under the banner. Geometry from bounding boxes and elementFromPoint.
test.describe('F1 short phones: first visit, the homepage actions sit above the banner', () => {
  const viewports = [
    { width: 360, height: 640 },
    { width: 375, height: 667 },
    { width: 390, height: 664 },
    { width: 414, height: 736 },
    { width: 390, height: 844 },
  ];
  for (const viewport of viewports) {
    for (const notice of ['open', 'dismissed'] as const) {
      test.describe(`${viewport.width}x${viewport.height}, measurement notice ${notice}`, () => {
        test.use({ viewport });

        test('registration input, Check This Car and Try an example car are fully visible and uncovered; header and Accept/Decline reachable', async ({ page }) => {
          await page.goto('/app');
          await expect(page.locator('#consent-banner')).toBeVisible();
          const panel = page.locator('#autosafe-measurement-control');
          await expect(panel).toBeVisible();
          if (notice === 'dismissed') {
            await panel.locator('.as-m-close').click();
            await expect(panel).toBeHidden();
          }
          await settled(page);
          expect(await page.evaluate(() => window.scrollY)).toBe(0);

          const geometry = await page.evaluate(() => {
            const bannerTop = document.getElementById('consent-banner')!.getBoundingClientRect().top;
            const header = document.querySelector('header')!.getBoundingClientRect();
            const rects = (el: Element) => {
              const r = el.getBoundingClientRect();
              const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return { top: r.top, bottom: r.bottom, covered: !(t && (t === el || el.contains(t))) };
            };
            const byText = (sel: string, re: RegExp) =>
              Array.from(document.querySelectorAll(sel)).find((e) => re.test(e.textContent ?? ''))!;
            return {
              bannerTop,
              headerBottom: header.bottom,
              headerTop: header.top,
              reg: rects(document.getElementById('registration')!),
              check: rects(byText('button', /check this car/i)),
              example: rects(byText('a', /try an example car/i)),
              accept: rects(document.getElementById('consent-accept')!),
              decline: rects(document.getElementById('consent-decline')!),
              menu: rects(byText('button', /^\s*menu/i)),
            };
          });
          for (const key of ['reg', 'check', 'example'] as const) {
            expect(geometry[key].covered, `${key} covered`).toBe(false);
            expect(geometry[key].bottom, `${key} above the banner`).toBeLessThanOrEqual(geometry.bannerTop);
            expect(geometry[key].top, `${key} below the sticky header`).toBeGreaterThanOrEqual(geometry.headerBottom);
          }
          expect(geometry.headerTop).toBeGreaterThanOrEqual(0);
          for (const key of ['accept', 'decline', 'menu'] as const) expect(geometry[key].covered, `${key} covered`).toBe(false);

          const menu = page.getByRole('button', { name: 'Menu' });
          await menu.click();
          await expect(menu).toHaveAttribute('aria-expanded', 'true');

          // Nothing is permanently unreachable: scrolled to the end, the last footer link is clear of the banner.
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          const clear = await page.evaluate(() => {
            const links = Array.from(document.querySelectorAll('footer a, footer button')).filter((e) => e.getBoundingClientRect().height > 0);
            const last = Math.max(...links.map((e) => e.getBoundingClientRect().bottom));
            return last <= document.getElementById('consent-banner')!.getBoundingClientRect().top + 0.5;
          });
          expect(clear).toBe(true);
          // Showing the banner stored nothing.
          expect(await page.evaluate(() => window.localStorage.getItem('autosafe_consent'))).toBeNull();
        });
      });
    }
  }
});

// QA F3: focus and anchor jumps keep clear of the fixed banner; the offset follows --consent-h.
test.describe('F3 scroll-padding-bottom follows the banner height', () => {
  test.use({ viewport: { width: 390, height: 664 } });

  test('equals --consent-h while the banner shows and is 0 after a choice', async ({ page }) => {
    await page.goto('/app');
    await expect(page.locator('#consent-banner')).toBeVisible();
    await settled(page);
    const read = () =>
      page.evaluate(() => ({
        pad: getComputedStyle(document.documentElement).scrollPaddingBottom,
        h: document.documentElement.style.getPropertyValue('--consent-h'),
      }));
    const shown = await read();
    expect(parseFloat(shown.h)).toBeGreaterThan(20);
    expect(shown.pad).toBe(shown.h);
    await page.getByRole('button', { name: 'Decline' }).click();
    await expect(page.locator('#consent-banner')).toHaveCount(0);
    expect((await read()).pad).toMatch(/^(0px|auto)$/);
  });
});

// QA F2: the lookup-error toast is lifted by the banner height, so none of it sits under the banner.
for (const viewport of [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
]) {
  test.describe(`F2 lookup-error toast at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('sits entirely above the cookie banner', async ({ page }) => {
      await mockCreateReport(page, fixtureErrorEnvelopes.vehicle_not_found, 404);
      await page.goto('/app');
      await expect(page.locator('#consent-banner')).toBeVisible();
      await registrationInput(page).fill('AB12CDE');
      await page.getByRole('button', { name: /check this car/i }).click();
      const toast = page.getByRole('alert');
      await expect(toast).toBeVisible();
      await settled(page);
      const g = await page.evaluate(() => ({
        toastBottom: document.querySelector('[role="alert"]')!.getBoundingClientRect().bottom,
        bannerTop: document.getElementById('consent-banner')!.getBoundingClientRect().top,
      }));
      expect(g.toastBottom).toBeLessThanOrEqual(g.bannerTop);
    });
  });
}
