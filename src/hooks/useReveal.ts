import { useEffect, useRef } from 'react';
import { reducedMotion } from '../lib/motion';

/**
 * Riga che scorre di lato: quando `key` cambia, porta al centro l'elemento attivo (`selector`).
 * Si sposta solo la riga, mai la pagina (scrollIntoView muoverebbe anche quella).
 */
export function useReveal<T extends HTMLElement>(selector: string, key: unknown) {
  const ref = useRef<T>(null);
  const first = useRef(true);
  useEffect(() => {
    const row = ref.current;
    const el = row?.querySelector<HTMLElement>(selector);
    const smooth = !first.current && !reducedMotion();
    first.current = false;
    if (!row || !el || row.scrollWidth <= row.clientWidth) return;
    const r = row.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    void row.scrollBy({ left: e.left - r.left - (r.width - e.width) / 2, behavior: smooth ? 'smooth' : 'auto' });
  }, [selector, key]);
  return ref;
}
