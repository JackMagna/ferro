import { describe, expect, it } from 'vitest';
import { confronto, dispositivi, inizioMese, intervallo, intervalloPrima, leggiStatistiche, lunedi, perVoce, piuGiorni, serie, tacche, type Statistiche } from '../statsView';

const giorno = (g: string, v: number, sc = 0, app: object = {}) => ({ giorno: g, visite: v ? { it: v } : {}, scarichi: sc ? { en: sc } : {}, app });
const dati = (oggi: string, giorni: object[], contatore = 'ok'): Statistiche => leggiStatistiche({ oggi, contatore, giorni, github: null })!;

describe('statistiche: lettura della risposta', () => {
  it('rifiuta ciò che non è una risposta dell’API', () => {
    expect(leggiStatistiche(null)).toBeNull();
    expect(leggiStatistiche('<html>')).toBeNull();
    expect(leggiStatistiche({ errore: 'accesso' })).toBeNull();
  });
  it('completa i campi mancanti, mette in ordine e scarta i valori non numerici', () => {
    const s = dati('2026-12-25', [{ giorno: '2026-12-25', visite: { it: 'x', en: 2 } }, { giorno: '2026-12-24' }, { giorno: 'boh' }]);
    expect(s.giorni.map((g) => g.giorno)).toEqual(['2026-12-24', '2026-12-25']);
    expect(s.giorni[1].visite).toEqual({ en: 2 });
    expect(s.giorni[0].app.m).toEqual({});
  });
  it('uno stato sconosciuto del contatore è un errore, non «ok»', () => {
    expect(dati('2026-12-25', [], 'altro').contatore).toBe('errore');
  });
});

describe('statistiche: date', () => {
  it('passa mesi, anni, bisestili e cambio dell’ora', () => {
    expect(piuGiorni('2026-12-31', 1)).toBe('2027-01-01');
    expect(piuGiorni('2028-02-28', 1)).toBe('2028-02-29');
    expect(piuGiorni('2026-10-25', 1)).toBe('2026-10-26');
    expect(inizioMese('2026-03-31', -1)).toBe('2026-02-01');
    expect(inizioMese('2026-01-15', -11)).toBe('2025-02-01');
  });
  it('la settimana comincia di lunedì, anche se oggi è domenica o lunedì', () => {
    expect(lunedi('2026-12-25')).toBe('2026-12-21');
    expect(lunedi('2026-12-27')).toBe('2026-12-21');
    expect(lunedi('2026-12-21')).toBe('2026-12-21');
  });
  it('i periodi comprendono oggi e non si sovrappongono al precedente', () => {
    expect(intervallo('7', '2026-12-25')).toEqual({ da: '2026-12-19', a: '2026-12-25' });
    expect(intervalloPrima('7', '2026-12-25')).toEqual({ da: '2026-12-12', a: '2026-12-18' });
    expect(intervallo('12m', '2026-12-25')).toEqual({ da: '2026-01-01', a: '2026-12-25' });
    expect(intervalloPrima('12m', '2026-12-25')).toEqual({ da: '2025-01-01', a: '2025-12-31' });
  });
});

describe('statistiche: conti', () => {
  it('dispositivi: g di oggi, s da lunedì (anche nel mese prima), m dal primo del mese', () => {
    const s = dati('2027-01-02', [
      giorno('2026-12-27', 0, 0, { g: { desktop: 9 }, s: { desktop: 9 }, m: { desktop: 9 } }),
      giorno('2026-12-28', 0, 0, { g: { desktop: 3 }, s: { desktop: 3 }, m: { desktop: 1 } }),
      giorno('2027-01-01', 0, 0, { g: { desktop: 2 }, s: {}, m: { desktop: 2 } }),
      giorno('2027-01-02', 0, 0, { g: { desktop: 2, 'ios-pwa': 1 }, s: { 'ios-pwa': 1 }, m: { 'ios-pwa': 1 } })
    ]);
    expect(dispositivi(s)).toEqual({ oggi: 3, settimana: 4, mese: 3 });
  });
  it('confronta col periodo prima solo se i dati lo coprono tutto', () => {
    const corti = [giorno('2026-12-13', 5), giorno('2026-12-20', 8)];
    expect(confronto(dati('2026-12-25', corti), '7', 'visite')).toEqual({ ora: 8, prima: null });
    expect(confronto(dati('2026-12-25', [giorno('2026-12-12', 1), ...corti]), '7', 'visite')).toEqual({ ora: 8, prima: 6 });
    expect(confronto(dati('2026-12-25', []), '7', 'scarichi')).toEqual({ ora: 0, prima: null });
  });
  it('serie: zero nei giorni vuoti, niente prima del primo dato', () => {
    const s = dati('2026-12-25', [giorno('2026-12-22', 4), giorno('2026-12-24', 2, 1)]);
    expect(serie(s, '30', 'visite')).toEqual([
      { id: '2026-12-22', valore: 4 }, { id: '2026-12-23', valore: 0 }, { id: '2026-12-24', valore: 2 }, { id: '2026-12-25', valore: 0 }
    ]);
    expect(serie(dati('2026-12-25', []), '30', 'visite')).toEqual([]);
  });
  it('serie: se i dati partono prima del periodo, il periodo è completo', () => {
    const s = dati('2026-12-25', [giorno('2026-10-01', 4)]);
    expect(serie(s, '7', 'visite')).toHaveLength(7);
    expect(serie(s, '90', 'visite').at(0)).toEqual({ id: '2026-10-01', valore: 4 });
  });
  it('serie per mese: somma le visite, per l’app conta i dispositivi del mese', () => {
    const s = dati('2026-12-25', [
      giorno('2026-10-30', 4, 0, { g: { desktop: 5 }, m: { desktop: 5 } }),
      giorno('2026-10-31', 1, 0, { g: { desktop: 5 }, m: {} }),
      giorno('2026-12-01', 2)
    ]);
    expect(serie(s, '12m', 'visite')).toEqual([{ id: '2026-10', valore: 5 }, { id: '2026-11', valore: 0 }, { id: '2026-12', valore: 2 }]);
    expect(serie(s, '12m', 'app')[0].valore).toBe(5);
    expect(serie(s, '30', 'app')).toHaveLength(30);
  });
  it('per voce: somma pagine uguali nei soli giorni scelti', () => {
    const s = dati('2026-12-25', [giorno('2026-12-01', 50), giorno('2026-12-24', 1), giorno('2026-12-25', 2)]);
    expect(perVoce(s.giorni, intervallo('7', s.oggi), (g) => g.visite)).toEqual({ it: 3 });
  });
  it('tacche tonde e intere, che contengono il massimo', () => {
    expect(tacche(0)).toEqual([0, 1]);
    expect(tacche(3)).toEqual([0, 1, 2, 3]);
    expect(tacche(37)).toEqual([0, 10, 20, 30, 40]);
    expect(tacche(1200)).toEqual([0, 500, 1000, 1500]);
  });
});
