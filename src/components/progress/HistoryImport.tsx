import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Upload } from '../ui/icons';
import type { WorkoutProgram, WorkoutSession } from '../../types';
import { buildSessions, exerciseNames, ImportError, parseHistoryCsv, SOURCE_NAMES, type ParsedHistory, type WeightUnit } from '../../lib/workoutImport';
import { autoTarget, keepName, loadImportChoices, saveImportChoice, savedChoice, targetForLibrary, type ImportTarget, type TargetContext } from '../../lib/importMatch';
import { filterLibrary, loadLibrary, type LibraryExercise } from '../../lib/exerciseLibrary';
import { guidesAvailable, loadGuides, type GuideBook } from '../../lib/exerciseGuides';
import { formatDate } from '../../lib/ids';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { locale, t } from '../../lib/i18n';

interface Props {
  program: WorkoutProgram;
  sessions: WorkoutSession[];
  onImport: (list: WorkoutSession[]) => Promise<void>;
  onDeleteImported: (ids: string[]) => Promise<void>;
  onClose: () => void;
}

const fmtInt = (n: number) => n.toLocaleString(locale);

/** Storico da Strong o Hevy: file CSV, anteprima, collegamento degli esercizi, import. */
export function HistoryImport({ program, sessions, onImport, onDeleteImported, onClose }: Props) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [unit, setUnit] = useState<WeightUnit>('kg');
  const [warmups, setWarmups] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [library, setLibrary] = useState<LibraryExercise[] | null>(null);
  const [guides, setGuides] = useState<GuideBook | null>(null);
  const [choices, setChoices] = useState<Record<string, ImportTarget>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  // libreria e catalogo servono solo per collegare gli esercizi: senza rete si importa lo stesso, con i nomi del file
  useEffect(() => {
    loadLibrary().then(setLibrary).catch(() => setLibrary([]));
    if (guidesAvailable) loadGuides().then(setGuides).catch(() => setGuides(null));
  }, []);

  const parsed = useMemo<{ history: ParsedHistory | null; error?: string }>(() => {
    if (!text) return { history: null };
    try {
      return { history: parseHistoryCsv(text, unit) };
    } catch (err) {
      return { history: null, error: err instanceof ImportError ? err.message : t('Non riesco a leggere il file.') };
    }
  }, [text, unit]);
  const history = parsed.history;

  const ctx = useMemo<TargetContext>(() => ({
    program,
    library: library ?? [],
    catalogName: (id) => guides?.guides.find((g) => g.libraryIds.includes(id))?.name ?? (guidesAvailable ? undefined : library?.find((e) => e.id === id)?.name)
  }), [program, library, guides]);

  const names = useMemo(() => (history ? exerciseNames(history) : []), [history]);
  const saved = useMemo(() => loadImportChoices(), []);
  const targets = useMemo(() => {
    const out: Record<string, ImportTarget> = {};
    for (const { name } of names) out[name] = choices[name] ?? savedChoice(saved, name) ?? autoTarget(name, ctx);
    return out;
  }, [names, choices, saved, ctx]);

  const result = useMemo(() => (history ? buildSessions(history, (n) => targets[n] ?? keepName(n), sessions, { warmups }) : null), [history, targets, sessions, warmups]);
  const totalSets = result?.sessions.reduce((n, s) => n + s.sets.length, 0) ?? 0;
  const hasWarmups = !!history?.workouts.some((w) => w.exercises.some((e) => e.sets.some((s) => s.kind === 'warmup')));
  const unknown = names.filter((n) => targets[n.name]?.kind === 'nome').length;
  const imported = sessions.filter((s) => s.importedFrom);
  const first = history?.workouts[0];
  const last = history?.workouts[history.workouts.length - 1];
  // prima gli esercizi da controllare, poi i più usati
  const ordered = [...names].sort((a, b) => Number(targets[b.name]?.kind === 'nome') - Number(targets[a.name]?.kind === 'nome'));

  const choose = (name: string, target: ImportTarget) => {
    setChoices((c) => ({ ...c, [name]: target }));
    saveImportChoice(name, target);
  };

  const run = async () => {
    if (!result?.sessions.length) return;
    setBusy(true);
    try {
      await onImport(result.sessions);
    } catch {
      setError(t('Import non riuscito: riprova tra poco.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {!history && (
        <>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>{t('In Strong: Profilo → Impostazioni → Esporta allenamenti. In Hevy: Profilo → Impostazioni → Esporta e importa dati → Esporta allenamenti.')}</li>
            <li>{t('Salva il file CSV sul telefono (o invialo a te stesso) e sceglilo qui.')}</li>
            <li>{t('Controlla come Ferro ha collegato gli esercizi, poi importa.')}</li>
          </ol>
          <p className="rounded-xl bg-plate-soft p-2 text-sm">{t('Il file resta sul tuo dispositivo: Ferro legge solo date, esercizi e serie. Gli allenamenti importati non cambiano la tua scheda né i giorni da fare.')}</p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>{t('Scegli il file CSV')}</Button>
        {fileName && <span className="min-w-0 truncate text-sm text-muted">{fileName}</span>}
        <input
          ref={fileRef} type="file" accept=".csv,text/csv,text/comma-separated-values,text/plain" className="sr-only" aria-label={t('File CSV di Strong o Hevy')}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setError('');
            setChoices({});
            setFileName(f.name);
            setText(await f.text());
          }}
        />
      </div>
      {(parsed.error || error) && <p role="alert" className="text-sm text-stop">{parsed.error || error}</p>}

      {history && history.workouts.length === 0 && <p role="alert" className="text-sm text-stop">{t('Nel file non ci sono allenamenti con serie fatte.')}</p>}

      {history && first && last && result && (
        <section aria-label={t('Anteprima')} className="space-y-4">
          <div className="rounded-xl border border-line p-3">
            <h3 className="font-display text-lg font-semibold">{t('File di {app}', { app: SOURCE_NAMES[history.source] })}</h3>
            <p className="text-[15px]">
              {t('{n} allenamenti dal {from} al {to}', { n: fmtInt(history.workouts.length), from: formatDate(isoDay(first.start), { day: 'numeric', month: 'short', year: 'numeric' }), to: formatDate(isoDay(last.start), { day: 'numeric', month: 'short', year: 'numeric' }) })}
            </p>
            {result.duplicates > 0 && <p className="text-sm text-muted">{result.duplicates === 1 ? t('1 allenamento è già in Ferro: lo salto.') : t('{n} allenamenti sono già in Ferro: li salto.', { n: fmtInt(result.duplicates) })}</p>}
            {history.badRows > 0 && <p className="text-sm text-muted">{t('{n} righe senza data o esercizio, saltate.', { n: fmtInt(history.badRows) })}</p>}
          </div>

          {history.needsUnit && (
            <div className="space-y-2">
              <p className="text-[15px]">{t('Strong non scrive l’unità nel file: in che unità registravi i pesi?')}</p>
              <Segmented label={t('Unità dei pesi')} value={unit} onChange={setUnit} options={[{ value: 'kg', label: t('Chilogrammi') }, { value: 'lb', label: t('Libbre') }]} />
              {unit === 'lb' && <p className="text-sm text-muted">{t('Le libbre diventano kg e le distanze in miglia diventano km.')}</p>}
            </div>
          )}
          {hasWarmups && (
            <label className="flex items-start gap-3 rounded-xl bg-ink p-3 text-[15px]">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-plate" checked={warmups} onChange={(e) => setWarmups(e.target.checked)} />
              <span>{t('Importa anche le serie di riscaldamento')}<span className="block text-sm text-muted">{t('Di solito no: abbassano volume e medie senza dire niente sui progressi.')}</span></span>
            </label>
          )}

          <div className="space-y-2">
            <h3 className="font-display text-lg font-semibold">{t('Esercizi')}</h3>
            <p className="text-sm text-muted">
              {library === null ? t('Preparo il catalogo degli esercizi…') : unknown === 0 ? t('Tutti gli esercizi sono collegati. Puoi cambiare ogni collegamento.') : unknown === 1 ? t('1 esercizio non è nel catalogo: scegli tu, oppure resta con il suo nome.') : t('{n} esercizi non sono nel catalogo: scegli tu, oppure restano con il loro nome.', { n: unknown })}
            </p>
            <ul className="divide-y divide-line/60 rounded-xl border border-line">
              {ordered.map(({ name, sets }) => (
                <ExerciseRow key={name} name={name} sets={sets} target={targets[name] ?? keepName(name)} program={program} library={library ?? []} ctx={ctx} onChoose={(tg) => choose(name, tg)} />
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button onClick={onClose}>{t('Annulla')}</Button>
            <Button variant="primary" disabled={busy || !result.sessions.length} onClick={() => void run()}>
              {busy ? t('Importo…') : result.sessions.length === 1 ? t('Importa 1 allenamento') : t('Importa {n} allenamenti ({s} serie)', { n: fmtInt(result.sessions.length), s: fmtInt(totalSets) })}
            </Button>
          </div>
        </section>
      )}

      {imported.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-sm text-muted">
          <span>{t('In Ferro ci sono {n} allenamenti importati.', { n: fmtInt(imported.length) })}</span>
          <Button size="sm" variant="danger" disabled={busy} onClick={async () => {
            if (!window.confirm(t('Eliminare tutti gli allenamenti importati da Strong e Hevy? Quelli registrati con Ferro restano.'))) return;
            setBusy(true);
            try { await onDeleteImported(imported.map((s) => s.id)); } finally { setBusy(false); }
          }}>{t('Elimina lo storico importato')}</Button>
        </div>
      )}
    </div>
  );
}

const isoDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const kindLabel = (k: ImportTarget['kind']) => (k === 'scheda' ? t('Scheda') : k === 'catalogo' ? t('Catalogo') : t('Nuovo'));

interface RowProps {
  name: string;
  sets: number;
  target: ImportTarget;
  program: WorkoutProgram;
  library: LibraryExercise[];
  ctx: TargetContext;
  onChoose: (t: ImportTarget) => void;
}

/** Un esercizio del file: dove finisce, con la scelta tra scheda, catalogo, nome del file o ricerca nella libreria. */
function ExerciseRow({ name, sets, target, program, library, ctx, onChoose }: RowProps) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const auto = useMemo(() => autoTarget(name, ctx), [name, ctx]);
  const results = useMemo(() => (searching && query.trim().length >= 2 ? filterLibrary(library, { query }).slice(0, 6) : []), [searching, query, library]);
  const value = target.kind === 'nome' ? 'n' : target.kind === 'scheda' ? `p:${target.exerciseId}` : `c:${target.libraryId}`;
  const catalogOption = target.kind === 'catalogo' ? target : auto.kind === 'catalogo' ? auto : null;
  const programIds = new Set(program.days.flatMap((d) => d.exercises.map((e) => e.id)));

  return (
    <li className="space-y-2 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-medium">{name} <span className="font-normal text-muted">· {t('{n} serie', { n: sets })}</span></p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${target.kind === 'nome' ? 'bg-plate-soft text-chalk' : 'bg-ink text-muted'}`}>{kindLabel(target.kind)}</span>
      </div>
      <label className="block">
        <span className="sr-only">{t('Collega {nome} a', { nome: name })}</span>
        <select
          className="field"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 's') { setSearching(true); return; }
            setSearching(false);
            if (v === 'n') onChoose(keepName(name));
            else if (v.startsWith('p:')) {
              const ex = program.days.flatMap((d) => d.exercises).find((x) => x.id === v.slice(2));
              if (ex) onChoose({ kind: 'scheda', exerciseId: ex.id, exerciseName: ex.name, libraryId: ex.libraryId });
            } else if (v.startsWith('c:')) onChoose(targetForLibrary(ctx, v.slice(2), name));
          }}
        >
          {catalogOption?.libraryId && <option value={`c:${catalogOption.libraryId}`}>{t('Catalogo: {nome}', { nome: catalogOption.exerciseName })}</option>}
          <option value="n">{t('Tieni il nome «{nome}»', { nome: name })}</option>
          {program.days.map((d) => (
            <optgroup key={d.id} label={t('Scheda: {giorno}', { giorno: d.title })}>
              {d.exercises.map((e) => <option key={e.id} value={`p:${e.id}`}>{e.name}</option>)}
            </optgroup>
          ))}
          {target.kind === 'scheda' && !programIds.has(target.exerciseId) && <option value={value}>{target.exerciseName}</option>}
          <option value="s">{t('Cerca nella libreria…')}</option>
        </select>
      </label>
      {searching && (
        <div className="space-y-2">
          <label className="relative block">
            <span className="sr-only">{t('Cerca nella libreria')}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input autoFocus className="field pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Nome in inglese o muscolo, es. «row»')} />
          </label>
          {results.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {results.map((e) => (
                <li key={e.id}>
                  <Button size="sm" onClick={() => { onChoose(targetForLibrary(ctx, e.id, name)); setSearching(false); setQuery(''); }}>{ctx.catalogName?.(e.id) ?? e.name}</Button>
                </li>
              ))}
            </ul>
          )}
          {query.trim().length >= 2 && results.length === 0 && <p className="text-sm text-muted">{t('Nessun esercizio trovato.')}</p>}
        </div>
      )}
    </li>
  );
}
