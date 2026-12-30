import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { CellDisplay } from './cellDisplay';
import { cellClock, cellNumber } from '../../lib/cells';
import { animate, animateSpring, reducedMotion } from '../../lib/motion';
import { t } from '../../lib/i18n';

export interface CellPanelHandle {
  /** il carico mentre la striscia scorre; null = quello della serie */
  live: (kg: number | null) => void;
}

export interface CellRecord { key: number; weightKg: number; reps: number }

interface Props {
  /** ciò che si legge nel riquadro quando non c'è recupero: carico, secondi o minuti */
  value: string;
  /** «Carico in kg, serie 2» */
  caption: string;
  /** «Serie 2 di 4»: nel riquadro ristretto */
  short: string;
  exerciseName: string;
  /** una riga di caselle per esercizio: true = serie fatta */
  groups: boolean[][];
  activeGroup: number;
  activeCell: number;
  done: number;
  total: number;
  rest: { key: number; endAt: number; total: number } | null;
  record: CellRecord | null;
}

const OPEN = 218;
export const CLOSED = 64;
/** Sotto questa altezza il riquadro grande lascerebbe la striscia del carico sotto il pulsante «Completa serie» */
const heightFor = (screen: number) => (screen < 760 ? 144 : screen < 800 ? 160 : screen < 860 ? 184 : OPEN);
/** Quanto resta il carico nel riquadro se lo si cambia durante il recupero */
const PEEK_MS = 1300;

/**
 * Riquadro in alto del tema Caselle: carico della serie, conto del recupero, record e scheda di oggi (una casella
 * per serie). Resta in vista mentre si scorre, restringendosi.
 */
export const CellPanel = forwardRef<CellPanelHandle, Props>(function CellPanel(props, handle) {
  const { value, caption, short, exerciseName, groups, activeGroup, activeCell, done, total, rest, record } = props;
  const [open] = useState(() => heightFor(window.innerHeight));
  const [live, setLive] = useState<number | null>(null);
  const [peek, setPeek] = useState(false);
  const left = useCountdown(rest);
  const resting = rest !== null;

  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const look = () => {
    clearTimeout(peekTimer.current);
    setPeek(true);
    peekTimer.current = setTimeout(() => setPeek(false), PEEK_MS);
  };
  useImperativeHandle(handle, () => ({
    live: (kg) => {
      setLive(kg);
      look();
    }
  }), []);
  useEffect(() => {
    return () => clearTimeout(peekTimer.current);
  }, []);
  // cambia il carico o la serie durante il recupero: lo si fa vedere un momento. Un recupero nuovo ha la precedenza.
  const seen = useRef({ value, rest: rest?.key });
  useEffect(() => {
    const before = seen.current;
    seen.current = { value, rest: rest?.key };
    if (before.rest !== rest?.key) setPeek(false);
    else if (before.value !== value) look();
  }, [value, rest?.key]);

  const showLoad = !!record || !resting || peek;
  const text = record ? cellNumber(record.weightKg) : showLoad ? (live !== null ? cellNumber(live) : value) : cellClock(left);
  const hot = !!record || (!showLoad && left <= 10);
  const label = record
    ? t('Nuovo record, {load} kg × {reps}', { load: cellNumber(record.weightKg), reps: record.reps })
    : showLoad ? caption : left === 0 ? t('Recupero finito. Torna sotto.') : left <= 10 ? t('Preparati') : t('Recupero');

  const sentinel = useRef<HTMLDivElement>(null);
  const stick = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  const mini = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const display = useRef<CellDisplay | null>(null);

  useLayoutEffect(() => {
    const d = new CellDisplay(canvas.current!, open, CLOSED);
    display.current = d;
    const themes = new MutationObserver(() => d.recolor());
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-mode', 'data-accent'] });
    const fold = foldOnScroll({ open, sentinel: sentinel.current!, stick: stick.current!, box: box.current!, back: back.current!, details: details.current!, mini: mini.current!, onFold: (v) => d.setFold(v) });
    const size = () => {
      d.resize(box.current!.clientWidth);
      mini.current!.style.left = `${d.foldedWidth + 28}px`;
      fold.update();
    };
    size();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(size);
    watch?.observe(box.current!);
    return () => {
      themes.disconnect();
      watch?.disconnect();
      fold.stop();
      d.destroy();
      display.current = null;
    };
  }, [open]);

  useLayoutEffect(() => { display.current?.show(text); }, [text]);
  useLayoutEffect(() => { display.current?.warm(hot); }, [hot]);
  useLayoutEffect(() => {
    display.current?.setRest(rest && { endAt: rest.endAt, total: rest.total });
  }, [rest?.key, rest?.endAt, rest?.total]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = resting && left === 0;
  useEffect(() => {
    if (record || over) display.current?.pulse();
  }, [record?.key, over]); // eslint-disable-line react-hooks/exhaustive-deps

  const strip = useRef<HTMLDivElement>(null);
  const flying = useFlight(strip, box, groups);

  return (
    <>
      <div ref={sentinel} aria-hidden="true" />
      <div
        ref={stick}
        className="cell-panel pointer-events-none sticky top-[calc(env(safe-area-inset-top)+3.5rem)] z-20 -mx-4 !mt-0 side:top-[env(safe-area-inset-top)] [@media(max-height:500px)]:relative [@media(max-height:500px)]:top-0"
        style={{ height: open + 14 }}
      >
        <div ref={back} className="absolute inset-x-0 top-0 bg-ink" style={{ height: open + 12 }} />
        <div ref={box} className="absolute inset-x-3 top-1.5 overflow-hidden bg-(--cell-display)" style={{ height: open, clipPath: 'inset(0 round 28px)' }}>
          <canvas ref={canvas} aria-hidden="true" className="absolute left-0 top-0 w-full" style={{ height: open }} />
          <div ref={details} className="absolute inset-x-4 bottom-4">
            <div className="mb-1.5 flex justify-between gap-3 text-sm">
              <p role="status" className={`truncate font-semibold ${hot ? 'text-plate-text' : ''}`}>{label}</p>
              <p className="shrink-0 text-muted">{t('{done} di {total} serie', { done, total })}</p>
            </div>
            <div ref={strip} role="img" aria-label={t('{done} di {total} serie', { done, total })} className="flex h-[13px] gap-1.5">
              {groups.map((cells, g) => (
                <div key={g} data-full={(cells.length > 0 && cells.every((c, i) => c && flying !== `${g}|${i}`)) || undefined} className="cell-group" style={{ flexGrow: Math.max(1, cells.length) }}>
                  {cells.map((c, i) => {
                    const air = flying === `${g}|${i}`;
                    return <i key={i} data-state={c && !air ? 'done' : air || (!flying && g === activeGroup && i === activeCell) ? 'now' : undefined} />;
                  })}
                </div>
              ))}
            </div>
          </div>
          <div ref={mini} aria-hidden="true" className="absolute right-[18px] top-0 flex flex-col justify-center text-right text-sm leading-tight opacity-0" style={{ height: CLOSED }}>
            <b className={`truncate font-semibold ${hot ? 'text-plate-text' : ''}`}>{record ? t('Nuovo record') : showLoad ? short : left === 0 ? t('Recupero finito') : label}</b>
            <span className="truncate text-muted">{exerciseName}</span>
          </div>
        </div>
      </div>
    </>
  );
});

/** Secondi che mancano, aggiornati allo scoccare di ogni secondo e quando l'app torna in vista. */
function useCountdown(rest: { endAt: number } | null) {
  const endAt = rest?.endAt ?? 0;
  const [now, setNow] = useState(Date.now());
  useLayoutEffect(() => {
    if (!endAt) return;
    let timer: ReturnType<typeof setTimeout>;
    const beat = () => {
      clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      if (time < endAt) timer = setTimeout(beat, (((endAt - time) % 1000) || 1000) + 2);
    };
    beat();
    const onVisible = () => { if (document.visibilityState === 'visible') beat(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [endAt]);
  return Math.max(0, Math.ceil((endAt - now) / 1000));
}

interface FoldParts {
  open: number;
  sentinel: HTMLElement; stick: HTMLElement; box: HTMLElement; back: HTMLElement; details: HTMLElement; mini: HTMLElement;
  onFold: (fold: number) => void;
}

/** Il riquadro si restringe con lo scorrimento e non resta mai a metà. */
function foldOnScroll({ open, sentinel, stick, box, back, details, mini, onFold }: FoldParts) {
  const travel = open - CLOSED;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  let fold = -1;
  let finger = false;
  let movedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const top = () => (getComputedStyle(stick).position === 'sticky' ? parseFloat(getComputedStyle(stick).top) || 0 : null);
  let stickyTop = top();
  /** pixel già scorsi da quando il riquadro si è fermato in alto */
  const past = () => (stickyTop === null ? 0 : stickyTop - sentinel.getBoundingClientRect().top);
  const update = () => {
    stickyTop = top();
    paint();
  };
  const paint = () => {
    // sezione non aperta: le misure sarebbero tutte zero
    if (!stick.offsetParent) return;
    const next = clamp(past() / travel);
    if (next === fold) return;
    fold = next;
    const height = open - travel * fold;
    box.style.clipPath = `inset(0 0 ${open - height}px round ${28 - 6 * fold}px)`;
    back.style.height = `${height + 12}px`;
    details.style.opacity = String(clamp(1 - fold * 4.5));
    const m = clamp((fold - 0.74) / 0.24);
    mini.style.opacity = String(m);
    mini.style.transform = `translateY(${(1 - m) * 8}px)`;
    onFold(fold);
  };
  const onScroll = () => {
    movedAt = performance.now();
    paint();
  };
  const settle = () => {
    if (!stick.offsetParent || finger || fold <= 0 || fold >= 1 || document.activeElement?.matches('input, textarea')) return;
    const by = (fold > 0.45 ? travel : 0) - past();
    const room = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
    if (Math.abs(by) > 1 && by <= room) window.scrollBy({ top: by, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  const down = () => { finger = true; };
  const up = () => {
    finger = false;
    clearTimeout(timer);
    timer = setTimeout(() => { if (performance.now() - movedAt > 90) settle(); }, 100);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scrollend', settle);
  window.addEventListener('touchstart', down, { passive: true });
  window.addEventListener('touchend', up, { passive: true });
  window.addEventListener('touchcancel', up, { passive: true });
  return {
    update,
    stop: () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('scrollend', settle);
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchend', up);
      window.removeEventListener('touchcancel', up);
    }
  };
}

const DOT = 18;

/** Serie appena fatta: una casella parte dal suo pulsante e va al suo posto nella scheda. Restituisce quella in volo. */
function useFlight(strip: React.RefObject<HTMLDivElement | null>, box: React.RefObject<HTMLDivElement | null>, groups: boolean[][]) {
  const [flying, setFlying] = useState<string | null>(null);
  const before = useRef(groups);
  useLayoutEffect(() => {
    const old = before.current;
    before.current = groups;
    if (old.length !== groups.length) return;
    const fresh = groups.flatMap((cells, g) => (old[g].length === cells.length ? cells.flatMap((c, i) => (c && !old[g][i] ? [[g, i] as const] : [])) : []));
    if (fresh.length !== 1 || reducedMotion()) return;
    const [g, i] = fresh[0];
    const cell = strip.current?.children[g]?.children[i];
    const from = document.querySelector(`[data-set-tab="${i}"]`)?.getBoundingClientRect();
    const to = cell?.getBoundingClientRect();
    // riquadro ristretto o pulsante fuori vista: niente volo
    const edge = box.current?.getBoundingClientRect().bottom ?? 0;
    if (!cell || !from || !to || from.top < edge || from.bottom > window.innerHeight - 140) return;
    const dot = document.createElement('div');
    dot.className = 'cell-fly';
    document.body.append(dot);
    const x0 = from.left + from.width / 2 - DOT / 2;
    const y0 = from.top - 2;
    const x1 = to.left + to.width / 2 - DOT / 2;
    const y1 = to.top + to.height / 2 - DOT / 2;
    const mix = (a: number, b: number, k: number) => a + (b - a) * k;
    const frames = Array.from({ length: 25 }, (_, n) => {
      const k = n / 24;
      const x = k * k * (3 - 2 * k);
      const y = k * k * (0.35 + 0.65 * k);
      const grow = Math.min(1, k * 5);
      return { transform: `translate(${mix(x0, x1, x)}px,${mix(y0, y1, y)}px) scale(${mix(1, to.width / DOT, x) * grow},${mix(1, to.height / DOT, x) * grow})` };
    });
    const run = animate(dot, frames, { duration: 300, fill: 'both' });
    if (!run) {
      dot.remove();
      return;
    }
    const id = `${g}|${i}`;
    setFlying(id);
    const land = () => {
      dot.remove();
      setFlying((f) => (f === id ? null : f));
      animateSpring(cell, [{ transform: 'scale(1.7)' }, { transform: 'none' }], 'fast');
      if (groups[g].every(Boolean)) animateSpring(cell.parentElement, [{ transform: 'scaleY(1.35)' }, { transform: 'none' }], 'fast', { delay: 120 });
    };
    run.onfinish = land;
    run.oncancel = land;
  }, [groups, strip, box]);
  return flying;
}
