import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Minus, Pencil, Plus } from '../ui/icons';
import { decimalText, parseTyped } from '../../lib/weightStep';
import { animateSpring, reducedMotion } from '../../lib/motion';
import { haptic } from '../../services/haptics';
import { useKeyboardClose } from '../../hooks/useKeyboardClose';
import { useHold } from './NumberStepper';
import { t } from '../../lib/i18n';

interface Props {
  label: string;
  value: number;
  step: number;
  onChange: (kg: number) => void;
  /** il carico sotto il segno mentre la striscia si muove; null quando si ferma */
  onLive?: (kg: number | null) => void;
  /** scelta del passo */
  extra?: ReactNode;
}

const CELL = 76;
const SHOWN = 9;
const MAX = 500;
const round = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Striscia del carico (tema Caselle): segue il dito, scivola con attrito e una molla la porta sullo scatto.
 * Toccando il numero al centro, o la matita, il carico si scrive con la tastiera.
 */
export function LoadWheel({ label, value, step, onChange, onLive, extra }: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(decimalText(value));
  const [editing, setEditing] = useState(false);
  const latest = useRef({ onChange, onLive });
  latest.current = { onChange, onLive };
  const wheel = useRef<Wheel | null>(null);

  useLayoutEffect(() => {
    const w = new Wheel(strip.current!, {
      live: (kg) => latest.current.onLive?.(kg),
      commit: (kg) => latest.current.onChange(kg)
    });
    wheel.current = w;
    return () => w.stop();
  }, []);
  useLayoutEffect(() => {
    wheel.current?.set(value, step);
  }, [value, step]);
  useEffect(() => {
    if (!editing) setText(decimalText(value));
  }, [value, editing]);

  useKeyboardClose(editing, input);

  const commit = () => {
    setEditing(false);
    const n = parseTyped(text);
    if (n !== undefined) onChange(round(clamp(n, 0, 9999)));
    else setText(decimalText(value));
  };
  const onKey = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 4, PageDown: -4 }[e.key];
    if (!by) return;
    e.preventDefault();
    wheel.current?.nudge(by);
  };

  // dito fermo: passi a ripetizione, come negli altri temi (al limite la striscia cede da sola)
  const minus = useHold(() => wheel.current?.nudge(-1) ?? false, () => false, () => undefined);
  const plus = useHold(() => wheel.current?.nudge(1) ?? false, () => false, () => undefined);

  return (
    <div className="tile p-3.5">
      <div className="flex min-h-11 items-center gap-2">
        <span className="shrink-0 pl-1 text-base font-semibold" aria-hidden="true">{t('Carico')}</span>
        <span className="flex min-w-0 flex-1 justify-end">{extra}</span>
        <button type="button" onClick={() => input.current?.focus()} aria-label={t('Scrivi')} className="key inline-flex h-11 w-11 shrink-0 items-center justify-center">
          <Pencil className="h-4.5 w-4.5" />
        </button>
      </div>
      <div className="relative -mx-3.5 my-2.5">
        <div
          ref={strip}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={MAX}
          aria-valuenow={value}
          aria-valuetext={`${decimalText(value)} kg`}
          className="cell-wheel"
          onKeyDown={onKey}
          onPointerDown={(e) => wheel.current?.grab(e)}
          onPointerMove={(e) => wheel.current?.drag(e)}
          onPointerUp={(e) => { if (wheel.current?.release(e) === 'edit') input.current?.focus(); }}
          onPointerCancel={(e) => { wheel.current?.release(e); }}
        >
          {Array.from({ length: SHOWN }, (_, i) => <span key={i} aria-hidden="true" />)}
        </div>
        <input
          ref={input}
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          aria-label={t('{label} in {unit}', { label, unit: 'kg' })}
          value={text}
          onFocus={(e) => { setEditing(true); e.target.select(); }}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className="cell-wheel-input"
        />
      </div>
      <div className="cell-keys">
        <button type="button" {...minus} aria-label={t('Togli {n} {unit}', { n: decimalText(step), unit: 'kg' })}><Minus className="h-6 w-6" /></button>
        <button type="button" {...plus} aria-label={t('Aggiungi {n} {unit}', { n: decimalText(step), unit: 'kg' })}><Plus className="h-6 w-6" /></button>
      </div>
    </div>
  );
}

/** Movimento della striscia. Le posizioni sono in scatti, a partire da `base`: ogni carico scritto a mano resta possibile. */
class Wheel {
  private readonly cells: HTMLElement[];
  private base = 0;
  private step = 1;
  private pos = 0;
  private speed = 0;
  private goal = 0;
  /** costante dell'attrito (s) finché la striscia scivola; 0 = la porta la molla */
  private slide = 0;
  private last = 0;
  private raf = 0;
  private notch = 0;
  private hitEdge = false;
  private touch: { x: number; from: number; at: number; lastX: number; moved: number } | null = null;

  constructor(private readonly el: HTMLElement, private readonly out: { live: (kg: number | null) => void; commit: (kg: number) => void }) {
    this.cells = [...el.children] as HTMLElement[];
  }

  private lo() { return -Math.floor(this.base / this.step + 1e-6); }
  private hi() { return Math.max(0, Math.floor((MAX - this.base) / this.step + 1e-6)); }
  private kg(notch: number) { return round(this.base + notch * this.step); }

  /** Valore deciso fuori (altra serie, numero scritto): se è già quello d'arrivo la striscia continua la sua corsa. */
  set(kg: number, step: number) {
    if (step === this.step && kg === this.kg(this.goal) && !this.touch) {
      this.place();
      return;
    }
    const known = this.last !== 0 || this.cells[0].textContent !== '';
    this.stop();
    this.base = kg;
    this.step = step;
    this.pos = this.goal = this.speed = this.slide = this.notch = 0;
    this.place();
    if (known) this.fan();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
  }

  /** `false` se è già al limite */
  nudge(by: number): boolean {
    const next = Math.round(this.goal) + by;
    const inside = next >= this.lo() && next <= this.hi();
    this.hitEdge = false;
    if (!inside) this.speed = by * 9;
    this.go(clamp(next, this.lo(), this.hi()));
    return inside;
  }

  grab(e: PointerEvent) {
    if (e.button !== 0) return;
    this.el.setPointerCapture(e.pointerId);
    this.stop();
    this.touch = { x: e.clientX, from: this.pos, at: e.timeStamp, lastX: e.clientX, moved: 0 };
    this.speed = this.slide = 0;
    this.hitEdge = false;
  }

  drag(e: PointerEvent) {
    const f = this.touch;
    if (!f) return;
    let p = f.from - (e.clientX - f.x) / CELL;
    const lo = this.lo();
    const hi = this.hi();
    if (p < lo || p > hi) {
      // oltre il limite la striscia cede sempre meno
      const edge = p < lo ? lo : hi;
      const over = p - edge;
      p = edge + Math.sign(over) * (1 - 1 / (Math.abs(over) * 0.55 + 1)) * 1.6;
      this.bumpEdge();
    } else this.hitEdge = false;
    const dt = (e.timeStamp - f.at) / 1000;
    if (dt > 0) this.speed = this.speed * 0.4 + (0.6 * -(e.clientX - f.lastX)) / CELL / dt;
    f.at = e.timeStamp;
    f.lastX = e.clientX;
    f.moved = Math.max(f.moved, Math.abs(e.clientX - f.x));
    this.pos = p;
    this.place();
    this.feel();
  }

  /** Dito alzato. 'edit' = tocco sul numero al centro. */
  release(e: PointerEvent): 'edit' | void {
    const f = this.touch;
    if (!f) return;
    this.touch = null;
    if (e.timeStamp - f.at > 80) this.speed = 0;
    if (f.moved < 6) {
      this.speed = 0;
      const box = this.el.getBoundingClientRect();
      const by = e.type === 'pointerup' ? Math.round((e.clientX - box.left - box.width / 2) / CELL) : 0;
      this.go(clamp(Math.round(this.pos) + by, this.lo(), this.hi()));
      return e.type === 'pointerup' && by === 0 ? 'edit' : undefined;
    }
    this.speed = this.pos < this.lo() || this.pos > this.hi() ? 0 : clamp(this.speed, -40, 40);
    const free = this.pos + this.speed * 0.2;
    const goal = clamp(Math.round(free), this.lo(), this.hi());
    const way = goal - this.pos;
    // a fine corsa arriva con la sua velocità e rimbalza; altrimenti l'attrito la ferma sullo scatto
    const slide = Math.abs(this.speed) > 4 && way * this.speed > 0 && Math.abs(way) > 0.6 && goal === Math.round(free) ? way / this.speed : 0;
    this.go(goal, slide);
  }

  /** L'arrivo è già deciso: il carico si salva subito, così «Completa» prende sempre quello giusto. */
  private go(goal: number, slide = 0) {
    this.goal = goal;
    this.slide = slide;
    this.out.commit(this.kg(goal));
    if (!this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private readonly frame = (now: number) => {
    this.raf = 0;
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.034) : 0.016;
    this.last = now;
    if (reducedMotion()) {
      this.pos = this.goal;
      this.speed = 0;
    } else if (this.slide) {
      const left = Math.exp(-dt / this.slide);
      this.pos = this.goal + (this.pos - this.goal) * left;
      this.speed = (this.goal - this.pos) / this.slide;
      if (Math.abs(this.goal - this.pos) < 0.8) this.slide = 0;
    } else {
      const h = dt / 4;
      for (let n = 0; n < 4; n++) {
        this.speed += (380 * (this.goal - this.pos) - 2 * (this.hitEdge ? 0.5 : 0.6) * Math.sqrt(380) * this.speed) * h;
        this.pos += this.speed * h;
      }
    }
    if (this.pos < this.lo() - 0.12 || this.pos > this.hi() + 0.12) this.bumpEdge();
    const still = Math.abs(this.pos - this.goal) < 0.002 && Math.abs(this.speed) < 0.02;
    if (still) {
      this.pos = this.goal;
      this.speed = this.slide = 0;
    }
    this.place();
    this.feel();
    if (still) this.out.live(null);
    else this.raf = requestAnimationFrame(this.frame);
  };

  private bumpEdge() {
    if (this.hitEdge) return;
    this.hitEdge = true;
    haptic('limit');
  }

  /** Uno scatto a ogni carico che passa sotto il segno, più netto quando la striscia corre. */
  private feel() {
    const k = clamp(Math.round(this.pos), this.lo(), this.hi());
    if (k === this.notch) return;
    this.notch = k;
    haptic('step', Math.min(1, Math.abs(this.speed) / 20));
    this.out.live(this.kg(k));
  }

  private place() {
    const near = Math.round(this.pos);
    const half = (SHOWN - 1) / 2;
    for (let k = near - half; k <= near + half; k++) {
      const el = this.cells[((k % SHOWN) + SHOWN) % SHOWN];
      const off = k - this.pos;
      const inside = k >= this.lo() && k <= this.hi();
      el.style.visibility = inside ? '' : 'hidden';
      if (!inside) continue;
      const close = Math.max(0, 1 - Math.abs(off));
      const text = decimalText(this.kg(k));
      if (el.textContent !== text) el.textContent = text;
      el.style.transform = `translateX(${off * CELL}px) scale(${0.9 + 0.1 * close})`;
      el.style.setProperty('--near', `${Math.round(close * 100)}%`);
    }
  }

  /** Numeri nuovi: si aprono dal centro. */
  private fan() {
    this.cells.forEach((el) => {
      const off = Math.abs(parseFloat(/translateX\((-?[\d.]+)/.exec(el.style.transform)?.[1] ?? '999')) / CELL;
      if (off > 0.5 && off < 3.5) animateSpring(el, [{ scale: '0.75', opacity: 0 }, { scale: '1', opacity: 1 }], 'normal', { delay: off * 35 });
    });
  }
}
