import { useState } from 'react';
import { formatLoad } from '../../lib/ids';
import { decimalText } from '../../lib/weightStep';
import { BARS, PLATES, getBar, getPlates, platesFor, setBar, setPlates, warmupFor, type PlateLoad } from '../../lib/plates';
import { t } from '../../lib/i18n';
import { ChevronRight, Dumbbell } from '../ui/icons';
import { Segmented } from '../ui/Segmented';
import { Sheet } from '../ui/Sheet';

const sideText = (l: PlateLoad) => (l.side.length ? l.side.map(decimalText).join(' + ') : t('solo il bilanciere'));

/** Altezza del disco nel disegno: i più pesanti sono più alti, il minimo resta leggibile. */
const plateHeight = (kg: number) => Math.round(34 + 62 * Math.sqrt(Math.min(kg, 25) / 25));

/** Un lato del bilanciere visto di fronte, dal disco più vicino al centro. */
function BarSide({ load }: { load: PlateLoad }) {
  return (
    <div className="no-scrollbar flex h-28 items-center overflow-x-auto rounded-2xl bg-raised px-4" aria-hidden="true">
      <span className="h-3 w-12 shrink-0 rounded-l bg-muted" />
      <span className="h-7 w-2 shrink-0 rounded-sm bg-muted" />
      {load.side.map((p, i) => (
        <span key={i} className="ml-0.5 flex w-9 shrink-0 items-center justify-center rounded-md bg-plate text-sm font-bold tabular-nums text-plate-ink" style={{ height: plateHeight(p) }}>{decimalText(p)}</span>
      ))}
      <span className="h-3 w-10 shrink-0 rounded-r bg-muted" />
    </div>
  );
}

/** Dischi per lato del carico scelto; toccando si aprono riscaldamento, peso del bilanciere e dischi della palestra. */
export function PlatesCard({ exerciseName, kg, coachWarmup, ez }: { exerciseName: string; kg: number; coachWarmup?: string; ez?: boolean }) {
  const [open, setOpen] = useState(false);
  const [bar, changeBar] = useState(() => getBar(exerciseName, ez));
  const [plates, changePlates] = useState(getPlates);
  const load = platesFor(kg, bar, plates);
  const warmup = warmupFor(kg, bar, plates);
  const toggle = (p: number) => {
    const next = plates.includes(p) ? plates.filter((x) => x !== p) : PLATES.filter((x) => x === p || plates.includes(x));
    if (!next.length) return;
    changePlates(next);
    setPlates(next);
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-12 w-full items-center gap-2.5 rounded-2xl border border-line px-3 py-1.5 text-left">
        <Dumbbell className="h-5 w-5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-semibold tabular-nums">{load ? t('Per lato: {dischi}', { dischi: sideText(load) }) : t('Dischi e riscaldamento')}</span>
          <span className="block truncate text-sm text-muted">{load && load.total !== kg ? t('Con i tuoi dischi arrivi a {kg} kg', { kg: formatLoad(load.total) }) : t('Bilanciere {kg} kg, riscaldamento', { kg: decimalText(bar) })}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('Dischi e riscaldamento')}>
        <div className="space-y-5">
          <section className="space-y-2">
            {load ? (
              <>
                <BarSide load={load} />
                <p className="tabular-nums"><strong>{formatLoad(load.total)} kg</strong>{' · '}{t('Per lato: {dischi}', { dischi: sideText(load) })}</p>
                {load.total !== kg && <p className="text-sm text-muted">{t('Con questi dischi {kg} kg non si può comporre: questo è il più vicino sotto.', { kg: formatLoad(kg) })}</p>}
              </>
            ) : <p className="text-muted">{t('Il carico è più leggero del bilanciere. Cambia il peso del bilanciere qui sotto.')}</p>}
          </section>

          {warmup.length > 0 && (
            <section>
              <h3 className="font-display text-lg font-semibold">{t('Riscaldamento suggerito')}</h3>
              {coachWarmup && <p className="text-[15px]">{t('La scheda dice: {note}. Segui prima quella.', { note: coachWarmup.replace(/\.$/, '') })}</p>}
              <ol className="mt-2 divide-y divide-line/60">
                {warmup.map((w) => (
                  <li key={w.total} className="flex items-baseline justify-between gap-3 py-2.5 tabular-nums">
                    <span className="shrink-0 font-semibold">{formatLoad(w.total)} kg × {w.reps}</span>
                    <span className="text-right text-[15px] text-muted">{sideText(w)}</span>
                  </li>
                ))}
              </ol>
              <p className="text-sm text-muted">{t('Queste serie non si salvano e non contano nel volume.')}</p>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="font-display text-lg font-semibold">{t('Peso del bilanciere')}</h3>
            <Segmented label={t('Peso del bilanciere')} value={bar} onChange={(v) => { changeBar(v); setBar(exerciseName, v); }} options={BARS.map((b) => ({ value: b as number, label: `${decimalText(b)} kg` }))} />
          </section>

          <section className="space-y-2">
            <h3 className="font-display text-lg font-semibold">{t('Dischi nella tua palestra')}</h3>
            <div className="flex flex-wrap gap-2">
              {PLATES.map((p) => {
                const on = plates.includes(p);
                return <button key={p} type="button" aria-pressed={on} onClick={() => toggle(p)} className={`h-11 min-w-14 rounded-xl border px-3 font-semibold tabular-nums ${on ? 'border-plate bg-plate text-plate-ink' : 'border-line text-muted'}`}>{decimalText(p)}</button>;
              })}
            </div>
          </section>
        </div>
      </Sheet>
    </>
  );
}
