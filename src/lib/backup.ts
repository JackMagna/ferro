import type { LocalData } from '../services/localStore';
import { hasLocalActivity } from '../services/localStore';

/**
 * File di backup di Ferro. Il formato è quello di «Esporta backup» (app 'irontrack', versione 2):
 * i dati dell'app senza il consenso sanitario, più la data di creazione.
 * Lo stesso file serve per le copie automatiche, per la cartella scelta e per il ripristino.
 */
export const BACKUP_APP = 'irontrack';
export const BACKUP_VERSION = 2;

export interface BackupFile extends LocalData {
  app: typeof BACKUP_APP;
  version: number;
  /** quando è stato creato (ISO); manca nei backup fatti prima del backup automatico */
  exportedAt?: string;
}

export function makeBackup(data: LocalData, now = new Date()): BackupFile {
  const { program, sessions, measurements, meals, dietPlan, spreadsheetId, savedMeals, water } = data;
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), program, sessions, measurements, meals, dietPlan, spreadsheetId, savedMeals, water };
}

export const backupText = (b: BackupFile) => JSON.stringify(b, null, 2);

/** Nome del file: ferro-backup-2026-12-04.json */
export const backupFileName = (day: string) => `ferro-backup-${day}.json`;

export function isBackup(raw: unknown): raw is BackupFile {
  const b = raw as Partial<BackupFile> | null;
  return !!b && typeof b === 'object' && b.app === BACKUP_APP && !!b.program && typeof b.program === 'object';
}

export interface BackupSummary {
  sessions: number;
  measurements: number;
  meals: number;
  /** inizio dell'ultimo allenamento (ms), se c'è */
  lastWorkoutAt: number | null;
}

export function backupSummary(b: Pick<LocalData, 'sessions' | 'measurements' | 'meals'>): BackupSummary {
  const sessions = Array.isArray(b.sessions) ? b.sessions : [];
  const starts = sessions.map((s) => Number(s?.startedAt)).filter((n) => Number.isFinite(n) && n > 0);
  return {
    sessions: sessions.length,
    measurements: Array.isArray(b.measurements) ? b.measurements.length : 0,
    meals: Array.isArray(b.meals) ? b.meals.length : 0,
    lastWorkoutAt: starts.length ? Math.max(...starts) : null
  };
}

/** C'è qualcosa da salvare? Una scheda vuota e nessun allenamento non meritano una copia. */
export const worthBackingUp = (data: LocalData) => hasLocalActivity(data);

/**
 * Impronta del contenuto (senza la data di creazione): serve a capire se i dati sono cambiati
 * dall'ultima copia, senza tenere in memoria la copia intera. FNV-1a a 32 bit, basta per questo.
 */
export function dataFingerprint(data: LocalData): string {
  const { exportedAt: _skip, ...rest } = makeBackup(data, new Date(0));
  const s = JSON.stringify(rest);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${s.length.toString(36)}-${(h >>> 0).toString(36)}`;
}

/** Quante copie automatiche tenere: una al giorno per gli ultimi 7 giorni con dati, poi una a settimana per 4 settimane. */
export const KEEP_DAILY = 7;
export const KEEP_WEEKLY = 4;

/** Lunedì della settimana di un giorno 'YYYY-MM-DD' (in UTC, per non dipendere dal fuso). */
function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

/**
 * Giorni delle copie da tenere. Le chiavi che non sono date (es. «prima del ripristino») si tengono sempre:
 * le gestisce chi le crea.
 */
export function snapshotsToKeep(days: string[]): string[] {
  const dated = [...new Set(days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().reverse();
  const keep = dated.slice(0, KEEP_DAILY);
  const weeks = new Set(keep.map(weekOf));
  let weekly = 0;
  // poi la copia più recente di ognuna delle settimane precedenti
  for (const d of dated.slice(KEEP_DAILY)) {
    if (weekly >= KEEP_WEEKLY) break;
    const w = weekOf(d);
    if (weeks.has(w)) continue;
    weeks.add(w);
    keep.push(d);
    weekly++;
  }
  return [...keep, ...days.filter((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))];
}

/** Ogni quanto ricordare di salvare una copia fuori dal telefono (giorni; 0 = mai). */
export type ExportEvery = 0 | 7 | 30;
export const EXPORT_EVERY: ExportEvery[] = [7, 30, 0];

export interface BackupPrefs {
  every: ExportEvery;
  /** ultima copia salvata fuori dal telefono (file, condivisione, cartella) */
  lastExportAt?: number;
  /** impronta dei dati di quella copia */
  lastExportPrint?: string;
  /** «Più tardi» sul promemoria: non lo si mostra fino a questa data */
  snoozeUntil?: number;
}

export const DEFAULT_PREFS: BackupPrefs = { every: 7 };
const DAY = 86_400_000;

/**
 * Va ricordato di salvare una copia? Solo se i dati sono cambiati dall'ultima copia salvata fuori,
 * se è passato il tempo scelto (dalla copia o, la prima volta, dal primo allenamento) e se non è stato rimandato.
 */
export function exportDue(prefs: BackupPrefs, print: string, firstActivityAt: number | null, now = Date.now()): boolean {
  if (!prefs.every) return false;
  if (prefs.snoozeUntil && now < prefs.snoozeUntil) return false;
  if (prefs.lastExportPrint === print) return false;
  const since = prefs.lastExportAt ?? firstActivityAt;
  if (since == null) return false;
  return now - since >= prefs.every * DAY;
}

export const SNOOZE_DAYS = 3;
export const snooze = (prefs: BackupPrefs, now = Date.now()): BackupPrefs => ({ ...prefs, snoozeUntil: now + SNOOZE_DAYS * DAY });
export const markExported = (prefs: BackupPrefs, print: string, now = Date.now()): BackupPrefs => ({ ...prefs, lastExportAt: now, lastExportPrint: print, snoozeUntil: undefined });

/** Inizio della prima attività registrata (allenamento, misura, pasto), per il primo promemoria. */
export function firstActivityAt(data: LocalData): number | null {
  const times = [
    ...data.sessions.map((s) => s.startedAt),
    ...data.measurements.map((m) => Date.parse(`${m.date}T12:00:00`)),
    ...data.meals.map((m) => Date.parse(`${m.date}T12:00:00`))
  ].filter((n) => Number.isFinite(n) && n > 0);
  return times.length ? Math.min(...times) : null;
}
