import { useEffect, useRef, useState } from 'react';
import { Download, Pencil, Plus, Upload } from '../ui/icons';
import type { User } from 'firebase/auth';
import type { WorkoutProgram } from '../../types';
import { DEFAULT_PROGRAM } from '../../data/defaultProgram';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { ProgramView } from './ProgramView';
import { ProgramEditor } from './ProgramEditor';
import { SheetsPanel } from './SheetsPanel';
import { CoachSheetImport } from './CoachSheetImport';
import { LessonsPanel } from '../lessons/TodayLessons';
import { useToast } from '../ui/Toast';
import type { CoachWatch } from '../../hooks/useCoachSheetWatch';
import { t } from '../../lib/i18n';
import { blankProgram, parseProgramFile, programFile } from '../../lib/programFile';
import { downloadText } from '../../lib/download';
import { isAndroidApp } from '../../services/healthConnect';
import type { CoachLink } from '../../lib/coachLink';

interface Props {
  user: User | null;
  program: WorkoutProgram;
  spreadsheetId: string;
  onSaveProgram: (p: WorkoutProgram) => void;
  onSetSpreadsheetId: (id: string) => void;
  sync: { pendingCount: number; syncing: boolean; syncNow: (interactive: boolean) => Promise<void> };
  coachWatch: CoachWatch;
  onLogin: () => void;
  startEditing?: boolean;
  onEditingConsumed?: () => void;
  /** la scheda messa da parte quando se n'è usata una preparata da un assistente */
  previousProgram?: WorkoutProgram | null;
  onRestorePrevious?: () => void;
  /** Link della scheda mandato dal coach: apre subito la lettura del foglio. */
  coachLink?: CoachLink | null;
  onCoachLinkDone?: () => void;
}

export function ProgramScreen(props: Props) {
  const { program } = props;
  const toast = useToast();
  const [dayId, setDayId] = useState(program.days[0]?.id ?? '');
  const [draft, setDraft] = useState<WorkoutProgram | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (props.coachLink) setImportOpen(true);
  }, [props.coachLink]);

  const startBlank = () => {
    if (program.days.some((d) => d.exercises.length) && !window.confirm(t('Iniziare una scheda nuova da zero? Quella attuale resta finché non salvi; gli allenamenti già fatti restano comunque.'))) return;
    const blank = blankProgram();
    setDraft(blank);
    setDayId(blank.days[0].id);
  };
  const exportProgram = () => void downloadText(`ferro-scheda-${(program.title || 'mia').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.json`, programFile(program), 'application/json');
  const importProgram = async (file: File) => {
    let next: WorkoutProgram | null = null;
    try { next = parseProgramFile(JSON.parse(await file.text())); } catch { next = null; }
    if (!next) return toast(t('Questo file non è una scheda di Ferro.'), 'error');
    setDraft(next);
    setDayId(next.days[0]?.id ?? '');
    toast(t('Scheda caricata: controllala e salva.'));
  };

  useEffect(() => {
    if (props.startEditing) {
      setDraft(structuredClone(program));
      props.onEditingConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.startEditing]);

  const shown = draft ?? program;
  const day = shown.days.find((d) => d.id === dayId) ?? shown.days[0];

  const save = () => {
    if (!draft) return;
    const cleaned: WorkoutProgram = {
      ...draft,
      guidelines: { ...draft.guidelines, modalitaEsecuzione: draft.guidelines.modalitaEsecuzione.map((s) => s.trim()).filter(Boolean) }
    };
    props.onSaveProgram(cleaned);
    setDraft(null);
    toast(t('Scheda salvata'));
  };

  const reset = () => {
    if (window.confirm(t('Sostituire la scheda con quella di esempio? Gli allenamenti già salvati restano.'))) {
      setDraft(structuredClone(DEFAULT_PROGRAM));
      setDayId(DEFAULT_PROGRAM.days[0].id);
    }
  };

  return (
    <div className={`space-y-6 ${draft ? 'pb-40 side:pb-24' : ''}`}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">{shown.title || t('Scheda')}</h1>
          <p className="text-[15px] text-muted">
            {[[shown.athlete, shown.trainer && t('con {name}', { name: shown.trainer })].filter(Boolean).join(' '), t('{n} settimane', { n: shown.totalWeeks })].filter(Boolean).join(' · ')}
          </p>
        </div>
        {!draft && (
          <div className="flex flex-wrap gap-2">
            <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setDraft(structuredClone(program))}>{t('Modifica scheda')}</Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={startBlank}>{t('Crea da zero')}</Button>
            <Button variant="ghost" icon={<Download className="h-4 w-4" />} onClick={exportProgram}>{t('Esporta')}</Button>
            <Button variant="ghost" icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>{t('Importa')}</Button>
            <input
              ref={fileRef}
              type="file"
              // nell'app Android il selettore non riconosce sempre i .json
              accept={isAndroidApp() ? undefined : 'application/json,.json'}
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importProgram(f); }}
            />
          </div>
        )}
      </header>

      {shown.days.length > 0 && (
        <Segmented label={t('Giorno')} value={day?.id ?? ''} onChange={setDayId} options={shown.days.map((d) => ({ value: d.id, label: d.title || t('Senza nome') }))} />
      )}

      {draft ? (
        <ProgramEditor value={draft} onChange={setDraft} dayId={day?.id ?? ''} onSelectDay={setDayId} />
      ) : day ? (
        <>
          {day.subtitle && <p className="-mt-3 text-[15px] text-muted">{day.subtitle}</p>}
          <ProgramView program={program} day={day} />
          {(program.guidelines.modalitaEsecuzione.length > 0 || program.guidelines.progressione || program.guidelines.cedimento) && (
            <section className="card grid gap-4 p-4 sm:p-5 md:grid-cols-3">
              <div>
                <h2 className="font-display text-lg font-semibold">{t('Esecuzione')}</h2>
                <ul className="mt-1 space-y-1 text-[15px] text-chalk/85">{program.guidelines.modalitaEsecuzione.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold">{t('Progressione')}</h2>
                <p className="mt-1 text-[15px] text-chalk/85">{program.guidelines.progressione}</p>
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold">{t('Cedimento')}</h2>
                <p className="mt-1 text-[15px] text-chalk/85">{program.guidelines.cedimento}</p>
              </div>
            </section>
          )}
        </>
      ) : null}

      {!draft && (
        <SheetsPanel
          user={props.user}
          program={program}
          spreadsheetId={props.spreadsheetId}
          onSetSpreadsheetId={props.onSetSpreadsheetId}
          onToggleAnnotate={(on) => program.source && props.onSaveProgram({ ...program, source: { ...program.source, annotate: on } })}
          onOpenImport={() => setImportOpen(true)}
          sync={props.sync}
          coachWatch={props.coachWatch}
          onLogin={props.onLogin}
        />
      )}

      {!draft && props.previousProgram && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4">
          <p className="min-w-0 flex-1 text-[15px]">
            <span className="block text-sm text-muted">{t('Scheda messa da parte')}</span>
            <span className="block break-words font-semibold">{props.previousProgram.title || t('Senza nome')}</span>
          </p>
          <Button onClick={() => window.confirm(t('Riprendere questa scheda? Quella attuale viene messa da parte al suo posto.')) && props.onRestorePrevious?.()}>{t('Riprendi')}</Button>
        </section>
      )}

      {!draft && <LessonsPanel />}

      <CoachSheetImport
        open={importOpen}
        onClose={() => { setImportOpen(false); props.onCoachLinkDone?.(); }}
        currentProgram={program}
        coachLink={props.coachLink}
        currentSpreadsheetId={props.spreadsheetId}
        onImport={(next, id) => {
          props.onSetSpreadsheetId(id);
          props.onSaveProgram(next);
          setDayId(next.days[0]?.id ?? '');
          toast(t('Scheda del coach importata'));
        }}
      />

      {draft && (
        <div className="px-safe dual-fixed-right fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4rem)] z-30 border-t border-line bg-ink/95 backdrop-blur side:bottom-0 side:left-56 side:pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6 lg:px-8">
            <Button variant="ghost" onClick={reset}>{t('Ripristina scheda iniziale')}</Button>
            <span className="flex-1" />
            <Button onClick={() => setDraft(null)}>{t('Annulla')}</Button>
            <Button variant="primary" onClick={save}>{t('Salva modifiche')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
