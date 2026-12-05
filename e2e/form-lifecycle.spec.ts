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
  // ---------------------------------------------------------------------
  // (1) & (2): a failed submission must leave both fields exactly as typed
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

      await expect(regInput).toHaveValue('ZZ99ZZZ');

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

      await expect(regInput).toHaveValue('ZZ99ZZZ');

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
    await expect(regInput).toHaveValue('AB12CDE');
  });

  test('loading transition preserves the registration until success', async ({ page }) => {
    const release = await gateCreateReport(page, fixtureExactHigh, 200);
    await mockGetReport(page, fixtureExactHigh.report_token as string, fixtureExactHigh, 200);
    await page.goto('/app');

    const regInput = registrationInput(page);
    await regInput.fill('AB12CDE');
    await page.getByRole('button', { name: /check this car/i }).click();

    await expect(regInput).toHaveValue('AB12CDE');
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
    await expect(regInput).toHaveValue('AB12CDE');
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
    await expect(regInput).toHaveValue('AB12CDE');

    await regInput.fill('DE45FGH');
    await page.getByRole('button', { name: /check this car/i }).click();

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(regInput).toHaveValue('DE45FGH');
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
      await expect(page.getByRole('heading', { name: 'Fix it before they find it.' })).toBeVisible();
      await expect(registrationInput(page)).toHaveValue('');
    });
  }

  // ---------------------------------------------------------------------
  // (6) Registration-only card (SITE_SPEC_20261205 R1): no postcode field,
  // inline format guidance on an invalid submit, error border (not green)
  // after vehicle_not_found, and the example car.
  // ---------------------------------------------------------------------
  test('the lookup card has no postcode field and the button stays clickable', async ({ page }) => {
    await page.goto('/app');
    await expect(page.locator('#postcode')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /check this car/i })).toBeEnabled();
  });

  test('an invalid submit shows the inline helper and sends no request', async ({ page }) => {
    let created = 0;
    await page.route('**/api/v2/reports', (route) => {
      created += 1;
      return route.abort();
    });
    await page.goto('/app');
    await page.getByRole('button', { name: /check this car/i }).click();
    await expect(page.getByText('Enter a valid UK registration, e.g. AB12 CDE')).toBeVisible();
    await expect(registrationInput(page)).toHaveAttribute('aria-invalid', 'true');
    expect(created).toBe(0);
  });

  test('vehicle_not_found swaps the green success border for the error border', async ({ page }) => {
    await mockCreateReport(page, fixtureErrorEnvelopes.vehicle_not_found, 404);
    await page.goto('/app');
    const regInput = registrationInput(page);
    await regInput.fill('ZZ99ZZZ');
    await regInput.blur();
    await expect(regInput).toHaveClass(/border-green-300/);
    await page.getByRole('button', { name: /check this car/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(regInput).toHaveClass(/border-red-300/);
    await expect(regInput).not.toHaveClass(/border-green-300/);
    await expect(regInput).toHaveAttribute('aria-invalid', 'true');
  });

  test('"Try an example car" opens the badged example report without any API call', async ({ page }) => {
    const apiCalls: string[] = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/api/v2/')) apiCalls.push(req.url());
    });
    await page.goto('/');
    await page.getByRole('link', { name: 'Try an example car' }).click();
    await expect(page).toHaveURL(/\/app\/example$/);
    await expect(page.getByTestId('example-badge')).toHaveText('Example report — not a real vehicle');
    await expect(page.getByText('Check these first')).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    expect(apiCalls).toEqual([]);
    await page.getByTestId('example-check-own-car').click();
    await expect(page).toHaveURL(/\/$/);
  });
});
