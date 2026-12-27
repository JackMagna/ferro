import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.doUnmock('../i18n'); vi.resetModules(); });

it.each([['it-IT', '27 dic'], ['en-GB', '27 Dec']])('le date seguono la lingua scelta (%s)', async (locale, text) => {
  vi.resetModules();
  vi.doMock('../i18n', () => ({ locale }));
  const { formatDate } = await import('../ids');
  expect(formatDate('2026-12-27')).toBe(text);
});
