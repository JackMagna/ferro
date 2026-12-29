import { describe, expect, it } from 'vitest';
import { platesFor, usesBarbell, warmupFor } from '../plates';

const GYM = [20, 15, 10, 5, 2.5, 1.25];

describe('dischi per lato', () => {
  it('compone il carico con pochi dischi', () => {
    expect(platesFor(82.5, 20, GYM)).toEqual({ side: [20, 10, 1.25], total: 82.5 });
    expect(platesFor(20, 20, GYM)).toEqual({ side: [], total: 20 });
    expect(platesFor(100, 20, GYM)).toEqual({ side: [20, 20], total: 100 });
  });
  it('non si ferma al disco più pesante quando poi il resto non torna', () => {
    expect(platesFor(80, 20, [25, 20, 10])).toEqual({ side: [20, 10], total: 80 });
  });
  it('carico impossibile: il più vicino sotto; più leggero del bilanciere: niente', () => {
    expect(platesFor(81, 20, GYM)).toEqual({ side: [20, 10], total: 80 });
    expect(platesFor(15, 20, GYM)).toBeNull();
    expect(platesFor(NaN, 20, GYM)).toBeNull();
  });
});

describe('riscaldamento', () => {
  it('sale fino a sotto il carico di lavoro', () => {
    expect(warmupFor(100, 20, GYM).map((w) => [w.total, w.reps])).toEqual([[20, 10], [50, 8], [70, 5], [85, 2]]);
  });
  it('con poco carico toglie i gradini inutili', () => {
    expect(warmupFor(30, 20, GYM).map((w) => w.total)).toEqual([20, 25]);
    expect(warmupFor(20, 20, GYM)).toEqual([]);
  });
});

describe('esercizi con il bilanciere', () => {
  it('guarda il nome, poi la libreria', () => {
    expect(usesBarbell('Curl bilanciere')).toBe(true);
    expect(usesBarbell('Panca piana', { equipment: 'barbell' })).toBe(true);
    expect(usesBarbell('Panca piana manubri', { equipment: 'barbell' })).toBe(false);
    expect(usesBarbell('Leg press', { equipment: 'machine' })).toBe(false);
  });
});
