import type { SetEntry, WorkoutProgram, WorkoutSession } from '../types';
import type { LibraryExercise, LibraryMuscle } from './exerciseLibrary';
import { suggestLibraryId } from './exerciseMatch';
import { setVolume } from './setDetails';
import { estimateOneRepMax } from './stats';

/** Statistiche avanzate di Ferro Plus: muscoli, confronto tra periodi, carico massimo previsto. Solo conti sui dati già salvati. */

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

export type ExerciseLookup = (set: Pick<SetEntry, 'exerciseId' | 'exerciseName'>) => LibraryExercise | undefined;

/** Da una serie salvata all'esercizio della libreria: prima il collegamento della scheda, poi il nome. */
export function exerciseLookup(program: WorkoutProgram, library: LibraryExercise[]): ExerciseLookup {
  const byId = new Map(library.map((e) => [e.id, e]));
  const linked = new Map<string, string>();
  for (const d of program.days) for (const e of d.exercises) {
    if (!e.libraryId) continue;
    linked.set(e.id, e.libraryId);
    linked.set(e.name.trim().toLowerCase(), e.libraryId);
  }
  const cache = new Map<string, LibraryExercise | undefined>();
  return ({ exerciseId, exerciseName }) => {
    const name = exerciseName.trim().toLowerCase();
    const key = `${exerciseId}|${name}`;
    if (!cache.has(key)) {
      const id = linked.get(exerciseId) ?? linked.get(name) ?? (library.length ? suggestLibraryId(exerciseName, library) : undefined);
      cache.set(key, id ? byId.get(id) : undefined);
    }
    return cache.get(key);
  };
}

/** Il secondo lato di una serie «per lato» non è una serie in più. */
const isSecondSide = (sets: SetEntry[], i: number) => sets[i].side === 'dx' && sets[i - 1]?.side === 'sx';
/** Le serie di solo cardio non allenano un muscolo «a serie». */
const isStrength = (s: SetEntry) => s.weightKg > 0 || (!s.distanceM && !s.durationSec);

export interface MuscleTotal {
  muscle: LibraryMuscle;
  /** serie: 1 se il muscolo è principale, mezza se è secondario */
  sets: number;
  /** kg × ripetizioni delle serie in cui è principale */
  volume: number;
}

/** Serie e volume di ogni muscolo, dal più allenato. `unknown`: serie di esercizi non riconosciuti. */
export function muscleTotals(sessions: WorkoutSession[], lookup: ExerciseLookup): { muscles: MuscleTotal[]; unknown: number } {
  const map = new Map<LibraryMuscle, MuscleTotal>();
  let unknown = 0;
  const of = (muscle: LibraryMuscle) => {
    if (!map.has(muscle)) map.set(muscle, { muscle, sets: 0, volume: 0 });
    return map.get(muscle)!;
  };
  for (const session of sessions) {
    session.sets.forEach((set, i) => {
      if (!isStrength(set)) return;
      const count = isSecondSide(session.sets, i) ? 0 : 1;
      const ex = lookup(set);
      if (!ex) {
        unknown += count;
        return;
      }
      for (const m of ex.primaryMuscles) {
        const t = of(m);
        t.sets += count;
        t.volume += setVolume(set);
      }
      for (const m of ex.secondaryMuscles) if (!ex.primaryMuscles.includes(m)) of(m).sets += count / 2;
    });
  }
  return { muscles: [...map.values()].filter((m) => m.sets > 0).sort((a, b) => b.sets - a.sets || b.volume - a.volume), unknown };
}

/** Le sedute degli ultimi `days` giorni (oggi compreso) e quelle dei `days` giorni prima. */
export function splitPeriods(sessions: WorkoutSession[], days: number, today: string): { current: WorkoutSession[]; previous: WorkoutSession[] } {
  const end = dayNumber(today);
  const ago = (s: WorkoutSession) => end - dayNumber(s.date);
  return {
    current: sessions.filter((s) => ago(s) >= 0 && ago(s) < days),
    previous: sessions.filter((s) => ago(s) >= days && ago(s) < days * 2)
  };
}

export interface PeriodTotals { sessions: number; sets: number; volume: number; minutes: number }

export function periodTotals(sessions: WorkoutSession[]): PeriodTotals {
  return {
    sessions: sessions.length,
    sets: sessions.reduce((n, s) => n + s.sets.filter((_, i) => !isSecondSide(s.sets, i)).length, 0),
    volume: Math.round(sessions.reduce((n, s) => n + s.totalVolumeKg, 0)),
    minutes: sessions.reduce((n, s) => n + s.durationMinutes, 0)
  };
}

/** Differenza in percento, arrotondata; null se prima non c'era niente con cui confrontare. */
export const changePercent = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

export interface Forecast {
  /** massimale stimato di oggi, secondo l'andamento */
  now: number;
  /** massimale previsto tra `weeks` settimane */
  next: number;
  weeks: number;
}

const WINDOW_DAYS = 84;
const MIN_POINTS = 4;
const MIN_SPAN_DAYS = 21;
/** Una retta su pochi punti può promettere troppo: la previsione non si allontana da oggi più del 10%. */
const MAX_CHANGE = 0.1;

/**
 * Massimale previsto: retta ai minimi quadrati sui massimali stimati delle ultime 12 settimane, prolungata di `weeks`.
 * Null con meno di 4 sedute, distribuite su meno di 3 settimane, o se l'esercizio non si fa da un mese.
 */
export function forecastMax(trend: { date: string; value: number }[], today: string, weeks = 4): Forecast | null {
  const end = dayNumber(today);
  const points = trend.map((p) => ({ x: dayNumber(p.date) - end, y: p.value })).filter((p) => p.x <= 0 && p.x > -WINDOW_DAYS && p.y > 0);
  if (points.length < MIN_POINTS) return null;
  const xs = points.map((p) => p.x);
  if (Math.max(...xs) - Math.min(...xs) < MIN_SPAN_DAYS || Math.max(...xs) < -28) return null;
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const mx = mean(xs);
  const my = mean(points.map((p) => p.y));
  const slope = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / points.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  const at = (x: number) => my + slope * (x - mx);
  const now = at(0);
  if (now <= 0) return null;
  const next = Math.min(now * (1 + MAX_CHANGE), Math.max(now * (1 - MAX_CHANGE), at(weeks * 7)));
  const round = (v: number) => Math.round(v * 10) / 10;
  return { now: round(now), next: round(next), weeks };
}

/** Carico per un certo numero di ripetizioni: l'inverso di estimateOneRepMax, arrotondato per difetto a 0,5 kg. */
export function loadForReps(oneRepMax: number, reps: number): number {
  const factor = estimateOneRepMax(1000, reps) / 1000;
  return Math.floor((oneRepMax / factor) * 2) / 2;
}
