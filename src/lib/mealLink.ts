import type { FoodEntry, MealType } from '../types';
import { MEAL_TYPES, addDays, kcalFromMacros } from './nutrition';
import { t } from './i18n';

/**
 * Link del pasto: un assistente (Claude o un altro) prepara un indirizzo con i cibi mangiati, la persona lo tocca
 * e Ferro mostra il pasto da confermare. Non si salva mai niente da solo.
 *
 * https://ferroworkout.com/pasto/#pasto=pranzo&data=2026-12-27&cibo=Pasta+al+pomodoro;180;310;10;60;4&cibo=…
 *
 * I dati stanno dopo il #: il browser non manda quella parte al server, quindi non passano dal sito di Ferro.
 * Ogni `cibo` è: nome;grammi;kcal;proteine;carboidrati;grassi;fibre;zuccheri;sale (i valori ignoti restano vuoti).
 */
export const MEAL_LINK_BASE = 'https://ferroworkout.com/pasto/';
export const MAX_LINK_FOODS = 20;
const MAX_LINK_LENGTH = 6000;

export type LinkedFood = Pick<FoodEntry, 'name' | 'grams' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG' | 'sugarG' | 'saltG' | 'kcalEstimated'> & {
  /** assente se il link non le indica e non si possono calcolare: le scrive la persona */
  kcal?: number;
};
export interface MealLink { mealType: MealType; /** AAAA-MM-GG, solo se nel link c'è una data accettabile */ date?: string; foods: LinkedFood[] }

/** Numero scritto con punto o virgola, tra 0 e `max`; undefined se manca o non è credibile. */
function numberIn(text: string | undefined, max: number): number | undefined {
  const s = (text ?? '').trim().replace(',', '.');
  if (!/^\d{1,6}(\.\d{1,6})?$/.test(s)) return undefined;
  const n = Number(s);
  return n <= max ? Math.round(n * 10) / 10 : undefined;
}

/** Testo su una riga, senza caratteri di controllo o invisibili: finisce nel diario o nella scheda. */
export const plainText = (raw: unknown, max: number) => (typeof raw === 'string' ? raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

function readFood(raw: string): LinkedFood | null {
  const parts = raw.split(';');
  const [proteinG, carbsG, fatG, fiberG, sugarG] = [3, 4, 5, 6, 7].map((i) => numberIn(parts[i], 1000));
  return linkedFood({ name: parts[0], grams: numberIn(parts[1], 5000), kcal: numberIn(parts[2], 5000), proteinG, carbsG, fatG, fiberG, sugarG, saltG: numberIn(parts[8], 100) });
}

/** Cibo preparato da un assistente, con valori già controllati: se le calorie mancano si calcolano dai macro. */
export function linkedFood(v: Omit<LinkedFood, 'kcalEstimated'>): LinkedFood | null {
  const name = plainText(v.name, 80);
  if (!name) return null;
  const { kcal: written, proteinG, carbsG, fatG, fiberG, sugarG, saltG } = v;
  const complete = proteinG !== undefined && carbsG !== undefined && fatG !== undefined;
  const computed = complete ? kcalFromMacros(proteinG, carbsG, fatG) : undefined;
  const missing = written === undefined || (written === 0 && (computed ?? 0) > 20);
  return {
    name,
    grams: v.grams || undefined,
    kcal: missing ? computed : Math.round(written),
    kcalEstimated: (missing && computed !== undefined) || undefined,
    proteinG, carbsG, fatG, fiberG, sugarG,
    saltG
  };
}

/** Data del link se è una data vera, al massimo di domani e non più vecchia di un anno. */
export function readDate(raw: string | null, today: string): string | undefined {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T12:00:00Z`))) return undefined;
  if (addDays(raw, 0) !== raw) return undefined;
  return raw <= addDays(today, 1) && raw >= addDays(today, -366) ? raw : undefined;
}

/** Legge i dati dopo il #; null se non è un link del pasto o non contiene nessun cibo. */
export function readMealHash(hash: string, today: string): MealLink | null {
  const text = hash.replace(/^#/, '');
  if (!text || text.length > MAX_LINK_LENGTH) return null;
  const params = new URLSearchParams(text);
  const foods = params.getAll('cibo').slice(0, MAX_LINK_FOODS).flatMap((raw) => readFood(raw) ?? []);
  if (!foods.length) return null;
  const type = (params.get('pasto') ?? '').trim().toLowerCase() as MealType;
  return { mealType: MEAL_TYPES.includes(type) ? type : 'altro', date: readDate(params.get('data'), today), foods };
}

/** Legge un link del pasto intero: la pagina /pasto/ del sito o l'app aperta con gli stessi dati dopo il #. */
export function readMealLink(href: string, today: string): MealLink | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  return /^https?:$/.test(url.protocol) && /^\/(pasto\/?|app\/?)?$/.test(url.pathname) ? readMealHash(url.hash, today) : null;
}

/** Cerca un link del pasto dentro la risposta incollata dell'assistente. */
export function findMealLink(text: string, today: string): MealLink | null {
  for (const candidate of text.match(/https?:\/\/[^\s<>"'`]+/g) ?? []) {
    // il link può essere scritto in Markdown, [testo](link), o in fondo a una frase
    const found = readMealLink(candidate.replace(/[)\].,;:!?*]+$/, ''), today);
    if (found) return found;
  }
  return null;
}

/** true se nel diario c'è già questo stesso pasto: capita toccando due volte il link nella chat. */
export function alreadyLogged(foods: Pick<FoodEntry, 'name' | 'kcal'>[], meals: FoodEntry[], date: string, mealType: MealType): boolean {
  const day = meals.filter((m) => m.date === date && m.mealType === mealType);
  return foods.length > 0 && foods.every((f) => day.some((m) => m.name === f.name && m.kcal === f.kcal));
}

// Una chiave di traduzione per riga. I nomi dei parametri, i valori di "pasto" e l'ordine dei campi sono uguali in ogni lingua: li legge readMealHash.
export const MEAL_LINK_PROMPT = [
  t('Quando ti descrivo, ti detto o ti mostro in foto quello che ho mangiato, prepara un link che apre il pasto nella mia app Ferro. Nell’app controllo i valori e confermo io.'),
  '',
  t('REGOLE'),
  t('1. Un link per ogni pasto, con questa forma (tutto su una riga):'),
  `${MEAL_LINK_BASE}#pasto=pranzo&data=${t('AAAA-MM-GG')}&cibo=${t('Nome;grammi;kcal;proteine;carboidrati;grassi;fibre;zuccheri;sale')}`,
  t('2. "pasto" è uno solo di questi valori: colazione, spuntino-mattina, pranzo, spuntino-pomeriggio, cena, altro. "data" è il giorno in cui ho mangiato: se non lo sai con certezza, togli il parametro.'),
  t('3. Ripeti "&cibo=" per ogni alimento, al massimo {n}. I campi sono separati da punto e virgola, sempre in quest’ordine.', { n: MAX_LINK_FOODS }),
  t('4. I valori sono quelli della quantità che ho mangiato, non per 100 g. Solo numeri, con il punto decimale e senza unità.'),
  t('5. Se un valore non lo sai, lascia vuoto il campo ma tieni il punto e virgola. Non scrivere zero al posto di un dato che manca.'),
  t('6. Se fotografo un’etichetta usa i suoi valori. Altrimenti stimali e dimmi in una riga che cosa hai stimato. Se non è chiaro quanto ho mangiato, chiedimelo.'),
  t('7. Nei nomi scrivi gli spazi come + e non usare i caratteri & # ; %. Non mettere nel link il mio nome o altri dati personali.'),
  t('8. Dai il link come collegamento cliccabile, con il testo «Apri in Ferro».'),
  '',
  t('ESEMPIO'),
  `${MEAL_LINK_BASE}#pasto=pranzo&cibo=${t('Pasta+al+pomodoro')};250;380;12;70;5;4;8;1&cibo=${t('Mela')};150;78;0.4;20;0.3;3.6;16;`
].join('\n');
