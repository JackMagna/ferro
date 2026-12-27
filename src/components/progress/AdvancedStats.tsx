import { useMemo, useState } from 'react';
import type { WorkoutProgram, WorkoutSession } from '../../types';
import { useLibrary } from '../../hooks/useLibrary';
import { muscleLabel } from '../../lib/exerciseLibrary';
import { changePercent, exerciseLookup, forecastMax, loadForReps, muscleTotals, periodTotals, splitPeriods, type PeriodTotals } from '../../lib/plusStats';
import { formatKg, formatLoad, todayISO } from '../../lib/ids';
import { MuscleMap } from '../exercise/MuscleMap';
import { Segmented } from '../ui/Segmented';
import { t } from '../../lib/i18n';

interface Props {
  program: WorkoutProgram;
  sessions: WorkoutSession[];
  /** esercizio scelto in «Andamento esercizio» */
  exercise?: { name: string; trend: { date: string; value: number }[] };
}

const REPS = [1, 3, 5, 8, 10, 12];
const signed = (n: number) => `${n > 0 ? '+' : ''}${n}%`;

/** Statistiche avanzate (Ferro Plus): serie per muscolo, confronto tra periodi, carico massimo previsto. */
export function AdvancedStats({ program, sessions, exercise }: Props) {
  const { list, status } = useLibrary();
  const [weeks, setWeeks] = useState<4 | 8 | 12>(4);
  const today = todayISO();
  const lookup = useMemo(() => exerciseLookup(program, list), [program, list]);
  const { current, previous } = useMemo(() => splitPeriods(sessions, weeks * 7, today), [sessions, weeks, today]);
  const now = useMemo(() => muscleTotals(current, lookup), [current, lookup]);
  const before = useMemo(() => new Map(muscleTotals(previous, lookup).muscles.map((m) => [m.muscle, m.sets])), [previous, lookup]);
  const totals = periodTotals(current);
  const totalsBefore = periodTotals(previous);
  const top = now.muscles[0]?.sets ?? 1;
  const forecast = exercise ? forecastMax(exercise.trend, today) : null;

  const rows: { label: string; key: keyof PeriodTotals; unit?: string }[] = [
    { label: t('Allenamenti'), key: 'sessions' },
    { label: t('Serie'), key: 'sets' },
    { label: t('Volume'), key: 'volume', unit: 'kg' },
    { label: t('Durata'), key: 'minutes', unit: 'min' }
  ];

  return (
    <section className="space-y-4" aria-label={t('Statistiche avanzate')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">{t('Statistiche avanzate')}</h2>
        <Segmented label={t('Periodo')} value={weeks} onChange={setWeeks} options={([4, 8, 12] as const).map((n) => ({ value: n, label: t('{n} settimane', { n }) }))} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card min-w-0 p-4">
          <h3 className="font-display text-lg font-semibold">{t('Serie per muscolo')}</h3>
          <p className="mb-3 text-sm text-muted">{t('Una serie conta 1 per i muscoli principali e mezza per i secondari.')}</p>
          {status === 'error' ? (
            <p className="py-6 text-center text-[15px] text-muted">{t('Libreria esercizi non disponibile: riprova con la rete.')}</p>
          ) : status === 'loading' ? (
            <p className="py-6 text-center text-[15px] text-muted">{t('Caricamento')}</p>
          ) : now.muscles.length === 0 ? (
            <p className="py-6 text-center text-[15px] text-muted">{t('Nessuna serie in questo periodo.')}</p>
          ) : (
            <>
              <MuscleMap compact primary={[]} weighted={now.muscles.map((m) => ({ muscles: [m.muscle], weight: Math.max(1, Math.ceil((m.sets / top) * 3)) }))} />
              <table className="mt-4 w-full text-[15px]">
                <thead className="sr-only">
                  <tr><th scope="col">{t('Muscolo')}</th><th scope="col">{t('Serie')}</th><th scope="col">{t('Volume')}</th></tr>
                </thead>
                <tbody>
                  {now.muscles.map((m) => {
                    const change = changePercent(m.sets, before.get(m.muscle) ?? 0);
                    return (
                      <tr key={m.muscle}>
                        <th scope="row" className="w-[34%] py-1.5 pr-2 text-left font-medium">{muscleLabel(m.muscle)}</th>
                        <td className="py-1.5">
                          <span className="flex items-center gap-2">
                            <span className="w-[38%] shrink-0" aria-hidden="true">
                              <span className="block h-2 min-w-2 rounded-full bg-plate" style={{ width: `${(m.sets / top) * 100}%` }} />
                            </span>
                            <span className="font-semibold tabular-nums">{formatKg(m.sets)}</span>
                            {change !== null && <span className="text-sm tabular-nums text-muted">{signed(change)}</span>}
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-1.5 pl-2 text-right text-sm tabular-nums text-muted">{m.volume > 0 ? `${formatKg(Math.round(m.volume))} kg` : '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {now.unknown > 0 && <p className="mt-2 text-sm text-muted">{t('Serie di esercizi non riconosciuti, non contate: {n}. Collegali a una foto in Scheda.', { n: now.unknown })}</p>}
            </>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <div className="card p-4">
            <h3 className="font-display text-lg font-semibold">{t('Confronto tra periodi')}</h3>
            <table className="mt-2 w-full text-[15px] tabular-nums">
              <thead className="text-sm text-muted">
                <tr>
                  <td />
                  <th scope="col" className="pb-1 text-right font-medium">{t('Prima')}</th>
                  <th scope="col" className="pb-1 text-right font-medium">{t('Adesso')}</th>
                  <th scope="col" className="pb-1 text-right font-medium">{t('Differenza')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ label, key, unit }) => {
                  const change = changePercent(totals[key], totalsBefore[key]);
                  const show = (n: number) => `${formatKg(n)}${unit ? ` ${unit}` : ''}`;
                  return (
                    <tr key={key} className="border-t border-line/60">
                      <th scope="row" className="py-2 text-left font-medium">{label}</th>
                      <td className="py-2 text-right text-muted">{show(totalsBefore[key])}</td>
                      <td className="py-2 text-right font-semibold">{show(totals[key])}</td>
                      <td className="py-2 text-right text-muted">{change === null ? '–' : signed(change)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {exercise && (
            <div className="card p-4">
              <h3 className="font-display text-lg font-semibold">{t('Carico massimo previsto')}</h3>
              <p className="text-sm text-muted">{exercise.name}</p>
              {forecast ? (
                <>
                  <dl className="mt-3 grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-ink p-3">
                      <dt className="text-sm text-muted">{t('Oggi')}</dt>
                      <dd className="num font-display text-2xl font-bold">{formatKg(forecast.now)} kg</dd>
                    </div>
                    <div className="rounded-xl bg-ink p-3">
                      <dt className="text-sm text-muted">{t('Tra {n} settimane', { n: forecast.weeks })}</dt>
                      <dd className="num font-display text-2xl font-bold">{formatKg(forecast.next)} kg</dd>
                    </div>
                  </dl>
                  <p className="mb-1 mt-4 text-sm text-muted">{t('Carico indicativo di oggi per numero di ripetizioni')}</p>
                  <dl className="grid grid-cols-3 gap-x-5 text-[15px] tabular-nums">
                    {REPS.map((r) => (
                      <div key={r} className="flex justify-between gap-2 border-t border-line/60 py-1.5">
                        <dt className="text-muted">× {r}</dt>
                        <dd className="font-semibold">{formatLoad(loadForReps(forecast.now, r))} kg</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-2 text-sm text-muted">{t('È una stima dalle ultime 12 settimane, non un obiettivo: non provare un massimale da solo.')}</p>
                </>
              ) : (
                <p className="mt-2 text-[15px] text-muted">{t('Servono almeno 4 allenamenti con questo esercizio in 3 settimane, l’ultimo nell’ultimo mese.')}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
