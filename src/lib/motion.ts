/**
 * Movimento di Ferro: molle con rigidezza e smorzamento, come nelle linee guida di Google (Material 3 Expressive).
 * Le molle diventano curve CSS `linear()`, che girano fuori dal thread della pagina; dove `linear()` manca restano
 * le curve di riserva scritte in index.css. Colori e trasparenze non rimbalzano mai.
 */
export interface Spring { stiffness: number; damping: number }

export const SPRINGS = {
  /** pressioni, interruttori, caselle: rapida, con un rimbalzo visibile */
  fast: { stiffness: 800, damping: 0.6 },
  /** pannelli, timer, avvisi */
  normal: { stiffness: 380, damping: 0.8 }
} as const satisfies Record<string, Spring>;
export type SpringName = keyof typeof SPRINGS;

const FALLBACK: Record<SpringName, string> = {
  fast: 'cubic-bezier(0.42, 1.67, 0.21, 0.9)',
  normal: 'cubic-bezier(0.38, 1.21, 0.22, 1)'
};
export const EFFECTS_EASING = 'cubic-bezier(0.34, 0.8, 0.34, 1)';

/** Posizione (da 0 a 1) di una molla smorzata dopo `sec` secondi. */
export function springAt({ stiffness, damping }: Spring, sec: number): number {
  const w = Math.sqrt(stiffness);
  if (damping >= 1) return 1 - Math.exp(-w * sec) * (1 + w * sec);
  const wd = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w * sec) * (Math.cos(wd * sec) + ((damping * w) / wd) * Math.sin(wd * sec));
}

/** Millisecondi dopo cui la molla resta entro lo 0,2% dall'arrivo. */
export function springDuration(s: Spring): number {
  for (let ms = 2000; ms > 0; ms -= 5) if (Math.abs(springAt(s, ms / 1000) - 1) > 0.002) return ms + 5;
  return 0;
}

/** La molla come funzione CSS `linear()`. */
export function springEasing(s: Spring, points = 32): string {
  const total = springDuration(s) / 1000;
  const values = Array.from({ length: points + 1 }, (_, i) => (i === 0 ? 0 : i === points ? 1 : Math.round(springAt(s, (total * i) / points) * 1000) / 1000));
  return `linear(${values.join(', ')})`;
}

const hasLinear = () => typeof CSS !== 'undefined' && !!CSS.supports?.('transition-timing-function', 'linear(0, 1)');
const timing = {} as Record<SpringName, { easing: string; duration: number }>;
/** Curva e durata di una molla, per `element.animate` */
export const spring = (name: SpringName) =>
  (timing[name] ??= { easing: hasLinear() ? springEasing(SPRINGS[name]) : FALLBACK[name], duration: springDuration(SPRINGS[name]) });

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Anima un elemento, tranne quando l'utente ha chiesto meno movimento. */
export function animate(el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  if (!el || typeof el.animate !== 'function' || reducedMotion()) return null;
  return el.animate(frames, options);
}
export const animateSpring = (el: Element | null | undefined, frames: Keyframe[], name: SpringName = 'normal', extra: KeyframeAnimationOptions = {}) =>
  animate(el, frames, { ...spring(name), fill: 'backwards', ...extra });

/** Colpo di gomma su un elemento appena cambiato (serie fatta, esercizio finito). */
export const pop = (el: Element | null | undefined, from = 0.82) => animateSpring(el, [{ scale: String(from) }, { scale: '1' }], 'fast');

/** Quanto si schiaccia un pulsante: pochi pixel, quindi in proporzione meno quelli larghi. */
export const pressScale = (width: number) => Math.max(0.9, 1 - 6 / Math.max(width, 1));

const PRESS_MS = 90;
/** Un tocco velocissimo si deve vedere lo stesso */
const MIN_PRESS_MS = 110;

/**
 * Pressione dei pulsanti in tutta l'app: scendono subito sotto il dito e tornano su con una molla.
 * Se il tocco diventa uno scorrimento il pulsante torna su subito.
 */
function installPress() {
  let el: HTMLElement | null = null;
  let since = 0;
  let down: Animation | null = null;
  const up = (wait: boolean) => {
    if (!el) return;
    const target = el;
    const press = down;
    el = down = null;
    const release = () => {
      const from = getComputedStyle(target).scale;
      press?.cancel();
      if (from && from !== 'none') animateSpring(target, [{ scale: from }, { scale: '1' }], 'fast');
    };
    const left = wait ? MIN_PRESS_MS - (performance.now() - since) : 0;
    if (left > 0) setTimeout(release, left);
    else release();
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    up(false);
    const target = (e.target as Element | null)?.closest?.<HTMLElement>('button, [role="button"], a.btn');
    if (!target || target.matches(':disabled')) return;
    el = target;
    since = performance.now();
    down = animate(target, [{ scale: String(pressScale(target.offsetWidth)) }], { duration: PRESS_MS, easing: EFFECTS_EASING, fill: 'forwards' });
  }, { passive: true });
  document.addEventListener('pointerup', () => up(true), { passive: true });
  document.addEventListener('pointercancel', () => up(false), { passive: true });
}

/** Da chiamare una volta all'avvio: molle come variabili CSS e pressione dei pulsanti. */
export function initMotion() {
  const root = document.documentElement;
  (Object.keys(SPRINGS) as SpringName[]).forEach((name) => {
    const { easing, duration } = spring(name);
    root.style.setProperty(`--spring-${name}`, easing);
    root.style.setProperty(`--spring-${name}-ms`, `${duration}ms`);
  });
  installPress();
}
