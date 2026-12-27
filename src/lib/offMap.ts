import type { FoodEntry } from '../types';
import { t } from './i18n';

/** Prodotto Open Food Facts ridotto ai valori per 100 g che servono all'app. */
export interface OffProduct {
  code: string;
  name: string;
  brand?: string;
  kcal100?: number;
  protein100?: number;
  carbs100?: number;
  fat100?: number;
  fiber100?: number;
  sugar100?: number;
  salt100?: number;
  /** porzione indicata sulla confezione, in grammi */
  servingG?: number;
  nutriScore?: FoodEntry['nutriScore'];
  nova?: FoodEntry['nova'];
  /** cosa non andava nelle calorie o nei macro dichiarati, se qualcosa non andava */
  issue?: ProductIssue;
}

/**
 * - `da-macro`: le calorie mancavano, sono calcolate dai macro;
 * - `da-kj`: al posto delle kcal c'erano i kJ, sono convertite;
 * - `da-controllare`: calorie e macro non vanno d'accordo, o un valore è impossibile: decide la persona con l'etichetta.
 */
export type ProductIssue = 'da-macro' | 'da-kj' | 'da-controllare';

type Loose = Record<string, unknown>;
const KJ_PER_KCAL = 4.184;

const nonNeg = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Il primo testo non vuoto: spesso il nome italiano c'è ma è una stringa vuota. */
const firstText = (...values: unknown[]) => values.map((v) => (typeof v === 'string' ? v.trim() : '')).find(Boolean) ?? '';

/** 100 g di grasso puro fanno 900 kcal: oltre è un errore (con un margine per gli arrotondamenti). */
const MAX_KCAL_100 = 905;

/**
 * Controlla i valori per 100 g dichiarati: calorie mancanti, kJ scritti al posto delle kcal, numeri impossibili.
 * `alcohol` è il volume alcolico in %: le bevande alcoliche hanno calorie che non vengono dai macro.
 */
export function checkNutrition(p: OffProduct, alcohol = 0): OffProduct {
  const { protein100, carbs100, fat100 } = p;
  // con un macro mancante la somma sarebbe troppo bassa: meglio non stimare
  const complete = protein100 !== undefined && carbs100 !== undefined && fat100 !== undefined;
  const macros = [protein100, carbs100, fat100].map((v) => v ?? 0);
  if (macros.some((v) => v > 100) || macros[0] + macros[1] + macros[2] > 105) return { ...p, issue: 'da-controllare' };
  const expected = complete ? 4 * protein100 + 4 * carbs100 + 9 * fat100 + 2 * (p.fiber100 ?? 0) + 7 * 0.789 * alcohol : undefined;
  // 0 kcal con dei macro veri vuol dire «non compilato»
  if (p.kcal100 === undefined || (p.kcal100 === 0 && (expected ?? 0) > 20)) {
    return expected === undefined ? { ...p, kcal100: undefined } : { ...p, kcal100: Math.round(expected), issue: 'da-macro' };
  }
  const asKcal = Math.round(p.kcal100 / KJ_PER_KCAL);
  if (expected === undefined) {
    if (p.kcal100 <= MAX_KCAL_100) return p;
    return asKcal <= MAX_KCAL_100 ? { ...p, kcal100: asKcal, issue: 'da-kj' } : { ...p, kcal100: undefined, issue: 'da-controllare' };
  }
  const far = (kcal: number) => Math.abs(kcal - expected) > Math.max(50, expected * 0.3);
  if (!far(p.kcal100)) return p;
  // i kJ si riconoscono solo se convertiti tornano con i macro
  if (p.kcal100 > expected && !far(asKcal) && Math.abs(asKcal - expected) <= Math.max(15, expected * 0.2)) return { ...p, kcal100: asKcal, issue: 'da-kj' };
  if (p.kcal100 > MAX_KCAL_100) return { ...p, kcal100: Math.round(expected), issue: 'da-macro' };
  return { ...p, issue: 'da-controllare' };
}

/** Legge un prodotto dalla risposta di Open Food Facts (formato `product` dell'API v2 o di una ricerca). Null se non è utilizzabile. */
export function parseOffProduct(raw: unknown): OffProduct | null {
  const p = raw as Loose | null;
  if (!p || typeof p !== 'object') return null;
  const code = String(p.code ?? '').trim();
  if (!/^\d{6,14}$/.test(code)) return null;
  const name = firstText(p.product_name_it, p.product_name, p.generic_name_it, p.generic_name);
  const n = (p.nutriments ?? {}) as Loose;
  // le calorie mancanti si ricavano dai kJ
  const kj = nonNeg(n['energy-kj_100g']) ?? nonNeg(n['energy_100g']);
  const kcal = nonNeg(n['energy-kcal_100g']) ?? (kj !== undefined ? Math.round(kj / KJ_PER_KCAL) : undefined);
  const grade = String(p.nutriscore_grade ?? '').toLowerCase();
  const nova = Number(p.nova_group);
  const brand = String(p.brands ?? '').split(',')[0].trim();
  const out: OffProduct = {
    code,
    name: name || t('Prodotto senza nome'),
    brand: brand || undefined,
    kcal100: kcal,
    protein100: nonNeg(n.proteins_100g),
    carbs100: nonNeg(n.carbohydrates_100g),
    fat100: nonNeg(n.fat_100g),
    fiber100: nonNeg(n.fiber_100g),
    sugar100: nonNeg(n.sugars_100g),
    salt100: nonNeg(n.salt_100g),
    servingG: nonNeg(p.serving_quantity),
    nutriScore: ['a', 'b', 'c', 'd', 'e'].includes(grade) ? (grade as FoodEntry['nutriScore']) : undefined,
    nova: [1, 2, 3, 4].includes(nova) ? (nova as FoodEntry['nova']) : undefined
  };
  // senza nessun dato nutrizionale il prodotto non serve
  return out.kcal100 === undefined && out.protein100 === undefined && out.carbs100 === undefined && out.fat100 === undefined ? null : checkNutrition(out, nonNeg(n.alcohol_100g));
}

type ProductEntry = Omit<FoodEntry, 'id' | 'date' | 'mealType' | 'kcal' | 'grams'> & { grams: number; /** assente se il prodotto non le indica: vanno chieste, non sono zero */ kcal?: number };

/** Valori del pasto per `grams` grammi di prodotto. I dati mancanti restano mancanti. */
export function entryFromProduct(product: OffProduct, grams: number): ProductEntry {
  const g = Math.max(0, grams);
  const k = g / 100;
  const scale = (v?: number) => (v === undefined ? undefined : round1(v * k));
  // alimenti della tabella interna (codice "fdc-…"): niente codice a barre
  const fromTable = product.code.startsWith('fdc-');
  return {
    name: [product.brand, product.name].filter(Boolean).join(' ').slice(0, 80),
    grams: g,
    kcal: product.kcal100 === undefined ? undefined : Math.round(product.kcal100 * k),
    kcalEstimated: product.issue === 'da-macro' || undefined,
    proteinG: scale(product.protein100),
    carbsG: scale(product.carbs100),
    fatG: scale(product.fat100),
    fiberG: scale(product.fiber100),
    sugarG: scale(product.sugar100),
    saltG: scale(product.salt100),
    barcode: fromTable ? undefined : product.code,
    nutriScore: product.nutriScore,
    nova: product.nova,
    source: fromTable ? 'tabella' : 'openfoodfacts'
  };
}
