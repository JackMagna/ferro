/**
 * Segnalazioni anonime degli errori dell'app. Qui solo la logica pura (testata in __tests__/errorReport.test.ts);
 * l'invio sta in src/services/errorReports.ts.
 *
 * Cosa parte: tipo di errore, messaggio e prime righe dello stack ripuliti, versione dell'app, piattaforma (5 valori).
 * Cosa NON parte: identificativo dell'account, nome, email, dati di allenamento o di salute, indirizzi completi.
 * Tutto quello che potrebbe essere un dato personale (email, numeri lunghi, token, parametri degli indirizzi) si cancella
 * prima di salvare, anche nel registro locale.
 */
import { readJSON, writeJSON } from './storage';

export type ErrorKind = 'error' | 'promise' | 'react' | 'native';
export type Platform = 'android-app' | 'android-web' | 'ios-pwa' | 'ios-web' | 'desktop';

export const MAX_MESSAGE = 300;
export const MAX_STACK = 1500;
const STACK_LINES = 8;

/** Toglie dal testo tutto ciò che può identificare una persona o un account. */
export function scrub(text: string): string {
  return (
    text
      // email
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
      // token Google, JWT, Bearer
      .replace(/\bya29\.[\w.-]+/g, '[token]')
      .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
      .replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1[token]')
      // indirizzi: si tiene solo il percorso, senza dominio, parametri e frammento
      .replace(/(?:https?|capacitor|file):\/\/[^\s/)]*((?:\/[^\s?#)]*)?)(?:\?[^\s#)]*)?(?:#[^\s)]*)?/g, (_m, path: string) => path || '/')
      // identificativi lunghi (id dei fogli Google, uid di Firebase, codici a barre, numeri di telefono)
      .replace(/[A-Za-z0-9_-]{25,}/g, (s) => (/^[A-Za-z_-]+$/.test(s) ? s : '[id]'))
      .replace(/\d{7,}/g, '[n]')
  );
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Prime righe dello stack, ripulite: bastano a capire in quale funzione è successo. */
export function cleanStack(stack: string | undefined): string {
  if (!stack) return '';
  const lines = scrub(stack)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, STACK_LINES);
  return cut(lines.join('\n'), MAX_STACK);
}

export interface ErrorInput {
  kind: ErrorKind;
  name?: string;
  message: string;
  stack?: string;
}

export interface ErrorReport {
  kind: ErrorKind;
  message: string;
  stack: string;
  release: string;
  platform: Platform;
}

/** Errori che non dipendono da Ferro (rete assente, estensioni, script di terzi): non si inviano. */
export function isNoise(e: ErrorInput): boolean {
  const m = `${e.name ?? ''}: ${e.message}`;
  return (
    /^:?\s*$/.test(m) ||
    /^(Script error\.?|:\s*Script error\.?)$/i.test(m.trim()) ||
    /ResizeObserver loop/i.test(m) ||
    /Failed to fetch|NetworkError|Load failed|network-request-failed|ERR_INTERNET_DISCONNECTED|The Internet connection appears to be offline/i.test(m) ||
    /AbortError|The user aborted|The operation was aborted/i.test(m) ||
    /chrome-extension:|moz-extension:|safari-extension:/i.test(e.stack ?? '')
  );
}

export function buildReport(e: ErrorInput, release: string, platform: Platform): ErrorReport {
  const head = e.name && !e.message.startsWith(e.name) ? `${e.name}: ${e.message}` : e.message;
  return {
    kind: e.kind,
    message: cut(scrub(head).trim() || '(senza messaggio)', MAX_MESSAGE),
    stack: cleanStack(e.stack),
    release: cut(release.replace(/[^\w.· :-]/g, ''), 40),
    platform
  };
}

/** Hash breve e stabile (cyrb53) per raggruppare lo stesso errore: niente crittografia, serve solo da etichetta. */
export function hash(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Stesso errore = stesso tipo, messaggio senza numeri e prima riga dello stack senza riga/colonna. */
export function fingerprint(r: ErrorReport): string {
  const msg = r.message.replace(/\d+/g, '#');
  const frame = (r.stack.split('\n').find((l) => /\bat\b|@/.test(l)) ?? '').replace(/:\d+(:\d+)?/g, '');
  return hash(`${r.kind}|${msg}|${frame}`);
}

/**
 * Nome del documento in Firestore: uno per errore, versione, piattaforma e mese.
 * Così lo stesso errore di tanti utenti aumenta un contatore invece di creare tanti documenti.
 */
export function reportId(r: ErrorReport, month: string): string {
  const rel = r.release.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'x';
  return `${month.replace('-', '')}_${rel}_${r.platform}_${fingerprint(r)}`;
}

/** Il documento si può cancellare da solo (criterio TTL di Firestore su expireAt) dopo 6 mesi dall'inizio del mese. */
export function expiryFor(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + 6, 1));
}

// ---- limiti sul dispositivo ----

/** Al massimo tante segnalazioni al giorno da questo dispositivo (protegge la quota gratuita di Firestore). */
export const DAILY_LIMIT = 8;

export interface SendState {
  day: string;
  sent: string[];
}

/** Si invia se oggi non è già partito lo stesso errore e non si è superato il limite. Restituisce il nuovo stato o null. */
export function allowSend(state: SendState, fp: string, today: string): SendState | null {
  const s = state.day === today ? state : { day: today, sent: [] };
  if (s.sent.includes(fp) || s.sent.length >= DAILY_LIMIT) return null;
  return { day: today, sent: [...s.sent, fp] };
}

// ---- registro locale (solo su questo dispositivo) ----

export const LOG_KEY = 'irontrack:error-log';
export const PREF_KEY = 'irontrack:error-reports';
const LOG_MAX = 15;

export interface LoggedError extends ErrorReport {
  at: string;
}

export function errorLog(): LoggedError[] {
  return readJSON<LoggedError[]>(LOG_KEY, []);
}

export function logLocally(r: ErrorReport, at = new Date().toISOString()) {
  const log = errorLog();
  const last = log[log.length - 1];
  // lo stesso errore ripetuto di seguito si scrive una volta sola
  if (last && last.message === r.message && last.stack === r.stack) return;
  writeJSON(LOG_KEY, [...log, { ...r, at }].slice(-LOG_MAX));
}

/** Testo da copiare e mandare a chi aiuta: già ripulito. */
export function logText(log: LoggedError[]): string {
  return log
    .map((e) => `${e.at.slice(0, 16).replace('T', ' ')} · ${e.release} · ${e.platform} · ${e.kind}\n${e.message}${e.stack ? `\n${e.stack}` : ''}`)
    .join('\n\n');
}

/** Invio automatico acceso salvo scelta contraria dell'utente. */
export function reportsEnabled(): boolean {
  return readJSON<string>(PREF_KEY, 'on') !== 'off';
}

export function setReportsEnabled(on: boolean) {
  writeJSON(PREF_KEY, on ? 'on' : 'off');
}

/** Piattaforma in 5 valori, senza modello del telefono né versione del sistema. */
export function detectPlatform(ua: string, nativeApp: boolean, standalone: boolean): Platform {
  if (nativeApp) return 'android-app';
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua));
  if (ios) return standalone ? 'ios-pwa' : 'ios-web';
  if (/Android/.test(ua)) return 'android-web';
  return 'desktop';
}
