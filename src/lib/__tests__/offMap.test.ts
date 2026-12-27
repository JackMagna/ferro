import { describe, expect, it } from 'vitest';
import { entryFromProduct, parseOffProduct } from '../offMap';

const YOGURT = {
  code: '8001234567890', product_name: 'Yogurt greco', brands: 'Marca, Altra', nutriscore_grade: 'B', nova_group: 3, serving_quantity: '150',
  nutriments: { 'energy-kcal_100g': 97, proteins_100g: 9, carbohydrates_100g: 4, fat_100g: 5, fiber_100g: 0, sugars_100g: 4, salt_100g: 0.1 }
};

describe('Open Food Facts: lettura prodotto', () => {
  it('legge i valori per 100 g', () => {
    expect(parseOffProduct(YOGURT)).toMatchObject({ code: '8001234567890', name: 'Yogurt greco', brand: 'Marca', kcal100: 97, protein100: 9, carbs100: 4, fat100: 5, servingG: 150, nutriScore: 'b', nova: 3 });
  });
  it('ricava le kcal dai kJ se mancano', () => {
    const p = parseOffProduct({ code: '1234567', product_name: 'X', nutriments: { energy_100g: 418.4, proteins_100g: 1 } });
    expect(p?.kcal100).toBe(100);
  });
  it('preferisce il nome italiano', () => {
    expect(parseOffProduct({ ...YOGURT, product_name_it: 'Yogurt greco bianco' })?.name).toBe('Yogurt greco bianco');
  });
  it('se il nome italiano è vuoto usa quello generale', () => {
    expect(parseOffProduct({ ...YOGURT, product_name_it: '' })?.name).toBe('Yogurt greco');
    expect(parseOffProduct({ ...YOGURT, product_name: '', generic_name_it: 'Yogurt intero' })?.name).toBe('Yogurt intero');
  });
  it('scarta codici non validi e prodotti senza dati nutrizionali', () => {
    expect(parseOffProduct({ ...YOGURT, code: 'abc' })).toBeNull();
    expect(parseOffProduct({ code: '1234567', product_name: 'X', nutriments: {} })).toBeNull();
    expect(parseOffProduct(null)).toBeNull();
  });
  it('ignora valori negativi o non numerici', () => {
    const p = parseOffProduct({ ...YOGURT, nutriments: { 'energy-kcal_100g': 'x', proteins_100g: -3, carbohydrates_100g: '12,5' } });
    expect(p?.kcal100).toBeUndefined();
    expect(p?.protein100).toBeUndefined();
    expect(p?.carbs100).toBe(12.5);
  });
});

describe('Open Food Facts: valori per quantità', () => {
  const p = parseOffProduct(YOGURT)!;
  it('scala i valori sui grammi mangiati', () => {
    const e = entryFromProduct(p, 150);
    expect(e).toMatchObject({ name: 'Marca Yogurt greco', grams: 150, kcal: 146, proteinG: 13.5, carbsG: 6, fatG: 7.5, saltG: 0.2, barcode: '8001234567890', source: 'openfoodfacts', nutriScore: 'b', nova: 3 });
  });
  it('i dati mancanti restano mancanti', () => {
    const e = entryFromProduct(parseOffProduct({ code: '1234567', product_name: 'Solo kcal', nutriments: { 'energy-kcal_100g': 200 } })!, 50);
    expect(e.kcal).toBe(100);
    expect(e.proteinG).toBeUndefined();
    expect(e.fiberG).toBeUndefined();
  });
  it('grammi negativi non danno valori negativi', () => {
    expect(entryFromProduct(p, -10).kcal).toBe(0);
  });
});

describe('Open Food Facts: valori che non tornano', () => {
  const read = (nutriments: Record<string, number>) => parseOffProduct({ code: '1234567', product_name: 'X', nutriments });
  const BISCUITS = { proteins_100g: 7, carbohydrates_100g: 68, fat_100g: 17 }; // 453 kcal dai macro
  it('calorie mancanti o a zero: calcolate dai macro e segnate', () => {
    expect(read(BISCUITS)).toMatchObject({ kcal100: 453, issue: 'da-macro' });
    expect(read({ ...BISCUITS, 'energy-kcal_100g': 0 })).toMatchObject({ kcal100: 453, issue: 'da-macro' });
    expect(entryFromProduct(read(BISCUITS)!, 50)).toMatchObject({ kcal: 227, kcalEstimated: true });
  });
  it('con macro incompleti non inventa le calorie: restano da chiedere, non zero', () => {
    const p = read({ proteins_100g: 7, fat_100g: 17 })!;
    expect(p.kcal100).toBeUndefined();
    expect(entryFromProduct(p, 100).kcal).toBeUndefined();
  });
  it('kJ scritti al posto delle kcal', () => {
    expect(read({ ...BISCUITS, 'energy-kcal_100g': 1900 })).toMatchObject({ kcal100: 454, issue: 'da-kj' });
    expect(read({ proteins_100g: 0.3, carbohydrates_100g: 12, fat_100g: 0.2, 'energy-kcal_100g': 220 })).toMatchObject({ kcal100: 53, issue: 'da-kj' });
    expect(read({ 'energy-kcal_100g': 1650 })).toMatchObject({ kcal100: 394, issue: 'da-kj' });
  });
  it('impossibili o incoerenti: avvisa', () => {
    expect(read({ ...BISCUITS, 'energy-kcal_100g': 250 })).toMatchObject({ kcal100: 250, issue: 'da-controllare' });
    expect(read({ proteins_100g: 60, carbohydrates_100g: 60, fat_100g: 10, 'energy-kcal_100g': 400 })?.issue).toBe('da-controllare');
    expect(read({ 'energy-kcal_100g': 9000 })).toMatchObject({ kcal100: undefined, issue: 'da-controllare' });
  });
  it('lascia stare i valori giusti: olio, acqua, fibre, vino', () => {
    for (const [n, kcal] of [
      [{ proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 100, 'energy-kcal_100g': 900 }, 900],
      [{ proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0, 'energy-kcal_100g': 0 }, 0],
      [{ proteins_100g: 14, carbohydrates_100g: 24, fat_100g: 5, fiber_100g: 44, 'energy-kcal_100g': 285 }, 285],
      [{ proteins_100g: 0.1, carbohydrates_100g: 2.6, fat_100g: 0, alcohol_100g: 13, 'energy-kcal_100g': 83 }, 83]
    ] as [Record<string, number>, number][]) {
      const p = read(n);
      expect(p?.kcal100).toBe(kcal);
      expect(p?.issue).toBeUndefined();
    }
  });
});
