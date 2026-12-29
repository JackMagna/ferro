import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Minus, Plus, RefreshCw, RotateCcw, X } from '../ui/icons';
import type { ProgramExercise, SetEntry, SetLog } from '../../types';
import { describeExercisePrescription, exercisePrescription } from '../../lib/prescription';
import { formatLoad } from '../../lib/ids';
import { SECTION_LABELS } from '../../data/defaultProgram';
import { NumberStepper } from './NumberStepper';
import { RollingText } from '../ui/RollingText';
import { WEIGHT_STEPS, decimalText, getWeightStep, setWeightStep, stepButtons } from '../../lib/weightStep';
import { Button } from '../ui/Button';
import { useReveal } from '../../hooks/useReveal';
import { animateSpring, pop } from '../../lib/motion';
import { haptic } from '../../services/haptics';
import { t } from '../../lib/i18n';
import { SIDE_LABEL, dropsText, isUnilateral, nextDrop, setLabel } from '../../lib/setDetails';

export interface SetLoggerProps {
  exercise: ProgramExercise;
  week: number;
  sets: SetLog[];
  setIndex: number;
  lastTime: SetEntry[];
  onSelectSet: (i: number) => void;
  onChange: (i: number, patch: Partial<SetLog>) => void;
  onComplete: () => void;
  onAddSet: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  position: string;
  /** timer di recupero: sta sopra il pulsante, senza coprire nulla */
  restSlot?: ReactNode;
  /** tenute (plank, isometrie): secondi al posto delle ripetizioni */
  holds?: boolean;
  /** descrizione già pronta della prescrizione (per le tenute) */
  description?: string;
  /** divide le serie da fare in sinistro e destro, o le riunisce */
  onToggleSides?: () => void;
  /** nota della seduta e nota della volta scorsa */
  noteSlot?: ReactNode;
  /** carico proposto per oggi, sopra le serie */
  proposalSlot?: ReactNode;
  /** dischi per lato e riscaldamento, per gli esercizi con il bilanciere */
  platesSlot?: ReactNode;
  /** apre la scelta dell'esercizio da fare al posto di questo */
  onSwap?: () => void;
  /** nome dell'esercizio della scheda, se questo lo sostituisce */
  swappedFrom?: string;
  onUndoSwap?: () => void;
}

export function SetLogger({ exercise, week, sets, setIndex, lastTime, onSelectSet, onChange, onComplete, onAddSet, onPrev, onNext, position, restSlot, holds, description, onToggleSides, noteSlot, proposalSlot, platesSlot, onSwap, swappedFrom, onUndoSwap }: SetLoggerProps) {
  const current = sets[setIndex];
  // passo del carico di questo esercizio, ricordato sul dispositivo
  const [step, setStep] = useState(() => getWeightStep(exercise.name));
  useEffect(() => {
    setStep(getWeightStep(exercise.name));
  }, [exercise.name]);
  const prescription = exercise.weeks[week];
  const p = exercisePrescription(exercise, week);
  const allDone = sets.length > 0 && sets.every((s) => s.completed);

  const lastSummary = lastTimeText(lastTime, !!holds);
  const sides = isUnilateral(sets);

  // esercizio nuovo: la schermata arriva dal lato verso cui si va; serie appena fatta: la sua casella rimbalza
  const section = useRef<HTMLElement>(null);
  const tabs = useReveal<HTMLDivElement>('[aria-selected="true"]', `${exercise.id}|${setIndex}`);
  const seen = useRef({ position, id: exercise.id, sets });
  useEffect(() => {
    const before = seen.current;
    seen.current = { position, id: exercise.id, sets };
    if (before.id !== exercise.id) {
      const from = parseInt(position, 10) < parseInt(before.position, 10) ? -28 : 28;
      animateSpring(section.current, [{ transform: `translateX(${from}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }]);
    } else if (before.sets.length === sets.length) {
      sets.forEach((s, i) => { if (s.completed && !before.sets[i].completed) pop(tabs.current?.querySelectorAll('[role="tab"]')[i]); });
    }
  }, [exercise.id, position, sets, tabs]);

  return (
    <section ref={section} aria-labelledby="exercise-title" className="space-y-4">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span>{position}</span>
          <span aria-hidden="true">·</span>
          <span>{t(SECTION_LABELS[exercise.sectionType])}</span>
          <span aria-hidden="true">·</span>
          <span>{t('Recupero {time}', { time: exercise.restTimeSec >= 60 ? `${Math.round((exercise.restTimeSec / 60) * 10) / 10} min` : `${exercise.restTimeSec} s` })}</span>
        </div>
        <div className="flex items-start gap-2">
          <h2 id="exercise-title" className="min-w-0 flex-1 font-display text-2xl font-bold leading-tight sm:text-4xl">{exercise.name}</h2>
          {onSwap && (
            <button
              type="button"
              onClick={onSwap}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-muted hover:text-chalk"
              aria-label={t('Sostituisci {name} con un altro esercizio', { name: exercise.name })}
            >
              <RefreshCw className="h-4 w-4" /> {t('Sostituisci')}
            </button>
          )}
        </div>
        {swappedFrom && (
          <p className="text-sm text-muted">
            {t('Al posto di')} <span className="text-chalk/90">{swappedFrom}</span>
            {onUndoSwap && <> · <button type="button" onClick={onUndoSwap} className="font-semibold text-plate underline underline-offset-2">{t('Torna alla scheda')}</button></>}
          </p>
        )}
        <p className="text-lg">
          <span className="font-semibold text-plate">{prescription || '—'}</span>
          {prescription && <span className="text-muted"> ({description ?? describeExercisePrescription(exercise, week)})</span>}
        </p>
        {exercise.note && <p className="text-[15px] text-chalk/90">{exercise.note}</p>}
        {exercise.warmupNote && <p className="text-sm text-muted">{t('Prima: {note}', { note: exercise.warmupNote })}</p>}
        {lastSummary && <p className="text-sm text-muted">{t('Ultima volta:')} <span className="tabular-nums text-chalk/80">{lastSummary}</span></p>}
      </header>

      {proposalSlot}

      <div ref={tabs} role="tablist" aria-label={t('Serie')} className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {sets.map((s, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === setIndex}
            onClick={() => onSelectSet(i)}
            className={`flex h-14 min-w-[4.75rem] shrink-0 flex-col items-center justify-center rounded-xl border px-2 transition ${
              i === setIndex ? 'border-chalk bg-chalk text-ink' : s.completed ? 'border-go/50 text-go' : 'border-line text-muted'
            }`}
          >
            <span className="whitespace-nowrap text-sm font-semibold">{setLabel(sets, i)}</span>
            <span className="text-xs tabular-nums">
              {s.completed ? setAmount(s, !!holds) : holds ? `${s.durationSec ?? 0}"` : `${formatLoad(s.weightKg)} kg`}
              {s.drops?.length ? ` ↘${s.drops.length}` : ''}
            </span>
          </button>
        ))}
        <button type="button" onClick={onAddSet} className="h-14 shrink-0 rounded-xl border border-dashed border-line px-3 text-sm text-muted hover:text-chalk">
          {t('+ Serie')}
        </button>
      </div>
      {onToggleSides && !holds && <SidesSwitch className="-mt-2" on={sides} onToggle={onToggleSides} />}

      {/* dopo le serie: sui telefoni bassi il pulsante fisso, all'apertura, copriva le caselle */}
      {noteSlot}

      {current && (
        <div className="contents space-y-3">
          {/* «contents»: il pulsante fisso può salire fino al titolo dell'esercizio, così sui telefoni bassi si vede subito */}
          <NumberStepper
            label={t('Carico, {serie}', { serie: setLabel(sets, setIndex, true) })} unit="kg" value={current.weightKg} decimals steps={stepButtons(step)}
            onChange={(v) => onChange(setIndex, { weightKg: v })}
            extra={
              <label className="relative inline-flex h-8 items-center gap-1 text-sm text-muted">
                <span>{t('Passo')}</span>
                {/* il menu vero è trasparente e più alto della casella: 48 px da toccare senza allargare la riga */}
                <select
                  value={step}
                  onChange={(e) => { const s = Number(e.target.value); setStep(s); setWeightStep(exercise.name, s); }}
                  className="peer absolute inset-x-0 -bottom-1.5 -top-2.5 opacity-0"
                  aria-label={t('Passo del carico per {name}', { name: exercise.name })}
                >
                  {WEIGHT_STEPS.map((s) => <option key={s} value={s}>{decimalText(s)} kg</option>)}
                </select>
                <span aria-hidden="true" className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-raised px-2 font-semibold text-chalk peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-plate-text">
                  {decimalText(step)} kg <ChevronDown className="h-3.5 w-3.5 text-muted" />
                </span>
              </label>
            }
          />
          {holds ? (
            <NumberStepper label={t('Secondi')} unit="s" value={current.durationSec ?? 0} min={1} steps={[5, 15]} size="lg" onChange={(v) => onChange(setIndex, { durationSec: v })} />
          ) : (
            <NumberStepper label={p.isMax ? t('Ripetizioni (al massimo)') : t('Ripetizioni')} unit={t('rip')} value={current.reps} min={1} steps={[1]} size="lg" onChange={(v) => onChange(setIndex, { reps: v })} />
          )}
          {platesSlot}
          {!holds && <DropSets current={current} step={step} onChange={(drops) => onChange(setIndex, { drops })} />}
          {/* Resta sempre visibile sopra le barre in basso mentre si scorre */}
          <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+8.25rem)] z-20 -mx-4 bg-gradient-to-t from-ink from-70% to-transparent px-4 pb-1 pt-4 side:bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] [@media(max-height:500px)]:static">
            {restSlot}
            <Button
              block
              size="lg"
              variant={current.completed ? 'secondary' : 'primary'}
              icon={current.completed ? <RotateCcw className="h-5 w-5" /> : <Check className="h-6 w-6" strokeWidth={3} />}
              onClick={onComplete}
              className="h-16 font-display text-xl shadow-lg shadow-black/40"
            >
              {current.completed ? t('{serie} fatta: aggiorna', { serie: setLabel(sets, setIndex) }) : t('Completa {serie}', { serie: setLabel(sets, setIndex, true) })}
            </Button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button className="flex-1" icon={<ChevronLeft className="h-5 w-5" />} disabled={!onPrev} onClick={onPrev}>{t('Precedente')}</Button>
        <Button className="flex-1" variant={allDone ? 'primary' : 'secondary'} disabled={!onNext} onClick={onNext}>
          {t('Successivo')} <ChevronRight className="h-5 w-5" />
        </Button>
      </div>
    </section>
  );
}

/** «80×8», oppure «10 kg · 30"» per le tenute */
export const setAmount = (s: { weightKg: number; reps: number; durationSec?: number }, holds: boolean) =>
  holds ? `${s.weightKg ? `${formatLoad(s.weightKg)} kg · ` : ''}${s.durationSec ?? 0}"` : `${formatLoad(s.weightKg)}×${s.reps}`;

export function lastTimeText(list: SetEntry[], holds: boolean): string | null {
  if (!list.length) return null;
  return list.map((s) => [s.side ? SIDE_LABEL[s.side] : '', setAmount(s, holds), dropsText(s.drops, formatLoad)].filter(Boolean).join(' ')).join('  ');
}

export function SidesSwitch({ on, onToggle, className = '' }: { on: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => { haptic(on ? 'off' : 'on'); onToggle(); }}
      className={`switch-row inline-flex h-11 items-center gap-2 text-sm text-muted hover:text-chalk ${className}`}
    >
      <span className={`switch-track ${on ? 'is-on' : ''}`} aria-hidden="true"><span className="switch-thumb" /></span>
      {t('Per lato (sinistro e destro)')}
    </button>
  );
}

/** Scalate (dropset) della serie aperta */
export function DropSets({ current, step, onChange }: { current: SetLog; step: number; onChange: (drops: SetLog['drops']) => void }) {
  const drops = current.drops ?? [];
  const setDrops = (list: typeof drops) => onChange(list.length ? list : undefined);
  return (
    <div className="space-y-2">
      {drops.map((d, j) => (
        <div key={j} className="flex items-center gap-1 rounded-xl border border-line px-1.5 py-1" role="group" aria-label={t('Scalata {n}', { n: j + 1 })}>
          <span className="w-5 shrink-0 text-center text-plate" aria-hidden="true">↘</span>
          <MiniStepper
            label={t('Carico scalata {n}', { n: j + 1 })} value={d.weightKg} unit="kg" step={step} decimals
            onChange={(v) => setDrops(drops.map((x, k) => (k === j ? { ...x, weightKg: v } : x)))}
          />
          <span className="text-muted" aria-hidden="true">×</span>
          <MiniStepper
            label={t('Ripetizioni scalata {n}', { n: j + 1 })} value={d.reps} unit={t('rip')} step={1} min={1}
            onChange={(v) => setDrops(drops.map((x, k) => (k === j ? { ...x, reps: v } : x)))}
          />
          <button
            type="button"
            onClick={() => setDrops(drops.filter((_, k) => k !== j))}
            className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:text-stop"
            aria-label={t('Togli scalata {n}', { n: j + 1 })}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setDrops([...drops, nextDrop(drops[drops.length - 1] ?? current, step)])}
        className="h-11 rounded-xl border border-dashed border-line px-3 text-sm text-muted hover:text-chalk"
      >
        {t('+ Scalata (dropset)')}
      </button>
    </div>
  );
}

/** Numero piccolo con − e + (scalate del dropset): bersagli da 44px, valore scritto per intero. */
function MiniStepper({ label, value, unit, step, min = 0, decimals, onChange }: {
  label: string; value: number; unit: string; step: number; min?: number; decimals?: boolean; onChange: (v: number) => void;
}) {
  const bump = (d: number) => {
    const next = Math.max(min, Math.round((value + d) * 1000) / 1000);
    haptic(next === value ? 'limit' : 'tick');
    if (next !== value) onChange(next);
  };
  return (
    <div className="flex items-center" role="group" aria-label={label}>
      <button type="button" onClick={() => bump(-step)} className="inline-flex h-11 w-9 items-center justify-center rounded-lg text-muted hover:text-chalk" aria-label={t('{label}: meno {n}', { label, n: decimalText(step) })}>
        <Minus className="h-4 w-4" />
      </button>
      <span className="min-w-[3rem] text-center font-semibold tabular-nums" aria-live="polite">
        <RollingText text={decimals ? decimalText(value) : String(value)} value={value} /><span className="ml-0.5 text-xs font-normal text-muted">{unit}</span>
      </span>
      <button type="button" onClick={() => bump(step)} className="inline-flex h-11 w-9 items-center justify-center rounded-lg text-muted hover:text-chalk" aria-label={t('{label}: più {n}', { label, n: decimalText(step) })}>
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
