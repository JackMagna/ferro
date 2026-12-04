import { useState } from 'react';
import { Copy } from '../ui/icons';
import { formatDate } from '../../lib/ids';
import { t } from '../../lib/i18n';

interface Props {
  exerciseName: string;
  /** nota scritta l'ultima volta su questo esercizio */
  lastNote: { text: string; date: string } | null;
  value: string;
  onChange: (text: string) => void;
}

/**
 * Nota dell'esercizio: quella della volta scorsa (sedile al 4, presa larga, spalla dolorante…) in vista,
 * con «Usa anche oggi» per copiarla; sotto, la nota di oggi.
 */
export function ExerciseNote({ exerciseName, lastNote, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const editing = open || value.trim() !== '';
  const copied = !!lastNote && value.trim() === lastNote.text;

  return (
    <div className="space-y-2">
      {lastNote && !copied && (
        <div className="flex items-start gap-2 rounded-xl border border-line bg-raised/40 p-3">
          <p className="min-w-0 flex-1 text-[15px]">
            <span className="block text-sm text-muted">{t('Nota del {date}', { date: formatDate(lastNote.date) })}</span>
            <span className="whitespace-pre-line text-chalk/90">{lastNote.text}</span>
          </p>
          <button
            type="button"
            onClick={() => { onChange(value.trim() ? `${value.trim()}\n${lastNote.text}` : lastNote.text); setOpen(true); }}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-plate hover:bg-raised"
            aria-label={t('Usa anche oggi la nota del {date}', { date: formatDate(lastNote.date) })}
          >
            <Copy className="h-4 w-4" /> {t('Usa anche oggi')}
          </button>
        </div>
      )}
      {editing ? (
        <label className="block">
          <span className="text-sm text-muted">{t('Nota di oggi')}</span>
          <textarea
            className="field mt-1"
            rows={2}
            value={value}
            autoFocus={open && !value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => setOpen(false)}
            placeholder={t('Es. sedile al 4, presa larga')}
            aria-label={t('Nota di oggi su {name}', { name: exerciseName })}
          />
        </label>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="h-11 text-sm font-semibold text-muted hover:text-chalk">
          {t('+ Nota')}
        </button>
      )}
    </div>
  );
}
