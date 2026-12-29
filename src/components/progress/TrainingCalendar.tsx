import { useMemo, useState } from 'react';
import type { WorkoutSession } from '../../types';
import { monthGrid, shiftMonth } from '../../lib/trainingCalendar';
import { formatDate, todayISO } from '../../lib/ids';
import { locale, t } from '../../lib/i18n';
import { IconButton } from '../ui/Button';
import { ChevronLeft, ChevronRight } from '../ui/icons';

/** Lunedì 5 gennaio 2026: da qui si ricavano le iniziali dei giorni nella lingua scelta. */
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 5 + i).toLocaleDateString(locale, { weekday: 'narrow' }));

/** Calendario del mese: i giorni di allenamento sono pieni e, toccati, aprono la seduta nello storico. */
export function TrainingCalendar({ sessions, onOpen }: { sessions: WorkoutSession[]; onOpen: (id: string) => void }) {
  const today = todayISO();
  const [month, setMonth] = useState(today.slice(0, 7));
  const first = useMemo(() => sessions.reduce((min, s) => (s.date < min ? s.date : min), today).slice(0, 7), [sessions, today]);
  const cells = useMemo(() => monthGrid(month, sessions), [month, sessions]);
  const trained = cells.filter((c) => c?.sessions.length).length;

  return (
    <section className="card p-4" aria-label={t('Calendario degli allenamenti')}>
      <div className="flex items-center justify-between gap-2">
        <div aria-live="polite">
          <h2 className="font-display text-xl font-semibold first-letter:uppercase">{formatDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
          <p className="text-sm text-muted">{trained === 1 ? t('1 giorno di allenamento') : t('{n} giorni di allenamento', { n: trained })}</p>
        </div>
        <div className="flex">
          <IconButton label={t('Mese precedente')} disabled={month <= first} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft className="h-5 w-5" /></IconButton>
          <IconButton label={t('Mese successivo')} disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight className="h-5 w-5" /></IconButton>
        </div>
      </div>
      <div className="mx-auto mt-3 max-w-md">
        <div className="grid grid-cols-7 text-center text-xs text-muted" aria-hidden="true">
          {WEEKDAYS.map((d, i) => <span key={i} className="pb-1">{d}</span>)}
        </div>
        <ol className="grid grid-cols-7 gap-1">
          {cells.map((c, i) => {
            if (!c) return <li key={`vuoto-${i}`} aria-hidden="true" />;
            const now = c.date === today ? 'ring-2 ring-inset ring-chalk' : '';
            return (
              <li key={c.date}>
                {c.sessions.length ? (
                  <button
                    type="button"
                    onClick={() => onOpen(c.sessions[0].id)}
                    aria-label={`${formatDate(c.date, { day: 'numeric', month: 'long' })}: ${c.sessions.map((s) => s.dayTitle).join(', ')}`}
                    className={`flex h-11 w-full flex-col items-center justify-center rounded-xl bg-plate font-semibold leading-none tabular-nums text-plate-ink ${now}`}
                  >
                    {c.day}
                    {c.sessions.length > 1 && <span className="mt-1 text-[11px]">×{c.sessions.length}</span>}
                  </button>
                ) : (
                  <span className={`flex h-11 items-center justify-center rounded-xl tabular-nums ${c.date > today ? 'text-faint' : 'text-muted'} ${now}`}>{c.day}</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
