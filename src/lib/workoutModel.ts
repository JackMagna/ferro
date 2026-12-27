import type { ProgramDay, SetLog } from '../types';
import { completeSet, firstOpen, patchSet, withSwap, type WorkoutDraft } from '../components/workout/draft';
import { planFor } from './activity';
import { SIDE_LABEL, logicalIndexes, logicalSetCount } from './setDetails';
import { getWeightStep } from './weightStep';
import { t } from './i18n';

/**
 * L'allenamento in corso com'è visto fuori dalla pagina: notifica del telefono e app per l'orologio.
 * La pagina manda il modello completo; notifica e orologio rispondono con dei comandi.
 * Se la pagina è sospesa o chiusa, il codice nativo applica da sé il comando al modello (WorkoutModel.java)
 * e la pagina lo ripete sulla bozza appena torna attiva: le due versioni devono dare lo stesso risultato,
 * e lo controllano gli stessi casi (native/android/shared/src/test/resources/workout-cases.json).
 */
export interface ModelSet {
  w: number;
  r: number;
  /** secondi, per le tenute */
  s: number;
  /** fatta */
  c: boolean;
  /** numero della serie da 0: i due lati della stessa serie hanno lo stesso */
  n: number;
  /** «serie 2 di 4» */
  l: string;
}
export interface ModelExercise {
  id: string;
  name: string;
  /** prescrizione del coach, com'è scritta */
  rx: string;
  rest: number;
  /** load = carico × ripetizioni, hold = tenuta, other = cardio, blocchi, testo */
  kind: 'load' | 'hold' | 'other';
  step: number;
  sets: ModelSet[];
}
export interface WorkoutModel {
  v: 1;
  run: string;
  /** ora della prima serie; 0 se l'allenamento è solo pronto */
  started: number;
  day: string;
  ei: number;
  si: number;
  /** fine del recupero (ms), 0 se non si recupera */
  endAt: number;
  restSec: number;
  /** false: niente suono né vibrazione (disattivati nelle impostazioni) */
  alert: boolean;
  /** l'orologio può leggere e mandare il battito (consenso dato) */
  hr: boolean;
  finishAt: number;
  /** comandi già compresi in questo modello */
  ack: string[];
  ex: ModelExercise[];
  labels: Record<string, string>;
}

/** Comando dalla notifica o dall'orologio. ex e set dicono su quale serie: un tocco ripetuto non ne segna due. */
export interface WorkoutCommand {
  id: string;
  run: string;
  t: 'done' | 'edit' | 'rest' | 'go' | 'finish';
  at: number;
  ex?: string;
  set?: number;
  w?: number;
  r?: number;
  s?: number;
  /** rest: nuova ora di fine, 0 per saltare; sec: durata totale, per il disegno */
  end?: number;
  sec?: number;
  /** finish: battito di tutto l'allenamento */
  hr?: { sum: number; count: number; max: number };
}
export interface RestChange { endAt: number; seconds: number }

/** Testi già tradotti nella lingua dell'app: notifica e orologio non hanno un dizionario loro. */
const labels = (): Record<string, string> => ({
  exDone: t('{name} · fatto', { name: '{name}' }),
  next: t('Passa al prossimo esercizio'),
  rest: t('Recupero'),
  restThen: t('Recupero · poi {next}', { next: '{next}' }),
  sub: t('{day} · {done} di {total} serie', { day: '{day}', done: '{done}', total: '{total}' }),
  endTitle: t('Recupero finito'),
  endDone: t('{name} completato: passa al prossimo esercizio', { name: '{name}' }),
  done: t('Serie fatta'),
  check: t('Fatto'),
  more: t('+30 s'),
  skip: t('Salta'),
  then: t('Poi {next}', { next: '{next}' }),
  load: t('Carico'),
  reps: t('Ripetizioni'),
  secs: t('Secondi'),
  bpm: t('battiti al minuto'),
  sets: t('{done} di {total} serie', { done: '{done}', total: '{total}' }),
  exercises: t('Esercizi'),
  finish: t('Termina'),
  finishAsk: t("Salvare l'allenamento?"),
  save: t('Salva'),
  back: t('Continua'),
  allDone: t('Allenamento completato'),
  saved: t('Allenamento inviato al telefono'),
  savedHint: t('Se non lo vedi tra i progressi, apri Allenamento in Ferro sul telefono.')
});

const kindOf = (kind: string): ModelExercise['kind'] => (kind === 'carico' ? 'load' : kind === 'tenuta' ? 'hold' : 'other');

function modelSets(list: SetLog[]): ModelSet[] {
  const idx = logicalIndexes(list);
  const total = logicalSetCount(list);
  return list.map((s, i) => ({
    w: s.weightKg,
    r: s.reps,
    s: s.durationSec ?? 0,
    c: s.completed,
    n: idx[i],
    l: t('serie {n} di {total}', { n: idx[i] + 1, total }) + (s.side ? ` · ${SIDE_LABEL[s.side]}` : '')
  }));
}

interface Input {
  day: ProgramDay;
  draft: WorkoutDraft;
  restEndAt: number;
  restSec: number;
  alert: boolean;
  watchHr: boolean;
}

export function workoutModel({ day, draft, restEndAt, restSec, alert, watchHr }: Input): WorkoutModel {
  const ei = Math.min(draft.exIndex, day.exercises.length - 1);
  const current = draft.sets[day.exercises[ei].id] ?? [];
  const resting = restEndAt > Date.now();
  return {
    v: 1,
    run: draft.run ?? '',
    started: draft.startedAt ?? 0,
    day: day.title,
    ei,
    si: Math.min(draft.setIndex, Math.max(0, current.length - 1)),
    endAt: resting ? restEndAt : 0,
    restSec: resting ? restSec : 0,
    alert,
    hr: watchHr,
    finishAt: draft.finishAt ?? 0,
    ack: draft.cmds ?? [],
    ex: day.exercises.map((e) => {
      const name = withSwap(e, draft.swaps).name;
      return { id: e.id, name, rx: e.weeks[draft.week] ?? '', rest: e.restTimeSec, kind: kindOf(planFor(e, draft.week).kind), step: getWeightStep(name), sets: modelSets(draft.sets[e.id] ?? []) };
    }),
    labels: labels()
  };
}

/** Quanti id di comandi già applicati si ricordano. */
const KEEP = 60;

/** Applica alla bozza i comandi non ancora visti. rest: il recupero deciso dall'ultimo comando, se è cambiato. */
export function applyCommands(draft: WorkoutDraft, day: ProgramDay, commands: WorkoutCommand[]): { draft: WorkoutDraft; rest?: RestChange } {
  let d = draft;
  let rest: RestChange | undefined;
  for (const c of commands) {
    if (c.run !== d.run || d.cmds?.includes(c.id)) continue;
    const r = d.finishAt ? { draft: d } : applyOne(d, day, c);
    d = { ...r.draft, cmds: [...(d.cmds ?? []), c.id].slice(-KEEP) };
    if (r.rest) rest = r.rest;
  }
  return { draft: d, rest };
}

function applyOne(d: WorkoutDraft, day: ProgramDay, c: WorkoutCommand): { draft: WorkoutDraft; rest?: RestChange } {
  if (c.t === 'rest') return { draft: d, rest: { endAt: c.end ?? 0, seconds: c.sec ?? 0 } };
  if (c.t === 'finish') {
    if (!d.startedAt) return { draft: d };
    const hr = c.hr && d.hr.count < c.hr.count ? c.hr : d.hr;
    return { draft: { ...d, hr, finishAt: c.at }, rest: { endAt: 0, seconds: 0 } };
  }
  const ei = day.exercises.findIndex((e) => e.id === c.ex);
  const ex = day.exercises[ei];
  const list = ex ? d.sets[ex.id] ?? [] : [];
  if (!ex || !list.length) return { draft: d };
  if (c.t === 'go') return { draft: { ...d, exIndex: ei, setIndex: firstOpen(list) } };

  const i = c.set ?? -1;
  if (!list[i] || list[i].completed) return { draft: d };
  const patch: Partial<SetLog> = {
    ...(c.w !== undefined && c.w !== list[i].weightKg ? { weightKg: c.w } : {}),
    ...(c.r !== undefined ? { reps: c.r } : {}),
    ...(c.s ? { durationSec: c.s } : {})
  };
  const patched = patchSet(d, ex.id, i, patch);
  if (c.t === 'edit') return { draft: patched };
  const kind = kindOf(planFor(ex, d.week).kind);
  const rests = kind !== 'other' && ex.restTimeSec > 0;
  return {
    draft: completeSet(patched, day, ei, i, c.at),
    rest: rests ? { endAt: c.at + ex.restTimeSec * 1000, seconds: ex.restTimeSec } : undefined
  };
}
