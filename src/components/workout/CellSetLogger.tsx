import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, RefreshCw, RotateCcw } from '../ui/icons';
import { describeExercisePrescription, exercisePrescription } from '../../lib/prescription';
import { formatLoad } from '../../lib/ids';
import { WEIGHT_STEPS, decimalText, getWeightStep, setWeightStep } from '../../lib/weightStep';
import { isUnilateral, setLabel } from '../../lib/setDetails';
import { useReveal } from '../../hooks/useReveal';
import { animateSpring } from '../../lib/motion';
import { t } from '../../lib/i18n';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { NumberStepper } from './NumberStepper';
import { LoadWheel } from './LoadWheel';
import { CLOSED } from './CellPanel';
import { DropSets, SidesSwitch, lastTimeText, setAmount, type SetLoggerProps } from './SetLogger';

interface Props extends Omit<SetLoggerProps, 'restSlot'> {
  onLiveLoad: (kg: number | null) => void;
  /** recupero in corso: i suoi tasti occupano una riga sopra l'esercizio */
  resting: boolean;
}

/** Serie e carico nel tema Caselle: carico della serie e recupero stanno nel riquadro in alto (CellPanel). */
export function CellSetLogger({ exercise, week, sets, setIndex, lastTime, onSelectSet, onChange, onComplete, onAddSet, onPrev, onNext, position, holds, description, onToggleSides, noteSlot, proposalSlot, platesSlot, onSwap, swappedFrom, onUndoSwap, onLiveLoad, resting }: Props) {
  const current = sets[setIndex];
  const [step, setStep] = useState(() => getWeightStep(exercise.name));
  useEffect(() => {
    setStep(getWeightStep(exercise.name));
  }, [exercise.name]);
  const prescription = exercise.weeks[week];
  const p = exercisePrescription(exercise, week);
  const last = lastTimeText(lastTime, !!holds);
  // Con i tasti del recupero sotto il titolo resta una riga sola, altrimenti «Completa serie» coprirebbe la striscia del
  // carico. Fatta la prima serie il riscaldamento non serve più; con la proposta la volta scorsa la dice già il riquadro.
  const showNote = !!exercise.note && !resting;
  const showLast = !!last && !resting && !proposalSlot;
  const showWarmup = !!exercise.warmupNote && !sets.some((s) => s.completed) && !resting;
  const allDone = sets.length > 0 && sets.every((s) => s.completed);
  const tabs = useReveal<HTMLDivElement>('[aria-selected="true"]', `${exercise.id}|${setIndex}`);

  // esercizio nuovo: arriva dal lato verso cui si va
  const section = useRef<HTMLElement>(null);
  const seen = useRef({ position, id: exercise.id });
  useEffect(() => {
    const before = seen.current;
    seen.current = { position, id: exercise.id };
    if (before.id === exercise.id) return;
    // pagina già scorsa: il titolo dell'esercizio nuovo resterebbe sotto il riquadro ristretto
    const title = section.current?.getBoundingClientRect().top ?? 0;
    const stick = document.querySelector<HTMLElement>('.cell-panel');
    const room = stick && getComputedStyle(stick).position === 'sticky' ? (parseFloat(getComputedStyle(stick).top) || 0) + CLOSED + 28 : 0;
    if (section.current?.offsetParent && title < room) window.scrollBy({ top: title - room });
    const from = parseInt(position, 10) < parseInt(before.position, 10) ? -30 : 30;
    // non l'intera sezione: dentro c'è il pulsante fisso
    section.current?.querySelectorAll('[data-turn]').forEach((el, i) => {
      animateSpring(el, [{ transform: `translateX(${from}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 'normal', { delay: i * 22 });
    });
  }, [exercise.id, position]);

  // inizia o finisce il recupero: i suoi tasti spostano tutto di una riga, e lo si accompagna invece di farlo saltare
  const places = useRef({ resting, id: exercise.id, tops: new Map<Element, number>() });
  useLayoutEffect(() => {
    const before = places.current;
    const tops = new Map<Element, number>();
    section.current?.querySelectorAll<HTMLElement>(':scope > [data-shift], :scope > .contents > :not(.cell-dock)').forEach((el) => tops.set(el, el.offsetTop));
    places.current = { resting, id: exercise.id, tops };
    if (before.resting === resting || before.id !== exercise.id || !section.current?.offsetParent) return;
    tops.forEach((top, el) => {
      const by = (before.tops.get(el) ?? top) - top;
      if (by) animateSpring(el, [{ transform: `translateY(${by}px)` }, { transform: 'none' }]);
    });
  });

  // esercizio finito: il pulsante grande porta al prossimo
  const next = allDone && onNext ? onNext : undefined;

  return (
    <section ref={section} aria-labelledby="exercise-title" className="space-y-3">
      <header data-turn data-shift>
        <div className="flex items-start gap-2">
          <h2 id="exercise-title" className="min-w-0 flex-1 text-[27px] font-bold leading-[1.1] tracking-tight">{exercise.name}</h2>
          {onSwap && (
            <button type="button" onClick={onSwap} className="key -my-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center" aria-label={t('Sostituisci {name} con un altro esercizio', { name: exercise.name })}>
              <RefreshCw className="h-5 w-5" />
            </button>
          )}
        </div>
        {swappedFrom && (
          <p className="mt-1 text-sm text-muted">
            {t('Al posto di')} <span className="text-chalk">{swappedFrom}</span>
            {onUndoSwap && <> · <button type="button" onClick={onUndoSwap} className="font-semibold text-chalk underline underline-offset-2">{t('Torna alla scheda')}</button></>}
          </p>
        )}
        {resting ? (
          <p className="mt-1.5 truncate font-semibold">
            {prescription || '—'}
            {last ? <span className="font-normal text-muted"> · {t('Ultima volta:')} <span className="tabular-nums text-chalk">{last}</span></span>
              : exercise.note && <span className="font-normal text-muted"> · {exercise.note}</span>}
          </p>
        ) : <p className="mt-1.5 font-semibold">
          {prescription || '—'}
          <span className="font-normal text-muted">
            {prescription && ` (${description ?? describeExercisePrescription(exercise, week)})`}
            {' · '}
            {t('Recupero {time}', { time: exercise.restTimeSec >= 60 ? `${Math.round((exercise.restTimeSec / 60) * 10) / 10} min` : `${exercise.restTimeSec} s` })}
          </span>
        </p>}
        {showNote && <p className="mt-0.5 text-[15px] text-muted">{exercise.note}{showWarmup && proposalSlot && ` · ${t('Prima: {note}', { note: exercise.warmupNote ?? '' })}`}</p>}
        {showWarmup && !(showNote && proposalSlot) && <p className="mt-0.5 text-[15px] text-muted">{t('Prima: {note}', { note: exercise.warmupNote ?? '' })}</p>}
        {showLast && <p className="mt-0.5 text-[15px] text-muted">{t('Ultima volta:')} <span className="tabular-nums text-chalk">{last}</span></p>}
      </header>

      {proposalSlot}

      <div data-turn data-shift className="flex items-center gap-1">
        <div ref={tabs} role="tablist" aria-label={t('Serie')} className="cell-sets no-scrollbar">
          {sets.map((s, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === setIndex} data-set-tab={i} data-state={s.completed ? 'done' : i === setIndex ? 'active' : undefined} onClick={() => onSelectSet(i)}>
              <span className="flex items-center justify-center whitespace-nowrap">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                <span className="sr-only">{setLabel(sets, i)}</span>
                <span aria-hidden="true">{shortLabel(sets, i)}</span>
              </span>
              <small className="tabular-nums">
                {s.completed ? setAmount(s, !!holds) : holds ? `${s.durationSec ?? 0}"` : `${formatLoad(s.weightKg)} kg`}
                {s.drops?.length ? ` ↘${s.drops.length}` : ''}
              </small>
            </button>
          ))}
        </div>
        <button type="button" onClick={onAddSet} className="key h-16 w-12 shrink-0 text-xl" aria-label={t('+ Serie')}>+</button>
      </div>

      {current && (
        <div className="contents space-y-3">
          <LoadWheel
            label={t('Carico, {serie}', { serie: setLabel(sets, setIndex, true) })}
            value={current.weightKg}
            step={step}
            onChange={(v) => { if (v !== current.weightKg) onChange(setIndex, { weightKg: v }); }}
            onLive={onLiveLoad}
            extra={
              <Segmented
                label={t('Passo del carico per {name}', { name: exercise.name })}
                className="segmented-fit w-full max-w-72"
                value={step}
                onChange={(s) => { setStep(s); setWeightStep(exercise.name, s); }}
                options={WEIGHT_STEPS.map((s) => ({ value: s as number, label: decimalText(s) }))}
              />
            }
          />
          {holds ? (
            <NumberStepper label={t('Secondi')} unit="s" value={current.durationSec ?? 0} min={1} steps={[5, 15]} size="lg" plain onChange={(v) => onChange(setIndex, { durationSec: v })} />
          ) : (
            <NumberStepper label={p.isMax ? t('Ripetizioni (al massimo)') : t('Ripetizioni')} unit={t('rip')} value={current.reps} min={1} steps={[1]} size="lg" plain onChange={(v) => onChange(setIndex, { reps: v })} />
          )}
          {platesSlot}
          {!holds && <DropSets current={current} step={step} onChange={(drops) => onChange(setIndex, { drops })} />}
          {onToggleSides && !holds && <SidesSwitch on={isUnilateral(sets)} onToggle={onToggleSides} />}
          {noteSlot}
          <div className="cell-dock">
            <button
              type="button"
              onClick={next ?? onComplete}
              data-state={next || current.completed ? 'next' : undefined}
              className="cell-go"
            >
              {next ? <>{t('Prossimo esercizio')} <ChevronRight className="h-6 w-6" /></>
                : current.completed ? <><RotateCcw className="h-5 w-5" /> {t('{serie} fatta: aggiorna', { serie: setLabel(sets, setIndex) })}</>
                : <><Check className="h-6 w-6" strokeWidth={3} /> {t('Completa {serie}', { serie: setLabel(sets, setIndex, true) })}</>}
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button className="flex-1" icon={<ChevronLeft className="h-5 w-5" />} disabled={!onPrev} onClick={onPrev}>{t('Precedente')}</Button>
        <Button className="flex-1" disabled={!onNext} onClick={onNext}>{t('Successivo')} <ChevronRight className="h-5 w-5" /></Button>
      </div>
    </section>
  );
}

/** «2», oppure «2 sx» quando la serie è divisa per lato */
function shortLabel(sets: Props['sets'], i: number) {
  return setLabel(sets, i).replace(/^\D+/, '') || String(i + 1);
}
