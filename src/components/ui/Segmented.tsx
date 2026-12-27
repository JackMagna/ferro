import { useLayoutEffect, useRef } from 'react';
import { useReveal } from '../../hooks/useReveal';
import { haptic } from '../../services/haptics';

interface Option<T extends string | number> { value: T; label: string }

export function Segmented<T extends string | number>({
  options, value, onChange, label, className = ''
}: { options: Option<T>[]; value: T; onChange: (v: T) => void; label: string; className?: string }) {
  const row = useReveal<HTMLDivElement>('[aria-checked="true"]', value);
  const pill = useRef<HTMLSpanElement>(null);
  // La pastiglia scivola sotto la voce scelta; si rimisura se cambiano larghezza, testi o carattere
  useLayoutEffect(() => {
    const list = row.current;
    const mark = pill.current;
    if (!list || !mark) return;
    const place = () => {
      const el = list.querySelector<HTMLElement>('[aria-checked="true"]');
      mark.style.opacity = el ? '1' : '0';
      if (!el || !el.offsetWidth) return;
      mark.style.width = `${el.offsetWidth}px`;
      mark.style.transform = `translateX(${el.offsetLeft}px)`;
      // la prima volta compare al suo posto, senza viaggio
      if (!mark.dataset.placed) requestAnimationFrame(() => { mark.dataset.placed = '1'; });
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(place);
    list.querySelectorAll('button').forEach((b) => watch.observe(b));
    return () => watch.disconnect();
  }, [row, value, options.length]);
  return (
    <div ref={row} role="radiogroup" aria-label={label} className={`segmented no-scrollbar relative flex gap-1 overflow-x-auto rounded-xl bg-ink p-1 ${className}`}>
      <span ref={pill} aria-hidden="true" className="segmented-pill absolute bottom-1 left-0 top-1 rounded-lg bg-chalk opacity-0" />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => { if (!active) haptic('tick', 0.4); onChange(o.value); }}
            className={`relative h-9 min-w-9 shrink-0 rounded-lg px-3 text-sm font-semibold transition-colors duration-200 ${active ? 'text-ink' : 'text-muted hover:text-chalk'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
