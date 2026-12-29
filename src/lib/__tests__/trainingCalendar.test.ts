import { expect, it } from 'vitest';
import { monthGrid, shiftMonth } from '../trainingCalendar';

const s = (id: string, date: string, startedAt = 0) => ({ id, date, startedAt, dayTitle: id });

it('mese da lunedì a domenica, con le sedute nel loro giorno in ordine di ora', () => {
  const grid = monthGrid('2026-12', [s('sera', '2026-12-28', 2), s('mattina', '2026-12-28', 1), s('altro', '2026-11-28')]);
  expect(grid.length % 7).toBe(0);
  expect(grid[0]).toBeNull(); // il 1° dicembre 2026 è martedì
  expect(grid[1]?.date).toBe('2026-12-01');
  expect(grid.find((c) => c?.date === '2026-12-28')?.sessions.map((x) => x.id)).toEqual(['mattina', 'sera']);
  expect(grid.filter((c) => c?.sessions.length)).toHaveLength(1);
});

it('febbraio bisestile e cambio d’anno', () => {
  expect(monthGrid('2028-02', []).filter(Boolean)).toHaveLength(29);
  expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  expect(shiftMonth('2025-12', 1)).toBe('2026-01');
});
