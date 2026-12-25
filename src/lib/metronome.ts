import { normalize } from './exerciseLibrary';
import { readJSON, writeJSON } from './storage';

/**
 * Metronomo per il ritmo delle ripetizioni: secondi di discesa, fermo e salita («3-1-1»), un battito al secondo.
 * Qui solo i conti; il suono sta in lib/sound.ts e i comandi in components/workout/Metronome.tsx.
 */
export type Phase = 'discesa' | 'fermo' | 'salita';
export interface Tempo { down: number; hold: number; up: number }
export interface Beat {
  /** ripetizione in corso, da 1; 0 durante il conto alla rovescia iniziale */
  rep: number;
  phase: Phase | 'pronti';
  /** secondi che mancano alla fine della fase, compreso questo */
  left: number;
  /** primo battito della fase */
  first: boolean;
}

export const DEFAULT_TEMPO: Tempo = { down: 3, hold: 1, up: 1 };
export const COUNT_IN = 3;
export const TEMPO_LIMITS: Record<keyof Tempo, [number, number]> = { down: [1, 8], hold: [0, 5], up: [1, 8] };

export function normalizeTempo(raw: unknown): Tempo {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<Tempo>;
  const pick = (k: keyof Tempo) => {
    const [min, max] = TEMPO_LIMITS[k];
    const v = p[k];
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : DEFAULT_TEMPO[k];
  };
  return { down: pick('down'), hold: pick('hold'), up: pick('up') };
}

export const repSeconds = (t: Tempo) => t.down + t.hold + t.up;
export const tempoText = (t: Tempo) => `${t.down}-${t.hold}-${t.up}`;

/** Il battito numero `n` (uno al secondo, da 0). I primi 3 sono il conto alla rovescia. */
export function beatAt(n: number, tempo: Tempo): Beat {
  if (n < COUNT_IN) return { rep: 0, phase: 'pronti', left: COUNT_IN - n, first: false };
  const i = n - COUNT_IN;
  const total = repSeconds(tempo);
  const rep = Math.floor(i / total) + 1;
  let s = i % total;
  for (const [phase, length] of [['discesa', tempo.down], ['fermo', tempo.hold], ['salita', tempo.up]] as const) {
    if (s < length) return { rep, phase, left: length - s, first: s === 0 };
    s -= length;
  }
  throw new Error('Ritmo non valido');
}

/* ---------- ritmo ricordato per ogni esercizio, sul dispositivo ---------- */
const KEY = 'irontrack:tempo';
const all = () => {
  const raw = readJSON<unknown>(KEY, {});
  return (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
};
export const getTempo = (exercise: string): Tempo => normalizeTempo(all()[normalize(exercise)]);
export const saveTempo = (exercise: string, tempo: Tempo) => {
  writeJSON(KEY, { ...all(), [normalize(exercise)]: tempo });
};
