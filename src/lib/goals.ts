import type { WorkoutSession } from '../types';
import { mondayOf } from './bonusDay';
import { todayISO } from './ids';
import { readJSON, writeJSON } from './storage';

/**
 * Obiettivi di Ferro Plus: allenamenti a settimana, settimane di fila e badge.
 * Tutto si ricava dagli allenamenti salvati, quindi conta anche lo storico e sugli altri dispositivi torna da solo.
 * Sul dispositivo restano solo l'obiettivo scelto e i badge già festeggiati.
 */

/** Obiettivo in vigore dalla settimana `from` (lunedì; '' = da sempre): cambiarlo non tocca le settimane passate. */
export interface TargetChange { from: string; target: number }
export const TARGET_LIMITS = [1, 7] as const;
const clampTarget = (n: number) => Math.min(TARGET_LIMITS[1], Math.max(TARGET_LIMITS[0], Math.round(n)));

export function normalizeTargets(raw: unknown): TargetChange[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is TargetChange => !!c && typeof c.from === 'string' && typeof c.target === 'number' && Number.isFinite(c.target))
    .map((c) => ({ from: c.from, target: clampTarget(c.target) }))
    .sort((a, b) => a.from.localeCompare(b.from));
}

export const targetFor = (targets: TargetChange[], monday: string) => targets.filter((c) => c.from <= monday).at(-1)?.target ?? targets[0]?.target ?? 1;

/** Nuovo obiettivo dalla settimana di `today`; le settimane già passate tengono il loro. */
export const changeTarget = (targets: TargetChange[], target: number, today: string): TargetChange[] => {
  const monday = mondayOf(today);
  return normalizeTargets([...targets.filter((c) => c.from < monday), { from: monday, target }]);
};

export type BadgeKind = 'settimane' | 'allenamenti' | 'volume';
export interface Badge {
  id: string;
  kind: BadgeKind;
  /** settimane di fila, allenamenti, oppure kg sollevati */
  goal: number;
  label: string;
  /** cosa si legge sulla medaglia */
  mark: string;
}
const badge = (kind: BadgeKind, goal: number, label: string, mark: string): Badge => ({ id: `${kind}-${goal}`, kind, goal, label, mark });
export const BADGES: Badge[] = [
  badge('settimane', 1, 'Una settimana', '1'),
  badge('settimane', 2, 'Due settimane', '2'),
  badge('settimane', 4, 'Un mese', '4'),
  badge('settimane', 8, 'Due mesi', '8'),
  badge('settimane', 13, 'Tre mesi', '13'),
  badge('settimane', 26, 'Sei mesi', '26'),
  badge('settimane', 52, 'Un anno', '52'),
  badge('allenamenti', 1, 'Primo allenamento', '1'),
  badge('allenamenti', 10, '10 allenamenti', '10'),
  badge('allenamenti', 25, '25 allenamenti', '25'),
  badge('allenamenti', 50, '50 allenamenti', '50'),
  badge('allenamenti', 100, '100 allenamenti', '100'),
  badge('allenamenti', 200, '200 allenamenti', '200'),
  badge('volume', 10_000, '10 tonnellate', '10'),
  badge('volume', 50_000, '50 tonnellate', '50'),
  badge('volume', 100_000, '100 tonnellate', '100'),
  badge('volume', 500_000, '500 tonnellate', '500'),
  badge('volume', 1_000_000, '1000 tonnellate', '1000')
];

export interface WeekProgress { monday: string; days: number; target: number }
export interface GoalsState {
  week: WeekProgress;
  /** settimane di fila con l'obiettivo raggiunto; quella in corso conta solo quando è completa, ma non interrompe */
  streak: number;
  best: number;
  /** ultime 12 settimane, dalla più vecchia; l'ultima è quella in corso */
  recent: WeekProgress[];
  totals: Record<BadgeKind, number>;
  /** id del badge → giorno in cui è stato preso */
  earned: Record<string, string>;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return todayISO(d);
};
const RECENT = 12;

export function computeGoals(sessions: Pick<WorkoutSession, 'date' | 'totalVolumeKg'>[], targets: TargetChange[], today: string): GoalsState {
  const chrono = sessions.filter((s) => s.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const earned: Record<string, string> = {};
  const award = (kind: BadgeKind, value: number, date: string) => {
    for (const b of BADGES) if (b.kind === kind && value >= b.goal && !earned[b.id]) earned[b.id] = date;
  };

  let volume = 0;
  // due sedute nello stesso giorno valgono un giorno di allenamento
  const weeks = new Map<string, Set<string>>();
  chrono.forEach((s, i) => {
    award('allenamenti', i + 1, s.date);
    volume += s.totalVolumeKg;
    award('volume', volume, s.date);
    const monday = mondayOf(s.date);
    if (!weeks.has(monday)) weeks.set(monday, new Set());
    weeks.get(monday)!.add(s.date);
  });

  const thisMonday = mondayOf(today);
  const progress = (monday: string): WeekProgress => ({ monday, days: weeks.get(monday)?.size ?? 0, target: targetFor(targets, monday) });
  let streak = 0;
  let best = 0;
  for (let monday = chrono.length ? mondayOf(chrono[0].date) : thisMonday; monday <= thisMonday; monday = addDays(monday, 7)) {
    const w = progress(monday);
    if (w.days >= w.target) {
      streak++;
      best = Math.max(best, streak);
      award('settimane', streak, [...weeks.get(monday)!][w.target - 1]); // il giorno che ha completato la settimana
    } else if (monday < thisMonday) streak = 0;
  }
  return {
    week: progress(thisMonday),
    streak,
    best,
    recent: Array.from({ length: RECENT }, (_, i) => progress(addDays(thisMonday, (i - RECENT + 1) * 7))),
    totals: { settimane: best, allenamenti: chrono.length, volume },
    earned
  };
}

/**
 * Badge da festeggiare adesso: presi oggi e non ancora mostrati. Quelli dello storico no: al primo avvio, o quando
 * i dati arrivano dal cloud, comparirebbero tutti insieme.
 */
export const newBadges = (state: GoalsState, seen: string[], today: string): Badge[] =>
  BADGES.filter((b) => state.earned[b.id] === today && !seen.includes(b.id));

/* ---------- sul dispositivo ---------- */
const TARGET_KEY = 'irontrack:goals';
const SEEN_KEY = 'irontrack:badges-seen';

const listeners = new Set<() => void>();
let targets = normalizeTargets(readJSON<unknown>(TARGET_KEY, []));
export const getTargets = () => targets;
export const subscribeTargets = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};
export function setTargets(next: TargetChange[]) {
  targets = normalizeTargets(next);
  writeJSON(TARGET_KEY, targets);
  listeners.forEach((l) => l());
}
/** La prima volta vale quanti giorni ha la scheda, e si salva: cambiare scheda non deve togliere badge già presi. */
export function ensureTarget(programDays: number) {
  if (!targets.length) setTargets([{ from: '', target: clampTarget(programDays || 3) }]);
}

export const seenBadges = (): string[] => {
  const raw = readJSON<unknown>(SEEN_KEY, []);
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
};
export const markSeen = (ids: string[]) => writeJSON(SEEN_KEY, [...new Set([...seenBadges(), ...ids])]);
