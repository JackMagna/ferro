import { useEffect, useMemo, useState } from 'react';
import { Search } from '../ui/icons';
import { normalize } from '../../lib/exerciseLibrary';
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
  options: SwapOption[];
  onPick: (o: SwapOption) => void;
}

/**
 * Sostituzione al volo (macchina occupata, dolore…): si sceglie un esercizio della scheda o già fatto,
 * oppure se ne scrive il nome. Le serie si salvano con il nuovo esercizio, la scheda non cambia.
 */
export function SwapPicker({ open, onClose, original, options, onPick }: Props) {
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const q = normalize(query);
  const shown = useMemo(() => (q ? options.filter((o) => normalize(o.name).includes(q)) : options).slice(0, 30), [options, q]);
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
          {!shown.length && !query.trim() && <li className="text-[15px] text-muted">{t("Scrivi il nome dell'esercizio che fai al suo posto.")}</li>}
        </ul>
      </div>
    </Sheet>
  );
}
