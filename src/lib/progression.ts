import type { ProgramExercise, SetEntry, WorkoutSession } from '../types';
import { exercisePrescription, type Prescription } from './prescription';
import { planFor } from './activity';
import { isUnilateral } from './setDetails';

/**
 * Proposta di carico per il prossimo allenamento, da accettare con un tocco: non cambia mai i pesi da sola.
 * Confronta le serie fatte con quelle scritte nella scheda per la settimana in cui sono state fatte.
 */
export interface LoadProposal {
  kind: 'su' | 'giu';
  why: 'coach' | 'completato' | 'mancato';
  /** carichi dell'ultima volta e carichi proposti, uno per serie */
  from: number[];
  to: number[];
}

/** Oltre questa pausa i carichi vecchi non dicono più quanto si può alzare. */
const STALE_DAYS = 28;
/** Un passo più grande di questa parte del carico è un salto: servono due ripetizioni in più prima di farlo. */
const BIG_STEP = 0.1;
const DELOAD = 0.9;

const DAY_MS = 86_400_000;
const round = (kg: number, step: number) => Math.round(Math.round(kg / step) * step * 1000) / 1000;

/** Prescrizione a carico libero: serie con ripetizioni precise e nessun carico o percentuale del coach. */
function freeLoad(ex: ProgramExercise, week: number): Prescription | null {
  if (!ex.weeks[week] || planFor(ex, week).kind !== 'carico') return null;
  const p = exercisePrescription(ex, week);
  if (!p.understood || p.isMax || p.parts.some((x) => x.isMax) || p.percent || p.dropset) return null;
  if (p.load && !p.load.addKg) return null;
  return p;
}

/** Le serie fatte, una voce per serie: dei due lati vale il più debole. */
function logical(sets: SetEntry[]): { kg: number; reps: number }[] {
  if (!isUnilateral(sets)) return sets.map((s) => ({ kg: s.weightKg, reps: s.reps }));
  const byIndex = new Map<number, { kg: number; reps: number }>();
  for (const s of sets) {
    const old = byIndex.get(s.setIndex);
    byIndex.set(s.setIndex, old ? { kg: Math.min(old.kg, s.weightKg), reps: Math.min(old.reps, s.reps) } : { kg: s.weightKg, reps: s.reps });
  }
  return [...byIndex.values()];
}

const target = (p: Prescription, i: number, top: boolean) => {
  const list = top && p.repsMax ? p.repsMax : p.reps;
  return list[Math.min(i, list.length - 1)];
};
const reached = (done: { reps: number }[], p: Prescription, extra = 0) => done.length >= p.sets && done.every((s, i) => s.reps >= target(p, i, true) + extra);
const missed = (done: { reps: number }[], p: Prescription) => done.length >= p.sets && done.some((s, i) => s.reps < target(p, i, false));

export function proposeLoad(ex: ProgramExercise, week: number, sessions: WorkoutSession[], step: number, now = Date.now()): LoadProposal | null {
  // le cedimento («10-9-8..») calano apposta: non c'è un obiettivo da raggiungere
  if (ex.sectionType !== 'progressione' || ex.blockId) return null;
  const today = freeLoad(ex, week);
  if (!today || today.load) return null;

  // solo sedute di questo esercizio della scheda: per le altre non si sa quante ripetizioni erano previste
  const history = sessions
    .filter((s) => !s.importedFrom && s.sets.some((x) => x.exerciseId === ex.id && !x.replaces))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, 2)
    .map((s) => ({
      at: s.startedAt,
      goal: freeLoad(ex, s.weekNumber),
      done: logical(s.sets.filter((x) => x.exerciseId === ex.id).sort((a, b) => a.setIndex - b.setIndex))
    }));
  const [last, before] = history;
  if (!last?.goal || !last.done.length || last.done.some((s) => s.kg <= 0)) return null;
  if (now - last.at > STALE_DAYS * DAY_MS) return null;

  const from = Array.from({ length: today.sets }, (_, i) => last.done[Math.min(i, last.done.length - 1)].kg);
  const up = (why: LoadProposal['why']): LoadProposal => ({ kind: 'su', why, from, to: from.map((kg) => round(kg + step, 0.25)) });
  if (missed(last.done, last.goal)) {
    const twice = before?.goal && missed(before.done, before.goal) && Math.max(...before.done.map((s) => s.kg)) === Math.max(...last.done.map((s) => s.kg));
    if (!twice) return null;
    const to = from.map((kg) => Math.max(step, Math.min(round(kg * DELOAD, step), round(kg - step, 0.25))));
    return to.every((kg, i) => kg < from[i]) ? { kind: 'giu', why: 'mancato', from, to } : null;
  }
  if (today.increaseWeight) return up('coach');
  // questa settimana si fanno più ripetizioni dell'ultima volta: è già più difficile così
  if (target(today, 0, false) > target(last.goal, 0, true)) return null;
  const extra = step / Math.min(...from) > BIG_STEP ? 2 : 0;
  return reached(last.done, last.goal, extra) ? up('completato') : null;
}
