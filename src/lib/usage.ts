/**
 * Conteggio anonimo delle aperture dell'app. Qui solo la logica pura (testata in __tests__/usage.test.ts);
 * l'invio sta in src/services/usage.ts.
 *
 * Cosa parte, al massimo una volta al giorno: il tipo di dispositivo (5 valori) e tre 0/1 che dicono se è la prima
 * apertura della settimana, del mese o in assoluto. Niente identificativi: sul dispositivo resta solo la data
 * dell'ultimo conteggio, con la sua settimana e il suo mese.
 */
import { readJSON, writeJSON } from './storage';
import type { Platform } from './errorReport';

export const STATE_KEY = 'irontrack:usage';
export const PREF_KEY = 'irontrack:usage-count';
/**
 * Chi usava Ferro prima dei conteggi va avvisato prima di essere contato (informativa, punto 12):
 * 'da-avvisare', poi il giorno in cui ha visto l'avviso. Per chi arriva dopo c'è 'nuovo' e nessun avviso.
 */
export const NOTICE_KEY = 'irontrack:usage-notice';
export const USAGE_KEYS = [STATE_KEY, PREF_KEY, NOTICE_KEY];
export type NoticeState = 'nuovo' | 'da-avvisare' | (string & {});

/** Si può contare? Chi c'era già solo dal giorno dopo l'avviso. */
export function noticeAllows(notice: NoticeState | null, today: string): boolean {
  if (notice === 'nuovo') return true;
  return !!notice && notice !== 'da-avvisare' && notice < today;
}

export interface UsageState {
  giorno: string;
  settimana: string;
  mese: string;
}

export interface UsageEvent {
  e: 'app';
  p: Platform;
  s: 0 | 1;
  m: 0 | 1;
  n: 0 | 1;
}

/** Giorno in Italia (YYYY-MM-DD), come lo conta il server. */
export function romeDay(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Settimana ISO (lun-dom), per esempio 2026-W53: l'anno è quello del giovedì della settimana. */
export function isoWeek(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const year = d.getUTCFullYear();
  const week = Math.floor((d.getTime() - Date.UTC(year, 0, 1)) / (7 * 86_400_000)) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export const monthKey = (day: string) => day.slice(0, 7);

/** Cosa mandare adesso e lo stato da salvare se il server conferma; null se oggi è già contato. `known`: usava Ferro già prima dei conteggi, quindi non è nuovo. */
export function planUsage(state: UsageState | null, platform: Platform, now: Date, known = false): { event: UsageEvent; state: UsageState } | null {
  const giorno = romeDay(now);
  if (state?.giorno === giorno) return null;
  const next = { giorno, settimana: isoWeek(giorno), mese: monthKey(giorno) };
  return {
    event: { e: 'app', p: platform, s: state?.settimana === next.settimana ? 0 : 1, m: state?.mese === next.mese ? 0 : 1, n: state || known ? 0 : 1 },
    state: next
  };
}

/** Conteggio acceso salvo scelta contraria dell'utente. */
export function usageEnabled(): boolean {
  return readJSON<string>(PREF_KEY, 'on') !== 'off';
}

export function setUsageEnabled(on: boolean) {
  writeJSON(PREF_KEY, on ? 'on' : 'off');
}
