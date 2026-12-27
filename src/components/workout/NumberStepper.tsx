import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Minus, Pencil, Plus } from '../ui/icons';
import { RollingText } from '../ui/RollingText';
import { decimalText, parseTyped } from '../../lib/weightStep';
import { animateSpring } from '../../lib/motion';
import { haptic } from '../../services/haptics';
import { t } from '../../lib/i18n';

interface Props {
  label: string;
  unit: string;
  value: number;
  onChange: (v: number) => void;
  steps: number[];
  min?: number;
  decimals?: boolean;
  size?: 'xl' | 'lg';
  /** controllo accanto all'etichetta (es. il passo del carico) */
  extra?: ReactNode;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Valore grande con pulsanti rapidi. Toccando il numero (o «Scrivi») lo si scrive con la tastiera.
 * Pensato per l'uso con le mani sudate: bersagli di almeno 48px.
 */
export function NumberStepper({ label, unit, value, onChange, steps, min = 0, decimals, size = 'xl', extra }: Props) {
  const show = (v: number) => (decimals ? decimalText(v) : String(v));
  const [text, setText] = useState(show(value));
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) setText(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, editing, decimals]);

  const commit = () => {
    setEditing(false);
    const n = parseTyped(text);
    if (n !== undefined) onChange(Math.max(min, decimals ? round(n) : Math.round(n)));
    else setText(show(value));
  };
  const number = useRef<HTMLSpanElement>(null);
  /** Un passo; `false` se il valore è già al minimo (il numero tira e torna indietro). */
  const bump = (d: number, level = 0) => {
    const next = Math.max(min, round(value + d));
    if (next === value) {
      haptic('limit');
      animateSpring(number.current, [{ transform: 'translateX(-10px)' }, { transform: 'none' }], 'fast');
      return false;
    }
    haptic('tick', level);
    onChange(next);
    return true;
  };
  const latest = useRef(bump);
  latest.current = bump;
  const holdMinus = useHold((level) => latest.current(-steps[0], level));
  const holdPlus = useHold((level) => latest.current(steps[0], level));
  const minus = [...steps].reverse();
  const stepText = (s: number) => (decimals ? decimalText(s) : String(s));

  return (
    <div className="rounded-2xl bg-ink p-2.5 sm:p-4">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted">{label}</span>
        <span className="flex items-center gap-1">
          {extra}
          <button
            type="button"
            onClick={() => input.current?.focus()}
            className="relative inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm text-muted after:absolute after:inset-x-0 after:-bottom-1.5 after:-top-2.5 hover:text-chalk"
          >
            <Pencil className="h-3.5 w-3.5" />{t('Scrivi')}
          </button>
        </span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <button type="button" {...holdMinus} aria-label={t('Togli {n} {unit}', { n: stepText(steps[0]), unit })} className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-raised text-chalk">
          <Minus className="h-6 w-6" />
        </button>
        <label className="relative flex min-w-0 flex-1 items-baseline justify-center gap-1">
          <span className="sr-only">{t('{label} in {unit}', { label, unit })}</span>
          <span className="relative min-w-0 flex-1">
            <input
              ref={input}
              inputMode={decimals ? 'decimal' : 'numeric'}
              enterKeyHint="done"
              autoComplete="off"
              value={text}
              onFocus={(e) => { setEditing(true); e.target.select(); }}
              onChange={(e) => setText(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className={`w-full min-w-0 rounded-xl bg-transparent num-live text-center font-display font-bold leading-none outline-none focus:bg-raised focus:text-plate ${editing ? 'text-chalk' : 'text-transparent'} ${size === 'xl' ? 'text-5xl sm:text-7xl' : 'text-4xl sm:text-5xl'}`}
            />
            {/* le cifre che scorrono stanno sopra il campo; mentre si scrive si vede il campo vero */}
            {!editing && (
              <span ref={number} aria-hidden="true" className={`pointer-events-none absolute inset-0 flex items-center justify-center num-live font-display font-bold leading-none text-chalk ${size === 'xl' ? 'text-5xl sm:text-7xl' : 'text-4xl sm:text-5xl'}`}>
                <RollingText text={show(value)} value={value} />
              </span>
            )}
          </span>
          <span className="font-display text-xl font-semibold text-muted">{unit}</span>
        </label>
        <button type="button" {...holdPlus} aria-label={t('Aggiungi {n} {unit}', { n: stepText(steps[0]), unit })} className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-raised text-chalk">
          <Plus className="h-6 w-6" />
        </button>
      </div>
      {steps.length > 1 && (
        <div className="mt-2 grid grid-cols-4 gap-2">
          {[...minus.slice(0, -1).map((s) => -s), ...steps.slice(1)].map((d) => (
            <button key={d} type="button" onClick={() => bump(d)} className="h-12 rounded-xl border border-line text-[15px] font-semibold tabular-nums text-muted hover:text-chalk">
              {d > 0 ? `+${stepText(d)}` : `−${stepText(-d)}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const HOLD_MS = 420;
const REPEAT_MS = 110;

/**
 * Tocco = un passo; dito fermo sul pulsante = passi a ripetizione, con scatti via via più forti.
 * Con la tastiera e i lettori di schermo resta un normale clic.
 */
function useHold(step: (level: number) => boolean) {
  const run = useRef(step);
  run.current = step;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => {
    return () => clearTimeout(timer.current);
  }, []);
  const again = (n: number) => {
    held.current = true;
    if (run.current(Math.min(1, n / 12))) timer.current = setTimeout(() => again(n + 1), REPEAT_MS);
  };
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      stop();
      held.current = false;
      timer.current = setTimeout(() => again(1), HOLD_MS);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    onClick: () => {
      // il clic che chiude una pressione lunga non aggiunge un passo in più
      if (!held.current) run.current(0);
      held.current = false;
    }
  };
}
