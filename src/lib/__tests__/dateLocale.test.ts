import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.doUnmock('../i18n'); vi.resetModules(); });

it.each([['it-IT', '27 dic', '26,7'], ['en-GB', '27 Dec', '26.7']])('date e decimali seguono la lingua scelta (%s)', async (locale, date, kg) => {
  vi.resetModules();
  vi.doMock('../i18n', () => ({ locale, t: (s: string) => s }));
  const { formatDate, formatKg, formatLoad, decimal } = await import('../ids');
  expect(formatDate('2026-12-27')).toBe(date);
  expect([formatKg(26.7), formatLoad(26.7), decimal(26.7)]).toEqual([kg, kg, kg]);
  // nel foglio del coach resta sempre la virgola
  const { weightForWeek } = await import('../photos');
  expect(weightForWeek([{ id: '1', date: '2027-01-04', week: 1, weightKg: 82.4 }], 1)).toBe('82,4');
});
