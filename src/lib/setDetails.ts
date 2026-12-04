import type { DropStep, ExerciseNote, ProgramDay, SetEntry, SetLog, Side, WorkoutProgram, WorkoutSession } from '../types';
import { normalize } from './exerciseLibrary';
import { t } from './i18n';

/**
 * Dettagli della serie chiesti dalle recensioni delle altre app:
 * - serie per lato (sinistro/destro) negli esercizi unilaterali;
 * - dropset (scalate di carico subito dopo la serie);
 * - nota della volta scorsa;
 * - esercizio sostituito al volo.
 * Tutti i campi sono facoltativi: sessioni e bozze vecchie restano valide.
 */

export const SIDE_LABEL: Record<Side, string> = { sx: t('Sx'), dx: t('Dx') };

/** Numero della serie (da 0) di ogni voce: i due lati della stessa serie hanno lo stesso numero. */
export function logicalIndexes(list: Pick<SetLog, 'side'>[]): number[] {
  let n = -1;
  return list.map((s, i) => {
    const pairedWithPrevious = s.side === 'dx' && list[i - 1]?.side === 'sx';
    if (!pairedWithPrevious) n++;
    return n;
  });
}

/** Quante serie vere (un lato sinistro + destro conta una volta). */
export function logicalSetCount(list: Pick<SetLog, 'side'>[]): number {
  const idx = logicalIndexes(list);
  return idx.length ? idx[idx.length - 1] + 1 : 0;
}

export const isUnilateral = (list: Pick<SetLog, 'side'>[]) => list.some((s) => !!s.side);

/** «Serie 2» oppure «Serie 2 · Sx». */
export function setLabel(list: Pick<SetLog, 'side'>[], i: number, lower = false): string {
  const n = logicalIndexes(list)[i] + 1;
  const side = list[i]?.side;
  if (side) return lower ? t('serie {n} · {lato}', { n, lato: SIDE_LABEL[side] }) : t('Serie {n} · {lato}', { n, lato: SIDE_LABEL[side] });
  return lower ? t('serie {n}', { n }) : t('Serie {n}', { n });
}

/** Divide in sinistro e destro le serie ancora da fare; quelle completate restano come sono. */
export function splitSides(list: SetLog[]): SetLog[] {
  return list.flatMap((s) =>
    s.completed || s.side ? [s] : [{ ...s, side: 'sx' as const }, { ...s, side: 'dx' as const }]
  );
}

/** Riunisce le coppie sinistro/destro ancora da fare in una serie sola. */
export function mergeSides(list: SetLog[]): SetLog[] {
  const out: SetLog[] = [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.completed || !s.side) {
      out.push(s);
      continue;
    }
    const next = list[i + 1];
    if (s.side === 'sx' && next?.side === 'dx' && !next.completed) i++;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { side: _side, ...rest } = s;
    out.push(rest);
  }
  return out;
}

/** Carico proposto per la scalata successiva: circa il 20% in meno, al passo del carico. */
export function nextDrop(from: { weightKg: number; reps: number }, step: number): DropStep {
  const raw = from.weightKg * 0.8;
  const weightKg = Math.max(0, Math.round(Math.round(raw / step) * step * 1000) / 1000);
  return { weightKg: weightKg < from.weightKg ? weightKg : Math.max(0, from.weightKg - step), reps: from.reps };
}

/** Volume di una serie comprese le scalate. */
export const setVolume = (s: Pick<SetEntry, 'weightKg' | 'reps' | 'drops'>) =>
  s.weightKg * s.reps + (s.drops ?? []).reduce((t, d) => t + d.weightKg * d.reps, 0);

/** Testo breve delle scalate: «↘ 50×6 ↘ 40×5». */
export function dropsText(drops: DropStep[] | undefined, fmt: (n: number) => string): string {
  return (drops ?? []).map((d) => `↘ ${fmt(d.weightKg)}×${d.reps}`).join(' ');
}

const sameName = (a: string, b: string) => normalize(a) === normalize(b);

/** Ultima nota scritta per un esercizio (per id o per nome), con la data. */
export function lastNoteFor(sessions: WorkoutSession[], exerciseId: string, exerciseName: string): { text: string; date: string } | null {
  const sorted = [...sessions].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0) || b.date.localeCompare(a.date));
  for (const s of sorted) {
    const n = s.notes?.find((x) => x.text.trim() && (x.exerciseId === exerciseId || sameName(x.exerciseName, exerciseName)));
    if (n) return { text: n.text.trim(), date: s.date };
  }
  return null;
}

/** Note della seduta da salvare: solo quelle non vuote. */
export function sessionNotes(notes: { exerciseId: string; exerciseName: string; text: string }[]): ExerciseNote[] {
  return notes.map((n) => ({ ...n, text: n.text.trim() })).filter((n) => n.text);
}

/** Id stabile per un esercizio scritto a mano come sostituto («Hack squat» → «sub-hacksquat»). */
export const substituteId = (name: string) => `sub-${normalize(name).replace(/[^a-z0-9]+/g, '')}`;

/** Esercizio da conteggiare nella scheda: il sostituto vale per l'esercizio che ha preso il posto. */
export const plannedExerciseId = (s: Pick<SetEntry, 'exerciseId' | 'replaces'>) => s.replaces || s.exerciseId;

/**
 * Esercizi tra cui scegliere il sostituto: quelli degli altri giorni della scheda (con il loro id, così record
 * e ultimo carico restano uniti) e quelli già fatti in passato. Esclusi quelli del giorno in corso.
 */
export function swapOptions(
  program: WorkoutProgram,
  day: ProgramDay,
  sessions: WorkoutSession[]
): { id?: string; name: string; libraryId?: string; hint?: string }[] {
  const seen = new Set(day.exercises.map((e) => normalize(e.name)));
  const ids = new Set(day.exercises.map((e) => e.id));
  const out: { id?: string; name: string; libraryId?: string; hint?: string }[] = [];
  for (const d of program.days) {
    if (d.id === day.id) continue;
    for (const e of d.exercises) {
      const k = normalize(e.name);
      if (!k || seen.has(k) || ids.has(e.id) || e.blockId) continue;
      seen.add(k);
      out.push({ id: e.id, name: e.name, libraryId: e.libraryId, hint: d.title });
    }
  }
  const sorted = [...sessions].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  for (const s of sorted) {
    for (const x of s.sets) {
      const k = normalize(x.exerciseName);
      if (!k || seen.has(k) || ids.has(x.exerciseId) || x.durationSec || x.distanceM) continue;
      seen.add(k);
      out.push({ id: x.exerciseId || undefined, name: x.exerciseName, hint: t('Già fatto') });
    }
  }
  return out;
}
