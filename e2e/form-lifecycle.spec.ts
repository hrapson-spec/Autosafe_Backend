/**
 * Form lifecycle: the HeroForm/HomePage regressions this wave's App
 * restructure specifically had to fix (see App.tsx's HomePage doc comment)
 * -- a failed submission, or unrelated state resolving (stats), must never
 * wipe out what the user already typed. Case (4) covers the same
 * edit-lock guarantee for the privacy-safe one-use session prefill path
 * (HeroForm.tsx's `userEdited` flag). Case (5) is the intentional reset --
 * the one path that's *supposed* to clear the form.
 */
import { test, expect } from './helpers/setup';
import { mockCreateReport, mockGetReport, gateCreateReport, gateStats, DEFAULT_STATS } from './helpers/mockApi';
import { registrationInput } from './helpers/heroForm';
import { fixtureErrorEnvelopes, fixtureExactHigh } from '../fixtures/reportResponses';
import { mapErrorToMessage } from '../services/errorMessages';

const ENTRY_PATHS = ['/', '/app'] as const;

test.describe('form-lifecycle', () => {
  test('desktop keyboard entry formats the plate and posts only the compact registration', async ({ page }) => {
    await mockCreateReport(page, fixtureExactHigh, 200);
    await mockGetReport(page, fixtureExactHigh.report_token as string, fixtureExactHigh, 200);
    await page.goto('/');
    const field = registrationInput(page);
    await expect(field).toBeFocused();
    await page.keyboard.type('ab12cde');
    await expect(field).toHaveValue('AB12 CDE');
    const submission = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/api/v2/reports');
    await page.keyboard.press('Enter');
    const body = (await submission).postDataJSON();
    expect(body.registration).toBe('AB12CDE');
    expect(body).not.toHaveProperty('postcode');
    await expect(page).toHaveURL(new RegExp(`/app/report/${fixtureExactHigh.report_token}$`));
  });

  test('phone-width homepage waits for the driver to focus the field', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(registrationInput(page)).toBeVisible();
    await expect(registrationInput(page)).not.toBeFocused();
  });

  // ---------------------------------------------------------------------
  // (1) & (2): a failed submission must leave the registration exactly as typed
  // and show the error code's mapped copy. Run against both entry paths
  // per the wave brief; the named screenshot deliverable is only captured
  // once (on the '/' pass) since the two paths render the identical
  // HomePage component and a second copy would just overwrite the first.
  // ---------------------------------------------------------------------
  for (const entryPath of ENTRY_PATHS) {
    test(`404 vehicle_not_found preserves the registration @ ${entryPath}`, async ({ page }) => {
      await mockCreateReport(page, fixtureErrorEnvelopes.vehicle_not_found, 404);
      await page.goto(entryPath);

      const regInput = registrationInput(page);
      await regInput.fill('ZZ99ZZZ');
      await page.getByRole('button', { name: /check this car/i }).click();

      const banner = page.getByRole('alert');
      await expect(banner).toBeVisible();
      await expect(banner).toHaveText(mapErrorToMessage('vehicle_not_found'));

      await expect(regInput).toHaveValue('ZZ99 ZZZ');

      if (entryPath === '/') {
        await page.screenshot({ path: 'e2e-artifacts/form-preserved-after-404.png', fullPage: true });
      }
    });

    test(`503 dvsa_unavailable preserves the registration with a distinct message @ ${entryPath}`, async ({ page }) => {
      await mockCreateReport(page, fixtureErrorEnvelopes.dvsa_unavailable, 503);
      await page.goto(entryPath);

      const regInput = registrationInput(page);
      await regInput.fill('ZZ99ZZZ');
      await page.getByRole('button', { name: /check this car/i }).click();

      const banner = page.getByRole('alert');
      await expect(banner).toBeVisible();
      await expect(banner).toHaveText(mapErrorToMessage('dvsa_unavailable'));
      // The two error codes must not collapse to the same copy.
      expect(mapErrorToMessage('dvsa_unavailable')).not.toBe(mapErrorToMessage('vehicle_not_found'));

      await expect(regInput).toHaveValue('ZZ99 ZZZ');

      if (entryPath === '/') {
        await page.screenshot({ path: 'e2e-artifacts/form-preserved-after-503.png', fullPage: true });
      }
    });
  }

  test('429 rate_limited preserves the registration', async ({ page }) => {
    await mockCreateReport(page, fixtureErrorEnvelopes.rate_limited, 429);
    await page.goto('/app');

    const regInput = registrationInput(page);
    await regInput.fill('AB12CDE');
    await page.getByRole('button', { name: /check this car/i }).click();

    await expect(page.getByRole('alert')).toHaveText(mapErrorToMessage('rate_limited'));
    await expect(regInput).toHaveValue('AB12 CDE');
  });

  test('loading transition preserves the registration until success', async ({ page }) => {
    const release = await gateCreateReport(page, fixtureExactHigh, 200);
    await mockGetReport(page, fixtureExactHigh.report_token as string, fixtureExactHigh, 200);
    await page.goto('/app');

    const regInput = registrationInput(page);
    await regInput.fill('AB12CDE');
    await page.getByRole('button', { name: /check this car/i }).click();

    await expect(regInput).toHaveValue('AB12 CDE');
    await expect(page.getByRole('button', { name: /loading/i })).toBeDisabled();

    release();
    await expect(page).toHaveURL(new RegExp(`/app/report/${fixtureExactHigh.report_token}$`));
  });

  // ---------------------------------------------------------------------
  // (3) The historical remount bug: HomePage used to be recreated as a new
  // component type on every App re-render (including the one triggered by
  // getPublicStats() resolving), so React unmounted+remounted HeroForm and
  // wiped the input. Reproduced here by gating /api/stats behind a manual
  // release, typing part of the registration, resolving stats mid-type,
  // then finishing typing -- the resolved-stats re-render must not touch
  // what's already in the field, and typing must keep working afterwards.
  // ---------------------------------------------------------------------
  test('registration input survives /api/stats resolving mid-type', async ({ page }) => {
    const resolveStats = await gateStats(page);
    await page.goto('/app');

    const regInput = registrationInput(page);
    await regInput.pressSequentially('AB12', { delay: 20 });
    await expect(regInput).toHaveValue('AB12');

    resolveStats();
    // Concrete proof the resolved stats actually flowed into a HomePage
    // re-render (rather than an arbitrary sleep) before we keep typing.
    await expect(page.getByText(`${DEFAULT_STATS.mot_records} recorded MOT tests analysed`)).toBeVisible();
    await expect(page.getByText(/vehicles checked this month/i)).toHaveCount(0);

    await regInput.pressSequentially('CDE', { delay: 20 });
    await expect(regInput).toHaveValue('AB12 CDE');
  });

  // ---------------------------------------------------------------------
  // (4) Registration identifiers are stripped from legacy query URLs. The
  // replacement SEO handoff uses one-use sessionStorage; once the user edits
  // that value, the edit lock must keep it across a failed submit.
  // ---------------------------------------------------------------------
  test('legacy ?reg= is removed before analytics and is not used as form state', async ({ page }) => {
    await page.goto('/?reg=AB12CDE');
    await expect(page).toHaveURL(/\/$/);
    await expect(registrationInput(page)).toHaveValue('');
  });

  test('edited one-use session prefill survives a failed submit', async ({ page }) => {
    await mockCreateReport(page, fixtureErrorEnvelopes.vehicle_not_found, 404);
    await page.addInitScript(() => {
      window.sessionStorage.setItem('autosafe_pending_registration', 'AB12CDE');
    });
    await page.goto('/app');

    const regInput = registrationInput(page);
    await expect(regInput).toHaveValue('AB12 CDE');

    await regInput.fill('DE45FGH');
    await page.getByRole('button', { name: /check this car/i }).click();

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(regInput).toHaveValue('DE45 FGH');
  });

  // ---------------------------------------------------------------------
  // (5) The one path that's supposed to clear the form: a successful check
  // followed by "Check Another Vehicle" must land back on an EMPTY /app,
  // not carry anything over. Run against both entry paths per the wave
  // brief.
  // ---------------------------------------------------------------------
  for (const entryPath of ENTRY_PATHS) {
    test(`"Check Another Vehicle" resets to an empty form @ ${entryPath}`, async ({ page }) => {
      await mockCreateReport(page, fixtureExactHigh, 200);
      await mockGetReport(page, fixtureExactHigh.report_token as string, fixtureExactHigh, 200);
      await page.goto(entryPath);

      await registrationInput(page).fill('AB12CDE');
      await page.getByRole('button', { name: /check this car/i }).click();

      await expect(page).toHaveURL(new RegExp(`/app/report/${fixtureExactHigh.report_token}$`));

      await page.getByRole('button', { name: /check another vehicle/i }).click();

      await expect(page).toHaveURL(/\/app$/);
      await expect(page.getByRole('heading', { name: 'Will your car fail its MOT?' })).toBeVisible();
      await expect(registrationInput(page)).toHaveValue('');
    });
  }
});
