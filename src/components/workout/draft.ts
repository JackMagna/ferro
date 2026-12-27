import type { BlockResult, ProgramDay, ProgramExercise, SetLog, WorkoutProgram, WorkoutSession } from '../../types';
import { exercisePrescription } from '../../lib/prescription';
import { planFor, plannedTotals } from '../../lib/activity';
export { plannedSetCount } from '../../lib/activity';
import { lastSetsFor, personalBest } from '../../lib/stats';
import { plannedWeights } from '../../lib/load';
import { readJSON, removeKey, writeJSON } from '../../lib/storage';
import { isBonusSession } from '../../lib/bonusDay';
import { isOffProgramSession } from '../../lib/lessons';
import { isUnilateral, splitSides } from '../../lib/setDetails';

export interface WorkoutDraft {
  dayId: string;
  week: number;
  /** momento della prima serie completata */
  startedAt: number | null;
  sets: Record<string, SetLog[]>;
  exIndex: number;
  setIndex: number;
  hr: { sum: number; count: number; max: number };
  /** risultati dei blocchi (AMRAP, For Time…) scritti durante l'allenamento */
  blockResults?: Record<string, BlockResult>;
  /** note scritte sugli esercizi, per id dell'esercizio della scheda */
  notes?: Record<string, string>;
  /** esercizi sostituiti al volo: id dell'esercizio della scheda → esercizio fatto al suo posto */
  swaps?: Record<string, ExerciseSwap>;
  /** identifica questo allenamento per la notifica e l'orologio: i comandi di un altro allenamento si ignorano */
  run?: string;
  /** id dei comandi (notifica, orologio) già applicati: così nessuno vale due volte, anche se l'app si chiude a metà */
  cmds?: string[];
  /** «Termina» toccato sull'orologio: ora (ms) in cui l'allenamento è finito */
  finishAt?: number;
}

/** Esercizio fatto al posto di quello della scheda (macchina occupata, dolore…) */
export interface ExerciseSwap {
  /** id dell'esercizio con cui si salvano le serie: quello di un'altra giornata della scheda o «sub-…» */
  id: string;
  name: string;
  libraryId?: string;
}

const KEY = 'irontrack:workout-draft';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Una bozza rovinata o di una versione vecchia non deve mai far partire l'app in crash. */
export function isValidDraft(d: unknown): d is WorkoutDraft {
  const x = d as Partial<WorkoutDraft> | null;
  if (!x || typeof x !== 'object' || typeof x.dayId !== 'string' || !isNum(x.week) || !isNum(x.exIndex) || !isNum(x.setIndex)) return false;
  if (x.startedAt !== null && !isNum(x.startedAt)) return false;
  if (!x.hr || !isNum(x.hr.sum) || !isNum(x.hr.count) || !isNum(x.hr.max)) return false;
  if (!x.sets || typeof x.sets !== 'object') return false;
  return Object.values(x.sets).every(
    (list) => Array.isArray(list) && list.every((s) => s && isNum(s.weightKg) && isNum(s.reps) && typeof s.completed === 'boolean')
  ) && (x.blockResults === undefined || (typeof x.blockResults === 'object' && x.blockResults !== null))
    && (x.run === undefined || typeof x.run === 'string')
    && (x.finishAt === undefined || isNum(x.finishAt))
    && (x.cmds === undefined || (Array.isArray(x.cmds) && x.cmds.every((c) => typeof c === 'string')))
    && (x.notes === undefined || (typeof x.notes === 'object' && x.notes !== null && Object.values(x.notes).every((n) => typeof n === 'string')))
    && (x.swaps === undefined || (typeof x.swaps === 'object' && x.swaps !== null
      && Object.values(x.swaps).every((w) => !!w && typeof w.id === 'string' && typeof w.name === 'string')))
    && Object.values(x.sets).every((list) => list.every((s) => s.drops === undefined || (Array.isArray(s.drops) && s.drops.every((d) => d && isNum(d.weightKg) && isNum(d.reps)))));
}


export function loadDraft(): WorkoutDraft | null {
  const d = readJSON<unknown>(KEY, null);
  if (isValidDraft(d)) return d;
  if (d !== null) removeKey(KEY);
  return null;
}
export function saveDraft(d: WorkoutDraft) {
  writeJSON(KEY, d);
}
export function clearDraft() {
  removeKey(KEY);
}

export function draftHasProgress(d: WorkoutDraft | null): boolean {
  return !!d && Object.values(d.sets).some((list) => list.some((s) => s.completed));
}

/**
 * Serie iniziali: prescrizione della settimana + pesi usati l'ultima volta.
 * doneBefore (giorno bonus): serie già fatte in settimana per esercizio; si preparano solo quelle mancanti.
 */
export function buildDraft(day: ProgramDay, week: number, sessions: WorkoutSession[], doneBefore: Record<string, number> = {}): WorkoutDraft {
  const sets: Record<string, SetLog[]> = {};
  for (const ex of day.exercises) {
    const plan = planFor(ex, week);
    // dei due lati della stessa serie si guarda il primo: i carichi restano uno per serie
    const lastAll = lastSetsFor(sessions, ex.id, ex.name);
    const last = lastAll.filter((x, i) => !(x.side === 'dx' && lastAll[i - 1]?.side === 'sx'));
    if (plan.kind === 'tenuta') {
      const skip = Math.min(doneBefore[ex.id] ?? 0, plan.sets);
      sets[ex.id] = Array.from({ length: plan.sets - skip }, (_, j) => ({ weightKg: last[skip + j]?.weightKg ?? 0, reps: 0, durationSec: plan.timeSec, completed: false }));
      continue;
    }
    if (plan.kind !== 'carico') {
      // cardio, nuoto, blocchi, testo: una voce sola, con durata e distanza previste già scritte
      const totals = plannedTotals(plan);
      sets[ex.id] = (doneBefore[ex.id] ?? 0) > 0 ? [] : [{ weightKg: 0, reps: plan.kind === 'intervalli' ? plan.reps : 0, completed: false, ...totals }];
      continue;
    }
    const p = exercisePrescription(ex, week);
    const fallbackWeight = ex.sectionType === 'core' ? 0 : 20;
    const skip = Math.min(doneBefore[ex.id] ?? 0, p.reps.length);
    // carico del coach per la settimana, poi l'ultima volta (o quanto scritto a mano nel foglio), poi il valore di riserva
    const weights = plannedWeights({
      sets: p.reps.length,
      load: p.load,
      percent: p.percent,
      last: last.map((s) => s.weightKg),
      sheet: sheetLoadsFor(ex, week),
      oneRepMax: p.percent ? personalBest(sessions, ex.id, ex.name)?.oneRepMax : undefined,
      fallback: fallbackWeight
    });
    const planned = p.reps.slice(skip).map((reps, j) => ({ weightKg: weights[skip + j], reps, completed: false }));
    // l'ultima volta l'esercizio è stato fatto per lato: si riparte già divisi in sinistro e destro
    sets[ex.id] = isUnilateral(lastAll) ? splitSides(planned) : planned;
  }
  return { dayId: day.id, week, startedAt: null, sets, exIndex: 0, setIndex: 0, hr: { sum: 0, count: 0, max: 0 } };
}

/** L'esercizio come si fa oggi: quello della scheda o il suo sostituto (senza le note del coach, che erano per l'altro). */
export function withSwap(ex: ProgramExercise, swaps: Record<string, ExerciseSwap> | undefined): ProgramExercise {
  const w = swaps?.[ex.id];
  if (!w) return ex;
  return { ...ex, id: w.id, name: w.name, libraryId: w.libraryId, linkedBy: undefined, note: undefined, warmupNote: undefined };
}

export function firstOpen(list: SetLog[]): number {
  const i = list.findIndex((s) => !s.completed);
  return i === -1 ? 0 : i;
}

/** Cambia una serie. Un nuovo carico vale anche per le serie successive non ancora fatte. */
export function patchSet(d: WorkoutDraft, exerciseId: string, i: number, patch: Partial<SetLog>): WorkoutDraft {
  const list = [...(d.sets[exerciseId] ?? [])];
  list[i] = { ...list[i], ...patch };
  if (patch.weightKg !== undefined) {
    for (let j = i + 1; j < list.length; j++) if (!list[j].completed) list[j] = { ...list[j], weightKg: patch.weightKg };
  }
  return { ...d, sets: { ...d.sets, [exerciseId]: list } };
}

/** Segna una serie come fatta e passa alla prossima (o al prossimo esercizio). Su una serie già fatta non sposta niente. */
export function completeSet(d: WorkoutDraft, day: ProgramDay, exIndex: number, setIndex: number, at: number): WorkoutDraft {
  const id = day.exercises[exIndex].id;
  const list = [...(d.sets[id] ?? [])];
  const wasDone = list[setIndex].completed;
  list[setIndex] = { ...list[setIndex], completed: true };
  const nextOpen = list.findIndex((s, i) => i > setIndex && !s.completed);
  const nextEx = list.every((s) => s.completed) && exIndex < day.exercises.length - 1 ? exIndex + 1 : exIndex;
  return {
    ...d,
    startedAt: d.startedAt ?? at,
    sets: { ...d.sets, [id]: list },
    exIndex: wasDone ? d.exIndex : nextEx,
    setIndex: wasDone ? d.setIndex : nextEx !== exIndex ? firstOpen(d.sets[day.exercises[nextEx].id] ?? []) : nextOpen === -1 ? setIndex : nextOpen
  };
}

/** Carichi scritti a mano nel foglio: quelli della settimana, altrimenti dell'ultima settimana prima. */
export function sheetLoadsFor(ex: ProgramExercise, week: number): number[] | undefined {
  const loads = ex.sheetLoads;
  if (!loads) return undefined;
  if (loads[week]?.length) return loads[week];
  const prev = Object.keys(loads).map(Number).filter((w) => w < week && loads[w]?.length).sort((a, b) => b - a)[0];
  return prev !== undefined ? loads[prev] : undefined;
}

/** Allenamento suggerito: il giorno dopo l'ultimo fatto, nella stessa settimana del programma. Il giorno bonus non sposta la sequenza. */
export function suggestNext(program: WorkoutProgram, sessions: WorkoutSession[]): { dayId: string; week: number } {
  const last = sessions.filter((s) => !isBonusSession(s) && !isOffProgramSession(s)).sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!last) return { dayId: program.days[0]?.id ?? '', week: 1 };
  const idx = program.days.findIndex((d) => d.id === last.dayId);
  if (idx === -1) return { dayId: program.days[0]?.id ?? '', week: Math.min(last.weekNumber, program.totalWeeks) };
  const nextIdx = (idx + 1) % program.days.length;
  const week = nextIdx === 0 ? Math.min(program.totalWeeks, last.weekNumber + 1) : last.weekNumber;
  return { dayId: program.days[nextIdx].id, week: Math.max(1, week) };
}
