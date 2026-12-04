/**
 * Storico da Strong e Hevy: legge il CSV che le due app esportano e lo trasforma in sedute di Ferro.
 *
 * Formati riconosciuti dall'intestazione (una riga per serie, i dati dell'allenamento ripetuti su ogni riga):
 * - Strong classico: Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
 *   Il peso non ha unità: la sceglie chi importa (kg o lb; con lb la distanza è in miglia, con kg in km).
 * - Strong metrico (dalla 6.2): separato da «;», con Workout #, Duration (sec), Weight (kg), Distance (meters).
 * - Strong con unità per riga: Workout Duration, Weight + Weight Unit, Distance + Distance Unit.
 *   Set Order: numero, W (riscaldamento), D (drop), F (cedimento); le righe Rest Timer e Note non sono serie.
 * - Hevy: title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,
 *   weight_kg|weight_lbs,reps,distance_km|distance_miles,duration_seconds,rpe. Date come «15 Jan 2026, 09:52»,
 *   anche con i mesi in italiano, spagnolo, francese, tedesco o portoghese.
 *
 * Le sedute importate stanno fuori dalla scheda (dayId «importata», settimana 0): non spostano la rotazione dei
 * giorni, il giorno bonus né la data d'inizio del programma, e non si mandano a Health Connect o al foglio del coach.
 */
import type { SetEntry, WorkoutSession } from '../types';
import { normalize } from './exerciseLibrary';
import { volumeOf } from './stats';
import { t } from './i18n';
import { IMPORT_DAY_ID, isImportedSession } from './lessons';

export { IMPORT_DAY_ID, isImportedSession };

export type ImportSource = 'strong' | 'hevy';
export type ImportFormat = 'strong-classic' | 'strong-metric' | 'strong-units' | 'hevy';
export type WeightUnit = 'kg' | 'lb';
export type SetKind = 'normal' | 'warmup' | 'drop' | 'failure';

export interface ImportedSet {
  weightKg: number;
  reps: number;
  durationSec?: number;
  distanceM?: number;
  kind: SetKind;
}
export interface ImportedExercise {
  name: string;
  sets: ImportedSet[];
}
export interface ImportedWorkout {
  title: string;
  start: number;
  end: number;
  exercises: ImportedExercise[];
}
export interface ParsedHistory {
  source: ImportSource;
  format: ImportFormat;
  /** Strong classico: il file non dice se i pesi sono in kg o in lb */
  needsUnit: boolean;
  workouts: ImportedWorkout[];
  /** righe con data illeggibile o senza esercizio */
  badRows: number;
}

export class ImportError extends Error {}

export const SOURCE_NAMES: Record<ImportSource, string> = { strong: 'Strong', hevy: 'Hevy' };

const LB = 0.45359237;
const MILE = 1609.344;
const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------- CSV ---------- */

/** CSV con virgolette (RFC 4180), separatore «,» o «;» scelto dalla prima riga. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const count = (ch: string) => firstLine.replace(/"[^"]*"/g, '').split(ch).length;
  const sep = count(';') > count(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

/** «Weight (kg)» → «weight kg», «exercise_title» → «exercise title». */
const headerKey = (h: string) => normalize(h.replace(/_/g, ' '));

export function detectFormat(header: string[]): ImportFormat | null {
  const h = new Set(header.map(headerKey));
  if (h.has('exercise title') && h.has('start time')) return 'hevy';
  if (!h.has('exercise name') || !h.has('set order')) return null;
  if (h.has('weight kg') || h.has('weight lbs') || h.has('duration sec')) return 'strong-metric';
  if (h.has('weight unit')) return 'strong-units';
  return 'strong-classic';
}

/* ---------- numeri, durate e date ---------- */

/** Numero con il punto o con la virgola decimale; vuoto o illeggibile = 0. */
export function num(v: string | undefined): number {
  if (!v) return 0;
  const s = v.trim().replace(/\s/g, '');
  const n = Number(/^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** «1h 5m», «45m», «58m 30s», «1:05:00», «3600» → secondi. */
export function parseDuration(v: string | undefined): number {
  const s = (v ?? '').trim().toLowerCase();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const clock = s.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (clock) return clock[3] !== undefined ? +clock[1] * 3600 + +clock[2] * 60 + +clock[3] : +clock[1] * 3600 + +clock[2] * 60;
  let sec = 0;
  for (const m of s.matchAll(/(\d+)\s*(h|m|s)/g)) sec += +m[1] * (m[2] === 'h' ? 3600 : m[2] === 'm' ? 60 : 1);
  return sec;
}

// prime lettere del mese (senza accenti né punti) in inglese, italiano, spagnolo, francese, tedesco e portoghese
const MONTHS: [RegExp, number][] = [
  [/^(jan|gen|ene)/, 1], [/^(feb|fev)/, 2], [/^mar/, 3], [/^(apr|abr|avr)/, 4], [/^(may|mag|mai)/, 5],
  [/^(juin|jun|giu)/, 6], [/^(juil|jul|lug)/, 7], [/^(aug|ago|aou)/, 8], [/^(sep|set)/, 9],
  [/^(oct|ott|okt|out)/, 10], [/^nov/, 11], [/^(dec|dic|dez)/, 12]
];
const monthOf = (word: string) => MONTHS.find(([re]) => re.test(normalize(word).replace(/\s/g, '')))?.[1];

/**
 * Data e ora locali: «2026-07-27 06:52:00» (Strong), «15 Jul 2026, 09:52» o «15 lug 2026, 09:52» (Hevy),
 * «Jul 15, 2026, 9:52 AM». Restituisce i millisecondi, o NaN.
 */
export function parseDateTime(v: string | undefined): number {
  const s = (v ?? '').trim();
  if (!s) return NaN;
  const time = (rest: string) => {
    const m = rest.match(/(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap]\.?\s?m\.?)?/i);
    if (!m) return [0, 0, 0];
    let h = +m[1];
    const pm = m[4]?.toLowerCase().startsWith('p');
    if (m[4]) h = (h % 12) + (pm ? 12 : 0);
    return [h, +m[2], +(m[3] ?? 0)];
  };
  const make = (y: number, mo: number, d: number, rest: string) => {
    if (!y || !mo || !d || mo > 12 || d > 31) return NaN;
    const [h, mi, se] = time(rest);
    return new Date(y, mo - 1, d, h, mi, se).getTime();
  };
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](.*))?$/);
  if (m) return make(+m[1], +m[2], +m[3], m[4] ?? '');
  m = s.match(/^(\d{1,2})\.?\s+(?:de\s+)?([^\s\d,]+)\.?\s+(?:de\s+)?(\d{4}),?\s*(.*)$/i);
  if (m) return make(+m[3], monthOf(m[2]) ?? 0, +m[1], m[4]);
  m = s.match(/^([^\s\d,]+)\.?\s+(\d{1,2}),?\s+(\d{4}),?\s*(.*)$/i);
  if (m) return make(+m[3], monthOf(m[1]) ?? 0, +m[2], m[4]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s*(.*)$/);
  if (m) return make(+m[3], +m[2], +m[1], m[4]);
  return NaN;
}

/* ---------- lettura del file ---------- */

interface Row {
  get(...names: string[]): string | undefined;
  has(name: string): boolean;
}

function rowReader(header: string[]) {
  const index = new Map<string, number>();
  header.forEach((h, i) => { if (!index.has(headerKey(h))) index.set(headerKey(h), i); });
  return (cells: string[]): Row => ({
    get: (...names) => {
      for (const n of names) {
        const i = index.get(n);
        if (i !== undefined) return cells[i]?.trim();
      }
      return undefined;
    },
    has: (n) => index.has(n)
  });
}

const strongKind = (order: string): SetKind | null => {
  const o = order.trim().toUpperCase();
  if (/^\d+$/.test(o)) return 'normal';
  if (o === 'W') return 'warmup';
  if (o === 'D') return 'drop';
  if (o === 'F') return 'failure';
  return null; // Rest Timer, Note…
};
const hevyKind = (type: string): SetKind => {
  const k = normalize(type);
  if (k.startsWith('warm')) return 'warmup';
  if (k.startsWith('drop')) return 'drop';
  if (k.startsWith('fail')) return 'failure';
  return 'normal';
};
const distanceFactor = (unit: string | undefined, fallback: number) => {
  const u = normalize(unit ?? '');
  if (!u) return fallback;
  if (u.startsWith('mi')) return MILE;
  if (u === 'km') return 1000;
  if (u === 'ft' || u.startsWith('feet')) return 0.3048;
  if (u.startsWith('y')) return 0.9144;
  return 1; // m, meters
};

/**
 * Legge il CSV di Strong o di Hevy. `unit` serve solo al formato classico di Strong, che non scrive l'unità.
 * Lancia ImportError con un messaggio da mostrare se il file non è riconosciuto.
 */
export function parseHistoryCsv(text: string, unit: WeightUnit = 'kg'): ParsedHistory {
  const rows = parseCsv(text);
  const header = rows[0] ?? [];
  const format = detectFormat(header);
  if (!format) throw new ImportError(t('Non riconosco il file: serve il CSV degli allenamenti esportato da Strong o da Hevy.'));
  const read = rowReader(header);
  const workouts = new Map<string, ImportedWorkout>();
  let badRows = 0;

  for (const cells of rows.slice(1)) {
    const r = read(cells);
    const name = r.get('exercise name', 'exercise title') ?? '';
    let kind: SetKind | null;
    let start: number;
    let end: number;
    let title: string;
    let weightKg: number;
    let distanceM: number;
    let durationSec: number;

    if (format === 'hevy') {
      kind = hevyKind(r.get('set type') ?? '');
      start = parseDateTime(r.get('start time'));
      end = parseDateTime(r.get('end time'));
      title = r.get('title') ?? '';
      weightKg = r.has('weight lbs') ? num(r.get('weight lbs')) * LB : num(r.get('weight kg'));
      distanceM = r.has('distance miles') ? num(r.get('distance miles')) * MILE : r.has('distance km') ? num(r.get('distance km')) * 1000 : num(r.get('distance meters', 'distance m'));
      durationSec = num(r.get('duration seconds'));
    } else {
      kind = strongKind(r.get('set order') ?? '');
      if (kind === null) continue;
      start = parseDateTime(r.get('date'));
      const seconds = format === 'strong-metric' ? num(r.get('duration sec')) : parseDuration(r.get('duration', 'workout duration'));
      end = start + seconds * 1000;
      title = r.get('workout name') ?? '';
      if (format === 'strong-metric') {
        weightKg = r.has('weight lbs') ? num(r.get('weight lbs')) * LB : num(r.get('weight kg'));
        distanceM = r.has('distance meters') ? num(r.get('distance meters')) : num(r.get('distance km')) * 1000;
      } else if (format === 'strong-units') {
        weightKg = num(r.get('weight')) * (/^lb/i.test(r.get('weight unit') ?? '') ? LB : 1);
        distanceM = num(r.get('distance')) * distanceFactor(r.get('distance unit'), 1000);
      } else {
        weightKg = num(r.get('weight')) * (unit === 'lb' ? LB : 1);
        distanceM = num(r.get('distance')) * (unit === 'lb' ? MILE : 1000);
      }
      durationSec = num(r.get('seconds'));
    }

    if (!name.trim() || !Number.isFinite(start)) { badRows++; continue; }
    const reps = Math.round(num(r.get('reps')));
    if (!weightKg && !reps && !durationSec && !distanceM) continue; // serie vuota (non fatta)
    const key = `${start}|${title}`;
    let w = workouts.get(key);
    if (!w) {
      w = { title: title.trim(), start, end: Number.isFinite(end) && end > start ? end : start, exercises: [] };
      workouts.set(key, w);
    }
    let ex = w.exercises.find((e) => e.name === name.trim());
    if (!ex) {
      ex = { name: name.trim(), sets: [] };
      w.exercises.push(ex);
    }
    ex.sets.push({
      weightKg: round2(weightKg),
      reps,
      ...(durationSec ? { durationSec: Math.round(durationSec) } : {}),
      ...(distanceM ? { distanceM: Math.round(distanceM) } : {}),
      kind
    });
  }

  return {
    source: format === 'hevy' ? 'hevy' : 'strong',
    format,
    needsUnit: format === 'strong-classic',
    workouts: [...workouts.values()].sort((a, b) => a.start - b.start),
    badRows
  };
}

/** Nomi degli esercizi del file, dal più frequente, con il numero di serie. */
export function exerciseNames(history: ParsedHistory): { name: string; sets: number }[] {
  const count = new Map<string, number>();
  for (const w of history.workouts) for (const e of w.exercises) count.set(e.name, (count.get(e.name) ?? 0) + e.sets.length);
  return [...count.entries()].map(([name, sets]) => ({ name, sets })).sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name));
}

/* ---------- sedute ---------- */

/** Dove finisce un esercizio del file: id e nome con cui Ferro lo ritrova (record, ultimi carichi, andamento). */
export interface ExerciseTarget {
  exerciseId: string;
  exerciseName: string;
}

export interface BuildOptions {
  /** porta anche le serie di riscaldamento (di solito no: falserebbero record e volume) */
  warmups?: boolean;
}

export interface BuildResult {
  sessions: WorkoutSession[];
  /** allenamenti già in Ferro (stesso id o stessa ora di una seduta esistente) */
  duplicates: number;
}

const localDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const importSessionId = (source: ImportSource, start: number) => `imp-${source}-${start}`;

/** Sovrapposizione di almeno metà della più corta delle due (chi ha usato due app insieme non trova doppioni). */
function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  const common = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  const shorter = Math.max(60_000, Math.min(aEnd - aStart, bEnd - bStart));
  return common > 0 && common >= shorter / 2;
}

/** Le sedute nuove, dalla più recente. `target` dice come chiamare ogni esercizio del file. */
export function buildSessions(history: ParsedHistory, target: (name: string) => ExerciseTarget, existing: WorkoutSession[], opts: BuildOptions = {}): BuildResult {
  const known = new Set(existing.map((s) => s.id));
  const out: WorkoutSession[] = [];
  let duplicates = 0;
  for (const w of history.workouts) {
    const id = importSessionId(history.source, w.start);
    const end = w.end > w.start ? w.end : w.start + 60_000;
    if (known.has(id) || out.some((s) => s.id === id) || existing.some((s) => !isImportedSession(s) && s.startedAt && s.endedAt && overlaps(w.start, end, s.startedAt, s.endedAt))) {
      duplicates++;
      continue;
    }
    const sets: SetEntry[] = [];
    for (const ex of w.exercises) {
      const { exerciseId, exerciseName } = target(ex.name);
      const kept = ex.sets.filter((s) => opts.warmups || s.kind !== 'warmup');
      // lo stesso esercizio può arrivare da due nomi del file (es. due varianti collegate allo stesso esercizio)
      let index = sets.filter((s) => s.exerciseId === exerciseId).length;
      for (const s of kept) {
        sets.push({
          exerciseId,
          exerciseName,
          setIndex: index++,
          weightKg: s.weightKg,
          reps: s.reps,
          ...(s.durationSec ? { durationSec: s.durationSec } : {}),
          ...(s.distanceM ? { distanceM: s.distanceM } : {})
        });
      }
    }
    if (!sets.length) continue;
    out.push({
      id,
      date: localDate(w.start),
      startedAt: w.start,
      endedAt: end,
      dayId: IMPORT_DAY_ID,
      dayTitle: w.title || t('Allenamento'),
      weekNumber: 0,
      durationMinutes: Math.max(1, Math.round((end - w.start) / 60000)),
      totalVolumeKg: volumeOf(sets),
      sets,
      importedFrom: history.source,
      // storico di un'altra app: non va rimandato a Google Health, Health Connect o al foglio del coach
      healthSynced: true,
      hcSynced: true
    });
  }
  return { sessions: out.sort((a, b) => b.startedAt - a.startedAt), duplicates };
}
