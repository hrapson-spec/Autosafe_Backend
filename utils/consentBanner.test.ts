// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Runs the real static/consent.js (the shared gate for standalone pages; index.html and
 * templates/seo_base.html carry the same banner block, pinned identical by pytest) in jsdom.
 * Covers the reserved-space contract: --consent-h is published while the banner shows and is
 * removed on an explicit choice, and consent semantics are unchanged (nothing stored or loaded
 * before a choice).
 */
const SOURCE = readFileSync(resolve(process.cwd(), 'static/consent.js'), 'utf8');

function run() {
  new Function(SOURCE)();
}

describe('consent banner reserved space', () => {
  let observers: Array<{ cb: () => void; disconnect: ReturnType<typeof vi.fn> }>;
  beforeEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
    document.documentElement.removeAttribute('style');
    localStorage.clear();
    observers = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal('ResizeObserver', class {
      cb: () => void;
      disconnect = vi.fn();
      constructor(cb: () => void) { this.cb = cb; observers.push(this); }
      observe() {}
    });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.id === 'consent-banner' ? 744 : 0;
      return { top, bottom: top + 56, left: 0, right: 390, x: 0, y: top, width: 390, height: 56, toJSON() {} } as DOMRect;
    });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('publishes the occupied bottom height on <html> and pads the body by it', () => {
    run();
    expect(document.getElementById('consent-banner')).not.toBeNull();
    expect(document.documentElement.style.getPropertyValue('--consent-h')).toBe('56px');
    const css = document.getElementById('consent-banner-style')!.textContent!;
    expect(css).toContain('body{padding-bottom:var(--consent-h,0px)}');
    expect(css).toContain('html[data-as-modal-open] #consent-banner{visibility:hidden}');
  });

  it('is zero while the banner is a top bar on short viewports', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    run();
    expect(document.documentElement.style.getPropertyValue('--consent-h')).toBe('0px');
  });

  it('re-measures when the banner is resized', () => {
    run();
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      const top = this.id === 'consent-banner' ? 700 : 0;
      return { top, bottom: top + 100, left: 0, right: 390, x: 0, y: top, width: 390, height: 100, toJSON() {} } as DOMRect;
    });
    observers[0].cb();
    expect(document.documentElement.style.getPropertyValue('--consent-h')).toBe('100px');
  });

  it('stores nothing and loads no tag before a choice; an explicit choice removes banner and reservation', () => {
    run();
    expect(localStorage.getItem('autosafe_consent')).toBeNull();
    expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
    (document.getElementById('consent-decline') as HTMLButtonElement).click();
    expect(localStorage.getItem('autosafe_consent')).toBe('declined');
    expect(document.getElementById('consent-banner')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--consent-h')).toBe('');
    expect(observers[0].disconnect).toHaveBeenCalled();
    expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
  });

  it('does not show (or reserve space) when a choice is already stored', () => {
    localStorage.setItem('autosafe_consent', 'declined');
    run();
    expect(document.getElementById('consent-banner')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--consent-h')).toBe('');
  });
});
