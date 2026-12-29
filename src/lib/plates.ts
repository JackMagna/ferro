import { normalize, type LibraryExercise } from './exerciseLibrary';
import { readJSON, writeJSON } from './storage';

/** Dischi per lato e serie di riscaldamento per gli esercizi con il bilanciere: solo suggerimenti, non si salvano nella seduta. */
export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5] as const;
export const BARS = [20, 15, 10, 7.5] as const;
const DEFAULT_PLATES: number[] = [20, 15, 10, 5, 2.5, 1.25];

const PLATES_KEY = 'irontrack:plates';
const BARS_KEY = 'irontrack:bars';

/** Dischi presenti in palestra, dal più pesante; restano su questo dispositivo. */
export function getPlates(): number[] {
  const saved = readJSON<unknown>(PLATES_KEY, null);
  const list = Array.isArray(saved) ? PLATES.filter((p) => saved.includes(p)) : [];
  return list.length ? list : DEFAULT_PLATES;
}
export const setPlates = (list: number[]) => writeJSON(PLATES_KEY, list);

/** Peso del bilanciere scelto per ogni esercizio (nome normalizzato); se non è stato cambiato 20 kg, 10 per il bilanciere EZ. */
export function getBar(exerciseName: string, ez = false): number {
  const v = readJSON<Record<string, number>>(BARS_KEY, {})[normalize(exerciseName)];
  return (BARS as readonly number[]).includes(v) ? v : ez || / ez /.test(` ${normalize(exerciseName)} `) ? 10 : BARS[0];
}
export function setBar(exerciseName: string, kg: number) {
  writeJSON(BARS_KEY, { ...readJSON<Record<string, number>>(BARS_KEY, {}), [normalize(exerciseName)]: kg });
}

/** Il nome vince sulla libreria: «Curl manubri» collegato alla foto con il bilanciere resta un esercizio con i manubri. */
export function usesBarbell(name: string, ex?: Pick<LibraryExercise, 'equipment'>): boolean {
  const n = ` ${normalize(name)} `;
  if (/ (manubri|manubrio|dumbbells?|db|cavo|cavi|cable|macchina|machine|multipower|smith|kettlebell|kb|elastico|elastici|landmine) /.test(n)) return false;
  if (/ (bilanciere|barbell|langhantel|barra) /.test(n)) return true;
  return ex?.equipment === 'barbell' || ex?.equipment === 'e-z curl bar';
}

export interface PlateLoad {
  /** dischi di un lato, dal più pesante */
  side: number[];
  /** peso che si ottiene davvero, bilanciere compreso */
  total: number;
}

/** Si conta in quarti di chilo per lato: tutti i dischi sono multipli esatti. */
const UNIT = 4;

/** Dischi da mettere su ogni lato, con il minor numero possibile; se il carico non si può comporre, il più vicino sotto. */
export function platesFor(kg: number, bar: number, available: readonly number[]): PlateLoad | null {
  if (!(kg >= bar) || kg > 600) return null;
  const goal = Math.floor(((kg - bar) / 2) * UNIT + 1e-6);
  const sizes = [...available].sort((a, b) => b - a);
  const count = [0];
  const pick: number[] = [];
  for (let u = 1; u <= goal; u++) {
    count[u] = Infinity;
    for (const p of sizes) {
      const from = u - p * UNIT;
      if (from >= 0 && count[from] + 1 < count[u]) { count[u] = count[from] + 1; pick[u] = p; }
    }
  }
  let u = goal;
  while (count[u] === Infinity) u--;
  const side: number[] = [];
  const total = bar + (u / UNIT) * 2;
  for (; u > 0; u -= pick[u] * UNIT) side.push(pick[u]);
  return { side: side.sort((a, b) => b - a), total };
}

export interface WarmupSet extends PlateLoad { reps: number }

/** Frazione del carico di lavoro e ripetizioni: si sale di peso e si cala di ripetizioni, per non arrivare stanchi. */
const RAMP = [[0.5, 8], [0.7, 5], [0.85, 2]] as const;

/** Serie di avvicinamento: bilanciere vuoto, poi tre gradini arrotondati ai dischi che ci sono. */
export function warmupFor(kg: number, bar: number, available: readonly number[]): WarmupSet[] {
  if (!(kg > bar)) return [];
  const out: WarmupSet[] = [{ side: [], total: bar, reps: 10 }];
  for (const [part, reps] of RAMP) {
    const load = platesFor(kg * part, bar, available);
    // gradini troppo vicini al precedente o al carico di lavoro non servono
    if (load && load.total >= out[out.length - 1].total + 5 && load.total <= kg - 5) out.push({ ...load, reps });
  }
  return out;
}
