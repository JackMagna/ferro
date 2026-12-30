import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { Minus, Pencil, Plus } from '../ui/icons';
import { RollingText } from '../ui/RollingText';
import { decimalText, parseTyped } from '../../lib/weightStep';
import { EFFECTS_EASING, animate, animateSpring, reducedMotion } from '../../lib/motion';
import { countFrames, type CountFrame } from '../../lib/countUp';
import { haptic, hapticCount } from '../../services/haptics';
import { useKeyboardClose } from '../../hooks/useKeyboardClose';
import { t } from '../../lib/i18n';

interface Props {
  label: string;
  unit: string;
  value: number;
  onChange: (v: number) => void;
  steps: number[];
  min?: number;
  max?: number;
  decimals?: boolean;
  size?: 'xl' | 'lg';
  /** controllo accanto all'etichetta (es. il passo del carico) */
  extra?: ReactNode;
  /** tema Caselle: misure del riquadro del carico; l'unità la dice già l'etichetta e il numero resta al centro */
  plain?: boolean;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Valore grande con pulsanti rapidi. Toccando il numero (o «Scrivi») lo si scrive con la tastiera.
 * Pensato per l'uso con le mani sudate: bersagli di almeno 48px.
 */
export function NumberStepper({ label, unit, value, onChange, steps, min = 0, max = Infinity, decimals, size = 'xl', extra, plain }: Props) {
  const show = (v: number) => (decimals ? decimalText(v) : String(v));
  const [text, setText] = useState(show(value));
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) setText(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, editing, decimals]);

  useKeyboardClose(editing, input);

  const commit = () => {
    setEditing(false);
    const n = parseTyped(text);
    if (n !== undefined) onChange(Math.min(max, Math.max(min, decimals ? round(n) : Math.round(n))));
    else setText(show(value));
  };
  const number = useRef<HTMLSpanElement>(null);
  const { shown, countTo } = useCount(value);
  const { pull, release, nudge } = useEdge(number);
  const limit = (d: number) => Math.min(max, Math.max(min, round(value + d))) === value;
  /** Un passo; `false` se il valore è già al limite (il numero tira e torna indietro). */
  const bump = (d: number, press: Press = { kind: 'tap' }) => {
    if (limit(d)) {
      haptic('limit');
      if (press.kind === 'hold') pull(d);
      else if (press.kind === 'tap') nudge(d);
      return false;
    }
    const next = Math.min(max, Math.max(min, round(value + d)));
    const frames = press.kind === 'hold' ? [] : countFrames(shown ?? value, next, steps[0]);
    if (press.kind === 'hold') haptic('step', press.level);
    else if (frames.length) hapticCount(frames.map((f) => f.at));
    else haptic('tick');
    countTo(frames, next);
    onChange(next);
    return true;
  };
  const latest = useRef(bump);
  latest.current = bump;
  const holdMinus = useHold((press) => latest.current(-steps[0], press), () => limit(-steps[0]) && pull(-1), release);
  const holdPlus = useHold((press) => latest.current(steps[0], press), () => limit(steps[0]) && pull(1), release);
  const minus = [...steps].reverse();
  const stepText = (s: number) => (decimals ? decimalText(s) : String(s));

  return (
    <div className={`tile stepper rounded-2xl bg-ink ${plain ? 'p-3.5' : 'p-2.5 sm:p-4'}`}>
      <div className={`flex items-center justify-between gap-2 ${plain ? 'min-h-11' : 'min-h-8'}`}>
        <span className={plain ? 'pl-1 text-base font-semibold' : 'text-sm font-medium text-muted'}>{label}</span>
        <span className="flex items-center gap-1">
          {extra}
          {plain ? (
            <button type="button" onClick={() => input.current?.focus()} aria-label={t('Scrivi')} className="key inline-flex h-11 w-11 shrink-0 items-center justify-center">
              <Pencil className="h-4.5 w-4.5" />
            </button>
          ) : <button
            type="button"
            onClick={() => input.current?.focus()}
            className="relative inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm text-muted after:absolute after:inset-x-0 after:-bottom-1.5 after:-top-2.5 hover:text-chalk"
          >
            <Pencil className="h-3.5 w-3.5" />{t('Scrivi')}
          </button>}
        </span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <button type="button" {...holdMinus} aria-label={t('Togli {n} {unit}', { n: stepText(steps[0]), unit })} className="key inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-raised text-chalk">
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
                <RollingText text={show(shown ?? value)} value={shown ?? value} still={shown !== null} />
              </span>
            )}
          </span>
          {!plain && <span className="font-display text-xl font-semibold text-muted">{unit}</span>}
        </label>
        <button type="button" {...holdPlus} aria-label={t('Aggiungi {n} {unit}', { n: stepText(steps[0]), unit })} className="key inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-raised text-chalk">
          <Plus className="h-6 w-6" />
        </button>
      </div>
      {steps.length > 1 && (
        <div className="mt-2 grid grid-cols-4 gap-2">
          {[...minus.slice(0, -1).map((s) => -s), ...steps.slice(1)].map((d) => (
            <button key={d} type="button" onClick={() => bump(d)} className="key h-12 rounded-xl border border-line text-[15px] font-semibold tabular-nums text-muted hover:text-chalk">
              {d > 0 ? `+${stepText(d)}` : `−${stepText(-d)}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tocco breve, dito fermo che ripete, o clic che chiude una pressione cominciata al limite (il numero si è già mosso) */
type Press = { kind: 'tap' } | { kind: 'hold'; level: number } | { kind: 'pulled' };

const PULL_PX = 14;
const PULL_MS = 160;

/** Il limite cede: il numero segue la pressione di qualche pixel, resta teso finché il dito è giù e torna con una molla. */
function useEdge(number: RefObject<HTMLSpanElement | null>) {
  const held = useRef<{ press: Animation; dir: number } | null>(null);
  const release = () => {
    if (!held.current) return;
    const { press, dir } = held.current;
    held.current = null;
    // un tocco velocissimo si deve vedere lo stesso
    const quick = Number(press.currentTime ?? 0) < PULL_MS / 2;
    const from = number.current ? getComputedStyle(number.current).transform : 'none';
    press.cancel();
    if (quick) nudge(dir);
    else if (from !== 'none') animateSpring(number.current, [{ transform: from }, { transform: 'none' }], 'fast');
  };
  const pull = (dir: number) => {
    if (held.current) return;
    const press = animate(number.current, [{ transform: 'none' }, { transform: `translateX(${Math.sign(dir) * PULL_PX}px)` }], { duration: PULL_MS, easing: EFFECTS_EASING, fill: 'forwards' });
    if (press) held.current = { press, dir };
  };
  const nudge = (dir: number) => animateSpring(number.current, [{ transform: `translateX(${Math.sign(dir) * 10}px)` }, { transform: 'none' }], 'fast');
  return { pull, release, nudge };
}

/** Mentre conta, `shown` è il numero sullo schermo; il valore vero è già quello d'arrivo. */
function useCount(value: number) {
  const [shown, setShown] = useState<number | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const target = useRef(value);
  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => {
    // il valore è cambiato da fuori (altra serie, limite): niente conteggio verso un numero vecchio
    if (target.current !== value) {
      clear();
      setShown(null);
      target.current = value;
    }
  }, [value]);
  useEffect(() => {
    return () => timers.current.forEach(clearTimeout);
  }, []);
  const countTo = (frames: CountFrame[], to: number) => {
    clear();
    target.current = to;
    if (!frames.length || reducedMotion()) {
      setShown(null);
      return;
    }
    setShown(frames[0].value);
    timers.current = frames.slice(1).map((f, i) => setTimeout(() => setShown(i === frames.length - 2 ? null : f.value), f.at));
  };
  return { shown, countTo };
}

const HOLD_MS = 420;
/** Dito fermo: i primi passi sono distanziati, poi accelerano */
const repeatMs = (n: number) => Math.max(90, 200 - 22 * n);

/**
 * Tocco = un passo; dito fermo sul pulsante = passi a ripetizione, con scatti via via più corti e più netti.
 * Con la tastiera e i lettori di schermo resta un normale clic.
 */
export function useHold(step: (press: Press) => boolean, onDown: () => boolean | void, onUp: () => void) {
  const run = useRef(step);
  run.current = step;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const pulled = useRef(false);
  const stop = () => {
    clearTimeout(timer.current);
    onUp();
  };
  useEffect(() => {
    return () => clearTimeout(timer.current);
  }, []);
  const again = (n: number) => {
    held.current = true;
    if (run.current({ kind: 'hold', level: Math.min(1, n / 10) })) timer.current = setTimeout(() => again(n + 1), repeatMs(n));
  };
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      stop();
      held.current = false;
      pulled.current = onDown() !== false;
      timer.current = setTimeout(() => again(1), HOLD_MS);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    onClick: () => {
      // il clic che chiude una pressione lunga non aggiunge un passo in più
      if (!held.current) run.current({ kind: pulled.current ? 'pulled' : 'tap' });
      held.current = false;
      pulled.current = false;
    }
  };
}
