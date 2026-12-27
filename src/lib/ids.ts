import { locale, t } from './i18n';

export function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function todayISO(d = new Date()): string {
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(locale, opts);
}

/** Numero da mostrare con i decimali della lingua scelta (22,5 o 22.5), senza separatore delle migliaia. */
export const decimal = (n: number, digits = 3) => n.toLocaleString(locale, { maximumFractionDigits: digits, useGrouping: false });

/** «1 serie» ha una forma a parte: in inglese è «1 set», non «1 sets». */
export const setsText = (n: number) => (n === 1 ? t('1 serie') : t('{n} serie', { n }));

export function formatKg(n: number): string {
  return n.toLocaleString(locale, { maximumFractionDigits: 1 });
}

/** Carico di una serie: fino ai millesimi, così 1,25 e 1,125 kg (dischi frazionari) non vengono arrotondati. */
export function formatLoad(n: number): string {
  return n.toLocaleString(locale, { maximumFractionDigits: 3 });
}
