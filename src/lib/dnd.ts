import type { ProgramDay } from '../types';
import { activityOf, isCardio } from './activity';
import { readJSON, writeJSON } from './storage';

/**
 * Non disturbare durante l'allenamento (Ferro Plus, solo app Android): cosa può passare, per profilo.
 * Qui scelte e regole; chi accende e spegne è src/services/dnd.ts.
 */
export type DndProfileId = 'pesi' | 'cardio' | 'lezioni';
export type DndPeople = 'nessuno' | 'preferiti' | 'contatti' | 'tutti';
export interface DndProfile {
  calls: DndPeople;
  /** chi richiama entro 15 minuti passa comunque */
  repeatCallers: boolean;
  messages: DndPeople;
  reminders: boolean;
  /** musica e video; le sveglie passano sempre, perché lo è anche l'avviso di fine recupero */
  media: boolean;
}
export interface DndPrefs { enabled: boolean; profiles: Record<DndProfileId, DndProfile> }

export const DND_PROFILES: { id: DndProfileId; label: string }[] = [
  { id: 'pesi', label: 'Pesi' },
  { id: 'cardio', label: 'Corsa e cardio' },
  { id: 'lezioni', label: 'Lezioni' }
];
export const DND_PEOPLE: { id: DndPeople; label: string }[] = [
  { id: 'nessuno', label: 'Nessuno' },
  { id: 'preferiti', label: 'Preferiti' },
  { id: 'contatti', label: 'Contatti' },
  { id: 'tutti', label: 'Tutti' }
];

const BASE: DndProfile = { calls: 'preferiti', repeatCallers: true, messages: 'nessuno', reminders: false, media: true };
export const DEFAULT_DND: DndPrefs = {
  enabled: false,
  profiles: {
    pesi: BASE,
    // fuori casa da soli: si resta raggiungibili dai contatti
    cardio: { ...BASE, calls: 'contatti' },
    lezioni: { ...BASE }
  }
};

const KEY = 'irontrack:dnd';
/** Dopo 4 ore dalla prima serie l'allenamento è stato dimenticato aperto: il telefono non deve restare muto. */
export const MAX_WORKOUT_MS = 4 * 60 * 60 * 1000;

export function normalizeDnd(raw: unknown): DndPrefs {
  const p = (raw && typeof raw === 'object' ? raw : {}) as { enabled?: unknown; profiles?: Record<string, Partial<DndProfile>> };
  const people = (v: unknown, fallback: DndPeople) => (DND_PEOPLE.some((o) => o.id === v) ? (v as DndPeople) : fallback);
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const profile = (id: DndProfileId): DndProfile => {
    const d = DEFAULT_DND.profiles[id];
    const x = p.profiles?.[id] ?? {};
    return {
      calls: people(x.calls, d.calls),
      repeatCallers: flag(x.repeatCallers, d.repeatCallers),
      messages: people(x.messages, d.messages),
      reminders: flag(x.reminders, d.reminders),
      media: flag(x.media, d.media)
    };
  };
  return { enabled: p.enabled === true, profiles: { pesi: profile('pesi'), cardio: profile('cardio'), lezioni: profile('lezioni') } };
}

const listeners = new Set<() => void>();
let prefs = normalizeDnd(readJSON<unknown>(KEY, null));
export const getDnd = () => prefs;
export const subscribeDnd = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};
export function setDnd(next: DndPrefs) {
  prefs = normalizeDnd(next);
  writeJSON(KEY, prefs);
  listeners.forEach((l) => l());
}

/** Profilo del giorno: cardio se lo è almeno metà degli esercizi, altrimenti pesi. */
export function profileForDay(day: Pick<ProgramDay, 'exercises'>): DndProfileId {
  const cardio = day.exercises.filter((e) => isCardio(e.activity ?? activityOf(e.name))).length;
  return cardio > 0 && cardio * 2 >= day.exercises.length ? 'cardio' : 'pesi';
}

export interface DndTarget { profile: DndProfileId; until: number }
export interface DndState {
  workout: { profile: DndProfileId; startedAt: number } | null;
  /** lezione in cui l'utente ha acceso il Non disturbare: fino a quando */
  lessonUntil: number;
}

/** Cosa deve essere acceso adesso; null = niente. L'allenamento in corso vince sulla lezione. */
export function dndTarget(state: DndState, enabled: boolean, now: number): DndTarget | null {
  if (!enabled) return null;
  const end = state.workout ? state.workout.startedAt + MAX_WORKOUT_MS : 0;
  if (state.workout && end > now) return { profile: state.workout.profile, until: end };
  return state.lessonUntil > now ? { profile: 'lezioni', until: state.lessonUntil } : null;
}
