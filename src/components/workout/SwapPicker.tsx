import { useEffect, useMemo, useState } from 'react';
import { Search } from '../ui/icons';
import { normalize, type LibraryExercise, type LibraryMuscle } from '../../lib/exerciseLibrary';
import { sameMuscle, withGuides } from '../../lib/swapByMuscle';
import { guidesAvailable, loadGuides, type ExerciseGuide } from '../../lib/exerciseGuides';
import { suggestLibraryId } from '../../lib/exerciseMatch';
import { BodyPicker } from '../exercise/BodyPicker';
import type { ProgramDay } from '../../types';
import { Sheet } from '../ui/Sheet';
import { t } from '../../lib/i18n';

export interface SwapOption {
  /** id con cui salvare le serie: quello dell'esercizio nella scheda, se c'è */
  id?: string;
  name: string;
  libraryId?: string;
  /** dove compare: «Giorno B», «Fatto il 12 nov» */
  hint?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** esercizio della scheda da sostituire */
  original: string;
  /** suo esercizio nella libreria: dà il muscolo da cui partire */
  originalId?: string;
  /** giorno in corso: i suoi esercizi non si propongono */
  day: ProgramDay;
  library: LibraryExercise[];
  options: SwapOption[];
  onPick: (o: SwapOption) => void;
}

/**
 * Sostituzione al volo (macchina occupata, dolore…): si sceglie un esercizio della scheda o già fatto,
 * oppure se ne scrive il nome. Le serie si salvano con il nuovo esercizio, la scheda non cambia.
 */
export function SwapPicker({ open, onClose, original, originalId, day, library, options: current, onPick }: Props) {
  const [query, setQuery] = useState('');
  // l'elenco non cambia mentre il pannello è aperto: la schermata sotto si ridisegna a ogni battito o recupero
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const options = useMemo(() => current, [open, original]);
  const [picked, setPicked] = useState<LibraryMuscle[] | null>(null);
  const [guides, setGuides] = useState<ExerciseGuide[]>([]);
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setPicked(null);
    loadGuides().then((b) => setGuides(b.guides)).catch(() => { /* restano gli esercizi della scheda e quelli già fatti */ });
  }, [open]);

  // si parte dal muscolo principale dell'esercizio da sostituire; la figura lo cambia
  const own = useMemo(() => {
    const id = originalId ?? (library.length ? suggestLibraryId(original, library) : undefined);
    return library.find((e) => e.id === id)?.primaryMuscles.slice(0, 1) ?? [];
  }, [library, original, originalId]);
  const muscles = picked ?? own;
  const all = useMemo(() => (open ? withGuides(options, guides, library, [{ name: original, libraryId: originalId }, ...day.exercises], guidesAvailable) : []), [open, options, guides, library, original, originalId, day]);

  const q = normalize(query);
  const shown = useMemo(() => (q ? all.filter((o) => normalize(o.name).includes(q)) : muscles.length ? sameMuscle(all, muscles, library) : options).slice(0, 30), [all, library, muscles, options, q]);
  const exact = shown.some((o) => normalize(o.name) === q);
  const pick = (o: SwapOption) => { onPick(o); onClose(); };

  return (
    <Sheet open={open} onClose={onClose} title={t('Sostituisci esercizio')}>
      <div className="space-y-3">
        <p className="text-[15px] text-muted">{t('Al posto di')} <span className="text-chalk">{original}</span>{t(', solo per oggi. La scheda non cambia.')}</p>
        <label className="relative block">
          <span className="sr-only">{t('Cerca o scrivi il nome')}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
          <input
            className="field pl-10"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && query.trim()) pick(shown.find((o) => normalize(o.name) === q) ?? { name: query.trim() }); }}
            placeholder={t('Cerca o scrivi il nome')}
            enterKeyHint="done"
          />
        </label>
        {library.length > 0 && !q && <BodyPicker value={muscles} onChange={setPicked} />}
        <ul className="space-y-1.5">
          {query.trim() && !exact && (
            <li>
              <button type="button" onClick={() => pick({ name: query.trim() })} className="flex min-h-12 w-full items-center rounded-xl border border-dashed border-line px-3 text-left font-semibold hover:border-chalk">
                {t('Usa «{name}»', { name: query.trim() })}
              </button>
            </li>
          )}
          {shown.map((o) => (
            <li key={`${o.id ?? ''}|${o.name}`}>
              <button type="button" onClick={() => pick(o)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-left hover:border-chalk">
                <span className="font-medium">{o.name}</span>
                {o.hint && <span className="shrink-0 text-sm text-muted">{o.hint}</span>}
              </button>
            </li>
          ))}
          {!shown.length && !query.trim() && <li className="text-[15px] text-muted">{muscles.length > 0 && <>{t('Nessun esercizio per questo muscolo.')} </>}{t("Scrivi il nome dell'esercizio che fai al suo posto.")}</li>}
        </ul>
      </div>
    </Sheet>
  );
}
