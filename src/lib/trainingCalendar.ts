import type { WorkoutSession } from '../types';

export interface CalendarDay {
  /** AAAA-MM-GG */
  date: string;
  day: number;
  sessions: Pick<WorkoutSession, 'id' | 'dayTitle' | 'startedAt'>[];
}

/** Mese spostato di qualche mese: «2026-01» e -1 → «2025-12» */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const n = y * 12 + (m - 1) + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
}

/** Giorni del mese in settimane da lunedì a domenica; null = casella fuori dal mese. */
export function monthGrid<T extends CalendarDay['sessions'][number] & { date: string }>(month: string, sessions: T[]): (CalendarDay | null)[] {
  const [y, m] = month.split('-').map(Number);
  // mezzogiorno UTC: né il fuso né l'ora legale spostano il giorno
  const blanks = (new Date(Date.UTC(y, m - 1, 1, 12)).getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const byDate = new Map<string, T[]>();
  for (const s of sessions) if (s.date.startsWith(month)) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  const days = Array.from({ length }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`;
    return { date, day: i + 1, sessions: (byDate.get(date) ?? []).sort((a, b) => a.startedAt - b.startedAt) };
  });
  const cells: (CalendarDay | null)[] = [...Array<null>(blanks).fill(null), ...days];
  return [...cells, ...Array<null>((7 - (cells.length % 7)) % 7).fill(null)];
}
