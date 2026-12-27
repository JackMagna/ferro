import { MIN_COLS, ROWS, cellsFor, pairRow } from '../../lib/cells';
import { reducedMotion } from '../../lib/motion';

/** Una casella accesa: posizione e grandezza seguono una molla, il colore cambia senza rimbalzo. */
interface Lit {
  y: number;
  x: number; vx: number; goalX: number; nextX: number;
  size: number; vSize: number; goalSize: number; nextSize: number;
  /** attesa prima di muoversi (s) */
  wait: number;
  heat: number; goalHeat: number; heatWait: number;
  /** attesa prima del saltello (s), −1 se non ce n'è uno */
  pulse: number;
}

const COLORS = { cell: '--color-raised', spent: '--cell-spent', ink: '--color-chalk', hot: '--color-plate' } as const;
type ColorName = keyof typeof COLORS;
type RGB = [number, number, number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** Durante il recupero il fondo si riempie piano: dieci disegni al secondo bastano e non scaldano il telefono */
const FILL_MS = 100;

/**
 * Riquadro del tema Caselle: una griglia in cui il numero è fatto di caselle accese. Quando cambia, ogni casella
 * scorre lungo la sua riga; durante il recupero il fondo si riempie da sinistra a destra.
 */
export class CellDisplay {
  private readonly cx: CanvasRenderingContext2D;
  private lit: Lit[] = [];
  private text = '';
  private heat = 0;
  private spent = 0;
  private last = 0;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private width = 0;
  private cols = MIN_COLS;
  private unit = 0;
  private colors: Partial<Record<ColorName, RGB>> = {};
  /** 0 aperto, 1 ristretto */
  private fold = 0;
  private rest: { endAt: number; total: number } | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly open: number, private readonly closed: number) {
    this.cx = canvas.getContext('2d')!;
  }

  /** Larghezza del riquadro ristretto occupata dalle caselle */
  get foldedWidth() { return this.cols * SMALL; }

  resize(width: number) {
    if (!width) return;
    if (width === this.width) {
      // la sezione è tornata in vista: riprende da dov'è arrivato il recupero
      this.kick();
      return;
    }
    this.width = width;
    this.unit = Math.min(16, (width - 30) / MIN_COLS, (this.open - 78) / ROWS);
    const cols = Math.max(MIN_COLS, Math.floor((width - 28) / this.unit));
    if (cols !== this.cols) {
      this.cols = cols;
      this.lit = [];
      const text = this.text;
      this.text = '';
      if (text) this.show(text);
    }
    this.draw();
  }

  setFold(fold: number) {
    if (fold === this.fold) return;
    this.fold = fold;
    this.draw();
  }

  setRest(rest: { endAt: number; total: number } | null) {
    this.rest = rest;
    this.kick();
  }

  recolor() {
    this.colors = {};
    this.kick();
  }

  show(text: string) {
    if (text === this.text) return;
    const first = !this.text;
    // il conto alla rovescia cambia tutto insieme, gli altri numeri riga dopo riga
    const tick = text.includes(':') && this.text.includes(':');
    this.text = text;
    const cells = cellsFor(text, this.cols);
    for (let y = 0; y < ROWS; y++) {
      const before = this.lit.filter((p) => p.y === y && p.nextSize).sort((a, b) => a.nextX - b.nextX);
      const after = cells.filter((c) => c.y === y).map((c) => c.x).sort((a, b) => a - b);
      const pairs = pairRow(before.map((p) => p.nextX), after);
      const kept = new Set(pairs.map(([i]) => i));
      const placed = new Set(pairs.map(([, j]) => j));
      const delay = tick ? 0 : y * 0.012;
      for (const [i, j] of pairs) {
        if (before[i].nextX !== after[j]) {
          before[i].nextX = after[j];
          before[i].wait = delay;
        }
      }
      before.forEach((p, i) => {
        if (!kept.has(i)) {
          p.nextSize = 0;
          p.wait = delay;
        }
      });
      after.forEach((x, j) => {
        if (placed.has(j)) return;
        this.lit.push({
          y, x, vx: 0, goalX: x, nextX: x, size: 0, vSize: 0, goalSize: 0, nextSize: 1,
          wait: first ? x * 0.014 + y * 0.01 : delay + 0.05,
          heat: this.heat, goalHeat: this.heat, heatWait: 0, pulse: -1
        });
      });
    }
    this.kick();
  }

  /** Arancione per i record e la fine del recupero: il colore attraversa il numero da sinistra a destra. */
  warm(on: boolean) {
    const heat = on ? 1 : 0;
    if (heat === this.heat) return;
    this.heat = heat;
    for (const p of this.lit) p.heatWait = p.x * 0.014;
    this.kick();
  }

  pulse() {
    for (const p of this.lit) p.pulse = p.x * 0.014;
    this.kick();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
  }

  private kick() {
    clearTimeout(this.timer);
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private wantedFill() {
    return this.rest ? clamp(1 - (this.rest.endAt - Date.now()) / 1000 / Math.max(1, this.rest.total)) : 0;
  }

  private readonly frame = (now: number) => {
    this.raf = 0;
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.034) : 0.016;
    this.last = now;
    const fill = this.wantedFill();
    let live = false;
    if (reducedMotion()) {
      for (const p of this.lit) {
        p.x = p.goalX = p.nextX;
        p.size = p.goalSize = p.nextSize;
        p.vx = p.vSize = p.wait = 0;
        p.heat = p.goalHeat = this.heat;
        p.pulse = -1;
      }
      this.spent = fill;
    } else {
      this.spent += (fill - this.spent) * Math.min(1, dt * 9);
      if (Math.abs(fill - this.spent) < 0.006) this.spent = fill;
      else live = true;
      for (const p of this.lit) live = this.move(p, dt) || live;
    }
    this.lit = this.lit.filter((p) => p.nextSize || p.goalSize || p.size > 0.02);
    this.draw();
    if (live) this.kick();
    else {
      this.last = 0;
      if (this.rest && fill < 1 && this.canvas.offsetWidth) this.timer = setTimeout(() => this.kick(), FILL_MS);
    }
  };

  /** Un passo della casella; `true` se si muove ancora. */
  private move(p: Lit, dt: number): boolean {
    let live = false;
    if (p.goalX !== p.nextX || p.goalSize !== p.nextSize) {
      p.wait -= dt;
      if (p.wait <= 0) {
        p.goalX = p.nextX;
        p.goalSize = p.nextSize;
      } else live = true;
    }
    if (p.goalHeat !== this.heat) {
      p.heatWait -= dt;
      if (p.heatWait <= 0) p.goalHeat = this.heat;
      live = true;
    }
    if (p.pulse >= 0) {
      p.pulse -= dt;
      if (p.pulse < 0) p.vSize += 6;
      live = true;
    }
    p.heat += (p.goalHeat - p.heat) * Math.min(1, dt * 18);
    if (Math.abs(p.heat - p.goalHeat) < 0.02) p.heat = p.goalHeat;
    const h = dt / 4;
    for (let n = 0; n < 4; n++) {
      p.vx += (420 * (p.goalX - p.x) - 2 * 0.7 * Math.sqrt(420) * p.vx) * h;
      p.x += p.vx * h;
      const k = p.goalSize ? 800 : 1600;
      p.vSize += (k * (p.goalSize - p.size) - 2 * (p.goalSize ? 0.6 : 1) * Math.sqrt(k) * p.vSize) * h;
      p.size += p.vSize * h;
    }
    if (Math.abs(p.x - p.goalX) < 0.004 && Math.abs(p.vx) < 0.03) {
      p.x = p.goalX;
      p.vx = 0;
    }
    if (Math.abs(p.size - p.goalSize) < 0.004 && Math.abs(p.vSize) < 0.03) {
      p.size = p.goalSize;
      p.vSize = 0;
    }
    return live || p.x !== p.goalX || p.size !== p.goalSize || p.heat !== p.goalHeat;
  }

  /** Cifre e griglia si riducono insieme, come un pezzo solo. */
  private draw() {
    if (!this.width) return;
    const { canvas, cx, width, open, closed, fold, cols } = this;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(width * dpr);
    const h = Math.round(open * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, width, open);
    const early = clamp((fold - 0.08) / 0.5);
    const margin = (closed - SMALL * ROWS) / 2;
    const top = lerp(14, margin, fold);
    const foot = lerp(open - 14 - this.unit * ROWS, margin, early * early * (3 - 2 * early));
    const unit = Math.min(this.unit, (lerp(open, closed, fold) - top - foot) / ROWS);
    const shrink = clamp((this.unit - unit) / (this.unit - SMALL));
    const left = lerp((width - this.unit * cols + 2) / 2, 16, shrink);
    const size = unit - lerp(2, 1, shrink);
    const put = (x: number, y: number, scale: number) => {
      const edge = Math.max(0, size * scale);
      const inset = (size - edge) / 2;
      const px = left + x * unit + inset;
      const py = top + y * unit + inset;
      // roundRect manca nelle WebView più vecchie
      if (cx.roundRect) cx.roundRect(px, py, edge, edge, edge * 0.2);
      else cx.rect(px, py, edge, edge);
    };
    const total = cols * ROWS;
    const filled = this.spent * total;
    const full = Math.min(total, Math.floor(filled));
    const run = (from: number, to: number, color: RGB) => {
      cx.fillStyle = css(color);
      cx.beginPath();
      for (let i = from; i < to; i++) put(Math.floor(i / ROWS), i % ROWS, 1);
      cx.fill();
    };
    run(0, full, this.color('spent'));
    run(full + 1, total, this.color('cell'));
    if (full < total) run(full, full + 1, mix(this.color('cell'), this.color('spent'), filled - full));
    // le caselle dello stesso colore in un disegno solo
    for (const warm of [0, 1]) {
      const same = this.lit.filter((p) => p.heat === warm && p.size > 0.01);
      if (!same.length) continue;
      cx.fillStyle = css(this.color(warm ? 'hot' : 'ink'));
      cx.beginPath();
      for (const p of same) put(p.x, p.y, p.size);
      cx.fill();
    }
    for (const p of this.lit) {
      if (p.heat === 0 || p.heat === 1 || p.size <= 0.01) continue;
      cx.fillStyle = css(mix(this.color('ink'), this.color('hot'), p.heat));
      cx.beginPath();
      put(p.x, p.y, p.size);
      cx.fill();
    }
  }

  private color(name: ColorName): RGB {
    return (this.colors[name] ??= readColor(getComputedStyle(this.canvas).getPropertyValue(COLORS[name]).trim()));
  }
}

/** Lato di una casella (spazio compreso) nel riquadro ristretto */
const SMALL = 5.6;
const css = ([r, g, b]: RGB) => `rgb(${r},${g},${b})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(lerp(a[i], b[i], t))) as RGB;
const readColor = (hex: string): RGB => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [128, 128, 128];
};
