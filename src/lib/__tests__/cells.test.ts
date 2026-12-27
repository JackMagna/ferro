import { describe, expect, it } from 'vitest';
import { MIN_COLS, ROWS, cellClock, cellNumber, cellsFor, pairRow } from '../cells';

const width = (text: string, cols?: number) => {
  const xs = cellsFor(text, cols).map((c) => c.x);
  return [Math.min(...xs), Math.max(...xs)];
};

describe('numeri a caselle', () => {
  it('ogni carico e ogni tempo sta nella griglia, anche i più lunghi', () => {
    for (const text of ['0', '7,5', '32,5', '102,5', '102,25', '1500', '0:00', '12:30', '100:00', '-']) {
      const cells = cellsFor(text);
      expect(cells.length, text).toBeGreaterThan(0);
      for (const c of cells) {
        expect(c.x, text).toBeGreaterThanOrEqual(0);
        expect(c.x, text).toBeLessThan(MIN_COLS);
        expect(c.y, text).toBeGreaterThanOrEqual(1);
        expect(c.y, text).toBeLessThan(ROWS - 1);
      }
      expect(new Set(cells.map((c) => `${c.x},${c.y}`)).size, text).toBe(cells.length);
    }
  });
  it('le cifre sono tutte diverse tra loro, larghe e strette', () => {
    const drawing = (text: string, d: number) => JSON.stringify(cellsFor(text.replace('#', String(d))));
    for (const text of ['#', '10#,25']) {
      expect(new Set(Array.from({ length: 10 }, (_, d) => drawing(text, d))).size).toBe(10);
    }
  });
  it('il numero è al centro', () => {
    const [from, to] = width('32,5', 31);
    expect(Math.abs(from - (30 - to))).toBeLessThanOrEqual(1);
  });
  it('salta i caratteri senza disegno', () => {
    expect(cellsFor('32 kg')).toEqual(cellsFor('32'));
  });
  it('le caselle non si incrociano e chi è già a posto non si muove', () => {
    const pairs = pairRow([1, 5, 9], [1, 6, 9, 14]);
    expect(pairs).toEqual([[0, 0], [1, 1], [2, 2]]);
    const long = pairRow([0, 3, 4, 10, 15], [2, 4, 11, 12]);
    long.forEach(([i, j], k) => {
      if (!k) return;
      expect(i).toBeGreaterThan(long[k - 1][0]);
      expect(j).toBeGreaterThan(long[k - 1][1]);
    });
  });
  it('una casella lontana si spegne invece di attraversare il riquadro', () => {
    expect(pairRow([0], [20])).toEqual([]);
  });
  it('testi del riquadro', () => {
    expect(cellNumber(52.125)).toBe('52,13');
    expect(cellNumber(80)).toBe('80');
    expect(cellClock(125)).toBe('2:05');
  });
});
