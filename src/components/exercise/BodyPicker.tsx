import { useState, type MouseEvent } from 'react';
import { bodyToLibrary, muscleLabel, type LibraryMuscle } from '../../lib/exerciseLibrary';
import { t } from '../../lib/i18n';
import { ChevronDown, UserRound } from '../ui/icons';
import { MuscleMap } from './MuscleMap';

/** Un dito copre più di un muscolo piccolo: se il tocco cade appena fuori, vale il muscolo più vicino. */
function snapToMuscle(e: MouseEvent<HTMLDivElement>) {
  if ((e.target as Element).tagName === 'polygon') return;
  for (const r of [6, 12, 18]) {
    for (let a = 0; a < 8; a++) {
      const el = document.elementFromPoint(e.clientX + r * Math.cos((a * Math.PI) / 4), e.clientY + r * Math.sin((a * Math.PI) / 4));
      if (el?.tagName !== 'polygon' || !e.currentTarget.contains(el)) continue;
      el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      return;
    }
  }
}

interface Props {
  /** muscoli scelti: di solito uno, due dove la figura non li distingue (dorsali e dorso centrale) */
  value: LibraryMuscle[];
  onChange: (muscles: LibraryMuscle[]) => void;
}

/** Figura da toccare per scegliere un muscolo; un secondo tocco sullo stesso muscolo toglie la scelta. */
export function BodyPicker({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const pick = (part: string) => {
    const next = bodyToLibrary(part);
    if (!next.length) return;
    const remove = next.some((m) => value.includes(m));
    onChange(remove ? [] : next);
    // scelto il muscolo la figura si chiude: sui telefoni piccoli copriva i risultati
    if (!remove) setOpen(false);
  };
  return (
    <div className="rounded-2xl border border-line">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-12 w-full items-center gap-2 px-3 text-left font-semibold">
        <UserRound className="h-5 w-5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">{value.length ? value.map(muscleLabel).join(', ') : t('Scegli il muscolo sulla figura')}</span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-muted transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3" onClick={snapToMuscle}>
          <MuscleMap primary={value} compact onPick={pick} />
        </div>
      )}
    </div>
  );
}
