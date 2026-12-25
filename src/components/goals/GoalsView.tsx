import type { WorkoutProgram, WorkoutSession } from '../../types';
import { BADGES, changeTarget, setTargets, TARGET_LIMITS, type BadgeKind } from '../../lib/goals';
import { useGoals } from '../../hooks/useGoals';
import { formatDate, formatKg } from '../../lib/ids';
import { IconButton } from '../ui/Button';
import { Check, Minus, Plus } from '../ui/icons';
import { BadgeTile } from './BadgeTile';
import { t } from '../../lib/i18n';

const GROUPS: { kind: BadgeKind; title: string }[] = [
  { kind: 'settimane', title: t('Settimane di fila') },
  { kind: 'allenamenti', title: t('Allenamenti fatti') },
  { kind: 'volume', title: t('Peso sollevato') }
];

/** Obiettivi (Ferro Plus): la settimana in corso, le settimane di fila e i badge. */
export function GoalsView({ program, sessions }: { program: WorkoutProgram; sessions: WorkoutSession[] }) {
  const { state, targets, today } = useGoals(program, sessions);
  const { week, streak, best, recent, totals, earned } = state;
  const missing = Math.max(0, week.target - week.days);
  const change = (by: number) => setTargets(changeTarget(targets, week.target + by, today));

  return (
    <div className="space-y-6">
      <section className="card p-4" aria-label={t('Questa settimana')}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">{t('Questa settimana')}</h2>
            <p className="text-sm text-muted">
              {missing === 0 ? t('Obiettivo raggiunto') : missing === 1 ? t('Manca un allenamento') : t('Mancano {n} allenamenti', { n: missing })}
            </p>
          </div>
          <p className="num font-display text-3xl font-bold leading-none">{week.days}<span className="text-xl text-muted">/{week.target}</span></p>
        </div>
        <div className="mt-4 flex gap-2" aria-hidden="true">
          {Array.from({ length: Math.max(week.target, week.days) }, (_, i) => (
            <span key={i} className={`flex h-12 flex-1 items-center justify-center rounded-xl ${i < week.days ? 'bg-plate text-plate-ink' : 'border-2 border-dashed border-line'}`}>
              {i < week.days && <Check className="h-5 w-5" />}
            </span>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-line/60 pt-3">
          <div>
            <p className="font-semibold">{t('Giorni di allenamento a settimana')}</p>
            <p className="text-sm text-muted">{t('Il nuovo obiettivo vale da questa settimana.')}</p>
          </div>
          <div className="flex items-center gap-1">
            <IconButton label={t('Un giorno in meno')} disabled={week.target <= TARGET_LIMITS[0]} onClick={() => change(-1)}><Minus className="h-4 w-4" /></IconButton>
            <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">{week.target}</span>
            <IconButton label={t('Un giorno in più')} disabled={week.target >= TARGET_LIMITS[1]} onClick={() => change(1)}><Plus className="h-4 w-4" /></IconButton>
          </div>
        </div>
      </section>

      <section className="card p-4" aria-label={t('Settimane di fila')}>
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">{t('Settimane di fila')}</h2>
            <p className="text-sm text-muted">{t('Migliore: {n}', { n: best })}</p>
          </div>
          <p className="num font-display text-5xl font-bold leading-none text-plate">{streak}</p>
        </div>
        <ol className="mt-4 grid grid-cols-12 gap-1" aria-label={t('Ultime 12 settimane')}>
          {recent.map((w) => (
            <li key={w.monday} className="relative aspect-square overflow-hidden rounded-md bg-raised">
              <span className={`absolute inset-x-0 bottom-0 ${w.days >= w.target ? 'bg-plate' : 'bg-plate/40'}`} style={{ height: `${Math.min(1, w.days / w.target) * 100}%` }} aria-hidden="true" />
              <span className="sr-only">{t('Settimana del {data}: {n} su {obiettivo}', { data: formatDate(w.monday), n: w.days, obiettivo: w.target })}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-sm text-muted">{t('Una casella per settimana: si riempie con gli allenamenti. La settimana in corso non interrompe la serie.')}</p>
      </section>

      {GROUPS.map(({ kind, title }) => {
        const list = BADGES.filter((b) => b.kind === kind);
        const next = list.find((b) => !earned[b.id]);
        const show = (n: number) => (kind === 'volume' ? `${formatKg(Math.floor(n / 100) / 10)} t` : String(n));
        return (
          <section key={kind} aria-label={t('Badge: {gruppo}', { gruppo: title })}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="font-display text-xl font-semibold">{title}</h2>
              <span className="text-sm tabular-nums text-muted">{t('{n} su {totale}', { n: list.filter((b) => earned[b.id]).length, totale: list.length })}</span>
            </div>
            <ul className="grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-6">
              {list.map((b) => (
                <li key={b.id} className="flex flex-col items-center gap-1.5 text-center">
                  <BadgeTile badge={b} earned={!!earned[b.id]} />
                  <span className="text-sm font-semibold leading-tight">{t(b.label)}</span>
                  <span className="text-xs text-muted">
                    {earned[b.id]
                      ? formatDate(earned[b.id], { day: 'numeric', month: 'short', year: 'numeric' })
                      : b === next ? t('{n} su {totale}', { n: show(kind === 'settimane' ? streak : totals[kind]), totale: show(b.goal) }) : t('Da prendere')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
