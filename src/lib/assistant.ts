import type { MealType, Measurement, SetEntry, WorkoutProgram, WorkoutSession } from '../types';
import type { LibraryExercise } from './exerciseLibrary';
import { normalize } from './exerciseLibrary';
import { suggestLibraryId } from './exerciseMatch';
import { ASSISTANT_DAY_ID, isOffProgramSession } from './lessons';
import { linkedFood, plainText, readDate, MAX_LINK_FOODS, type MealLink } from './mealLink';
import { MEAL_TYPES } from './nutrition';
import { blankProgram } from './programFile';
import { volumeOf } from './stats';

/**
 * Collegamento con Claude, ChatGPT e Gemini (MCP). Il server del sito (api/mcp.js) scrive nel documento della persona:
 * - `assistants.{id}`: i collegamenti attivi; togliere il campo li chiude subito;
 * - `proposals.{id}`: quello che l'assistente ha preparato. Qui si rilegge da capo, senza fidarsi, e si salva solo dopo la conferma.
 */
export const MCP_URL = 'https://ferroworkout.com/mcp';

export interface AssistantGrant { id: string; name: string; at: number; lastAt: number; health: boolean; propose: boolean }

export interface ProposedSet { weightKg: number; reps: number; durationSec?: number; distanceM?: number }
export interface ProposedWorkout {
  date: string;
  title: string;
  startTime?: string;
  minutes?: number;
  dayId?: string;
  week?: number;
  exercises: { name: string; note?: string; sets: ProposedSet[] }[];
}
export interface ProposedProgram {
  title: string;
  totalWeeks: number;
  guidelines?: string;
  days: { title: string; subtitle?: string; exercises: { name: string; libraryId?: string; note?: string; restSec: number; weeks: Record<number, string> }[] }[];
}
export type ProposedMeasurement = Pick<Measurement, 'date' | 'weightKg' | 'bodyFat' | 'chestCm' | 'waistCm' | 'abdomenCm' | 'hipsCm' | 'armsCm' | 'thighsCm'>;

export type Proposal = { id: string; at: number; by: string } & (
  | { kind: 'meal'; data: MealLink }
  | { kind: 'water'; data: { date: string; ml: number } }
  | { kind: 'measurement'; data: ProposedMeasurement }
  | { kind: 'workout'; data: ProposedWorkout }
  | { kind: 'program'; data: ProposedProgram }
);

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {});
const list = (v: unknown, max: number): Loose[] => (Array.isArray(v) ? v.slice(0, max).map(obj) : []);
/** Numero tra min e max, altrimenti undefined. */
const within = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);
const whole = (v: unknown, min: number, max: number) => { const n = within(v, min, max); return n === undefined ? undefined : Math.round(n); };
const text = (v: unknown, max: number) => plainText(v, max) || undefined;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (v: unknown) => (typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) ? v : undefined);

/** Chi ha un collegamento attivo, dal più usato di recente. Quelli mai completati (seq 0) non contano. */
export function normalizeGrants(raw: unknown): AssistantGrant[] {
  return Object.entries(obj(raw))
    .map(([id, v]) => ({ id, g: obj(v) }))
    .filter(({ g }) => (within(g.seq, 1, Infinity) ?? 0) > 0)
    .map(({ id, g }) => ({ id, name: text(g.name, 60) ?? 'Claude', at: Number(g.at) || 0, lastAt: Number(g.lastAt) || 0, health: g.health === true, propose: g.propose === true }))
    .sort((a, b) => b.lastAt - a.lastAt);
}

/** Proposte in attesa, dalla più vecchia. Quelle illeggibili si ignorano. */
export function normalizeProposals(raw: unknown): Proposal[] {
  return Object.entries(obj(raw))
    .flatMap(([id, v]): Proposal[] => {
      const p = obj(v);
      const content = readContent(p.kind, obj(p.data));
      return content ? [{ id, at: Number(p.at) || 0, by: text(p.by, 60) ?? 'Claude', ...content }] : [];
    })
    .sort((a, b) => a.at - b.at);
}

type Content = Proposal extends infer P ? (P extends Proposal ? Pick<P, 'kind' | 'data'> : never) : never;

function readContent(kind: unknown, d: Loose): Content | null {
  const date = realDate(d.date);
  if (kind === 'program') {
    const data = readProgram(d);
    return data && { kind, data };
  }
  if (!date) return null;
  if (kind === 'meal') {
    const g = (v: unknown) => { const n = within(v, 0, 1000); return n === undefined ? undefined : Math.round(n * 10) / 10; };
    const foods = list(d.foods, MAX_LINK_FOODS).flatMap((f) => linkedFood({
      name: text(f.name, 80) ?? '', grams: within(f.grams, 0, 5000), kcal: within(f.kcal, 0, 5000),
      proteinG: g(f.protein_g), carbsG: g(f.carbs_g), fatG: g(f.fat_g), fiberG: g(f.fiber_g), sugarG: g(f.sugar_g), saltG: g(within(f.salt_g, 0, 100))
    }) ?? []);
    const mealType = MEAL_TYPES.includes(d.meal as MealType) ? (d.meal as MealType) : 'altro';
    return foods.length ? { kind, data: { mealType, date, foods } } : null;
  }
  if (kind === 'water') {
    const ml = whole(d.ml, 1, 5000);
    return ml ? { kind, data: { date, ml } } : null;
  }
  if (kind === 'measurement') {
    const cm = (k: string) => within(d[k], 10, 300);
    const data: ProposedMeasurement = {
      date, weightKg: within(d.weight_kg, 20, 400), bodyFat: within(d.body_fat_percent, 2, 75),
      chestCm: cm('chest_cm'), waistCm: cm('waist_cm'), abdomenCm: cm('abdomen_cm'), hipsCm: cm('hips_cm'), armsCm: cm('arms_cm'), thighsCm: cm('thighs_cm')
    };
    return Object.entries(data).some(([k, v]) => k !== 'date' && v !== undefined) ? { kind, data } : null;
  }
  if (kind === 'workout') {
    const exercises = list(d.exercises, 30).flatMap((e) => {
      const name = text(e.name, 80);
      const sets = list(e.sets, 30)
        .map((s) => ({ weightKg: within(s.weight_kg, 0, 1000) ?? 0, reps: whole(s.reps, 0, 1000) ?? 0, durationSec: whole(s.duration_sec, 1, 86_400), distanceM: within(s.distance_m, 1, 500_000) }))
        .filter((s) => s.reps || s.durationSec || s.distanceM);
      return name && sets.length ? [{ name, note: text(e.note, 300), sets }] : [];
    });
    if (!exercises.length) return null;
    const startTime = typeof d.start_time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.start_time) ? d.start_time : undefined;
    return { kind, data: { date, title: text(d.title, 80) ?? '', startTime, minutes: whole(d.minutes, 1, 600), dayId: text(d.program_day_id, 128), week: whole(d.program_week, 1, 52), exercises } };
  }
  return null;
}

function readProgram(d: Loose): ProposedProgram | null {
  const totalWeeks = whole(d.total_weeks, 1, 16);
  if (!totalWeeks) return null;
  const days = list(d.days, 7).flatMap((day) => {
    const exercises = list(day.exercises, 20).flatMap((e) => {
      const name = text(e.name, 80);
      const base = text(e.prescription, 60);
      if (!name || !base) return [];
      const other = obj(e.week_overrides);
      const weeks = Object.fromEntries(Array.from({ length: totalWeeks }, (_, i) => [i + 1, text(other[i + 1], 60) ?? base]));
      return [{ name, libraryId: text(e.library_id, 120), note: text(e.note, 300), restSec: whole(e.rest_sec, 0, 900) ?? 120, weeks }];
    });
    return exercises.length ? [{ title: text(day.title, 60) ?? '', subtitle: text(day.subtitle, 80), exercises }] : [];
  });
  return days.length ? { title: text(d.title, 80) ?? '', totalWeeks, guidelines: text(d.guidelines, 1500), days } : null;
}

/* ---------- dalla proposta ai dati di Ferro, dopo la conferma ---------- */

/** Il pasto per il pannello di conferma: una data non accettabile diventa oggi, come nei link. */
export const mealOf = (link: MealLink, today: string): MealLink => ({ ...link, date: readDate(link.date ?? null, today) });

/**
 * L'id viene dalla proposta: confermarla due volte (due telefoni) non crea doppioni.
 * Gli esercizi con lo stesso nome di uno della scheda ne prendono l'id, così record e storico continuano.
 */
export function toSession(id: string, w: ProposedWorkout, program: WorkoutProgram, sessions: WorkoutSession[], fallbackTitle: string): WorkoutSession {
  const day = program.days.find((d) => d.id === w.dayId);
  const known = [...(day?.exercises ?? []), ...program.days.flatMap((d) => d.exercises)];
  const sets: SetEntry[] = [];
  const notes: NonNullable<WorkoutSession['notes']> = [];
  for (const e of w.exercises) {
    const key = normalize(e.name);
    const match = known.find((k) => normalize(k.name) === key);
    const exercise = { exerciseId: match?.id ?? `assistente-${key.replace(/[^a-z0-9]+/g, '-')}`, exerciseName: match?.name ?? e.name };
    // lo stesso esercizio scritto due volte continua la numerazione delle serie
    const before = sets.filter((s) => s.exerciseId === exercise.exerciseId).length;
    e.sets.forEach((s, i) => sets.push({ ...exercise, setIndex: before + i, ...s }));
    if (e.note) notes.push({ ...exercise, text: e.note });
  }
  const minutes = w.minutes ?? 0;
  const startedAt = new Date(`${w.date}T${w.startTime ?? '12:00'}:00`).getTime();
  const lastWeek = sessions.find((s) => !isOffProgramSession(s))?.weekNumber ?? 1;
  return {
    id: `s-${id}`, date: w.date, startedAt, endedAt: startedAt + minutes * 60_000,
    dayId: day?.id ?? ASSISTANT_DAY_ID,
    fromSheet: !!(day && program?.source),
    dayTitle: day?.title || w.title || fallbackTitle,
    weekNumber: day ? Math.min(program.totalWeeks, w.week ?? lastWeek) : lastWeek,
    durationMinutes: minutes, totalVolumeKg: volumeOf(sets), sets,
    ...(notes.length ? { notes } : {})
  };
}

/** Scheda completa, senza foglio del coach. */
export function toProgram(id: string, p: ProposedProgram, athlete: string, library: LibraryExercise[], today: string): WorkoutProgram {
  const base = blankProgram();
  const known = new Set(library.map((e) => e.id));
  return {
    ...base,
    title: p.title, athlete, totalWeeks: p.totalWeeks, startDate: today,
    guidelines: { ...base.guidelines, progressione: p.guidelines ?? '' },
    days: p.days.map((d, di) => ({
      id: `${id}-g${di + 1}`, title: d.title, subtitle: d.subtitle,
      exercises: d.exercises.map((e, ei) => ({
        id: `${id}-g${di + 1}-e${ei + 1}`, name: e.name, note: e.note, sectionType: 'progressione' as const, restTimeSec: e.restSec, weeks: e.weeks,
        libraryId: e.libraryId && known.has(e.libraryId) ? e.libraryId : suggestLibraryId(e.name, library)
      }))
    }))
  };
}
