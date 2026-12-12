import type { Locator, Page } from '@playwright/test';

export function registrationInput(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Registration Number' });
}
