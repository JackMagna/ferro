import { useEffect, useRef, useState } from 'react';
import type { WorkoutProgram } from '../../types';
import { findMeasuresTab, listTabs, parseSpreadsheetId, readTab } from '../../services/googleSheets';
import { authErrorMessage, withGoogleToken } from '../../services/firebase';
import { parseCoachSheet, type ParsedSheet } from '../../lib/coachSheet';
import { prepareImported } from '../../lib/coachImport';
import { loadLibrary } from '../../lib/exerciseLibrary';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { t } from '../../lib/i18n';
import { findCoachLink, type CoachLink } from '../../lib/coachLink';
import { readClipboard } from '../../hooks/useCoachLink';

interface Props {
  open: boolean;
  onClose: () => void;
  currentProgram: WorkoutProgram;
  currentSpreadsheetId: string;
  onImport: (program: WorkoutProgram, spreadsheetId: string) => void;
  /** Link mandato dal coach: il foglio è già scritto e, se si può senza chiedere l'accesso, si apre da solo. */
  coachLink?: CoachLink | null;
}

/** Legge la scheda del coach dal foglio Google condiviso e la trasforma in scheda dell'app. */
export function CoachSheetImport({ open, onClose, currentProgram, currentSpreadsheetId, onImport, coachLink }: Props) {
  const [link, setLink] = useState('');
  const [tabs, setTabs] = useState<string[] | null>(null);
  const [tab, setTab] = useState('');
  const [parsed, setParsed] = useState<ParsedSheet | null>(null);
  const [spreadsheetId, setSpreadsheetId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reset = () => { setTabs(null); setParsed(null); setError(''); };
  // si accetta anche il link di Ferro mandato dal coach (…/scheda/?id=…)
  const fromFerroLink = findCoachLink(link);
  const id = fromFerroLink?.sheetId ?? parseSpreadsheetId(link || currentSpreadsheetId);
  const wantedTab = fromFerroLink?.tab;

  const fail = (err: unknown) => setError(authErrorMessage(err));

  const loadTabs = async (interactive = true, sheetId = id, preferred = wantedTab) => {
    reset();
    setBusy(true);
    try {
      const names = await withGoogleToken((t) => listTabs(t, sheetId), interactive);
      if (!names) return;
      setTabs(names);
      setSpreadsheetId(sheetId);
      // la scheda indicata nel link del coach, altrimenti la prima che non è un log dell'app
      setTab((preferred && names.find((n) => n.trim().toLowerCase() === preferred.toLowerCase())) || (names.find((n) => !/^(log carichi|misure)$/i.test(n)) ?? names[0]));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const readSheet = async () => {
    setParsed(null);
    setError('');
    setBusy(true);
    try {
      const rows = await withGoogleToken((t) => readTab(t, spreadsheetId, tab));
      if (!rows) return;
      const result = parseCoachSheet(rows, tab);
      const library = await loadLibrary().catch(() => []);
      const program = prepareImported(result.program, currentProgram, library, { measuresTab: findMeasuresTab(tabs ?? []) });
      setParsed({ ...result, program });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // Link del coach: scrive il link nel campo e, se l'accesso a Google è già valido, apre il foglio da solo
  // (senza accesso valido serve un tocco su «Apri foglio»: la finestra di Google non si apre senza un gesto).
  const usedLink = useRef('');
  useEffect(() => {
    if (!open || !coachLink) return;
    const key = `${coachLink.sheetId}|${coachLink.tab ?? ''}`;
    if (usedLink.current === key) return;
    usedLink.current = key;
    const params = new URLSearchParams({ id: coachLink.sheetId });
    if (coachLink.tab) params.set('tab', coachLink.tab);
    setLink(`https://palestra-kohl.vercel.app/scheda/?${params}`);
    void loadTabs(false, coachLink.sheetId, coachLink.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, coachLink]);

  const paste = async () => {
    const text = (await readClipboard()).trim();
    if (!text) return setError(t('Negli appunti non c’è nessun link. Copia il link che ti ha mandato il coach e riprova.'));
    setLink(text);
    reset();
  };

  const matched = parsed?.program.days.flatMap((d) => d.exercises).filter((e) => e.libraryId).length ?? 0;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Scheda del coach da Google Sheets')}
      size="lg"
      footer={
        parsed && (
          <div className="flex gap-2">
            <Button className="flex-1" onClick={onClose}>{t('Annulla')}</Button>
            <Button className="flex-1" variant="primary" onClick={() => { onImport(parsed.program, spreadsheetId); onClose(); reset(); }}>
              {t('Usa questa scheda')}
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-5 text-[15px]">
        <p className="text-muted">
          {t("Incolla il link del foglio che ti ha condiviso il coach. L'app legge giorni, esercizi e settimane e poi scrive lì i tuoi carichi e le misure.")}{' '}
          {(() => { const [pre, post] = t('Il foglio deve essere condiviso con te come {role}.').split('{role}'); return <>{pre}<strong className="text-chalk">{t('Editor')}</strong>{post}</>; })()}
        </p>

        {coachLink && !tabs && !parsed && (
          <p className="rounded-xl border border-go/40 bg-go/10 p-3 text-sm">{t('Il tuo coach ti ha mandato la scheda: tocca «Apri foglio» e accedi con l’account Google con cui ti ha condiviso il foglio.')}</p>
        )}

        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void loadTabs(); }}>
          <label className="flex-1">
            <span className="sr-only">{t('Link del foglio')}</span>
            <input className="field" value={link} onChange={(e) => { setLink(e.target.value); reset(); }} placeholder={currentSpreadsheetId ? t('Foglio già collegato: lascia vuoto per usarlo') : 'https://docs.google.com/spreadsheets/d/…'} />
          </label>
          {!link && <Button type="button" onClick={() => void paste()}>{t('Incolla')}</Button>}
          <Button type="submit" variant="primary" disabled={busy || !id}>{busy && !tabs ? t('Apro il foglio…') : t('Apri foglio')}</Button>
        </form>

        {tabs && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="flex-1">
              <span className="label">{t("Quale scheda contiene l'allenamento?")}</span>
              <select className="field" value={tab} onChange={(e) => { setTab(e.target.value); setParsed(null); }}>
                {tabs.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <Button variant="primary" disabled={busy} onClick={readSheet}>{busy ? t('Leggo…') : t('Leggi la scheda')}</Button>
          </div>
        )}

        {error && <p role="alert" className="rounded-xl border border-stop/40 bg-stop/10 p-3 text-stop">{error}</p>}

        {parsed && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-ink p-4">
              <p className="font-display text-xl font-semibold">{parsed.program.title}</p>
              <p className="text-muted">
                {[[parsed.program.athlete, parsed.program.trainer && t('con {name}', { name: parsed.program.trainer })].filter(Boolean).join(' '), t('{n} giorni', { n: parsed.program.days.length }), t('{n} esercizi', { n: parsed.exerciseCount }), t('{n} settimane', { n: parsed.program.totalWeeks })].filter(Boolean).join(' · ')}
              </p>
              <p className="mt-1 text-sm text-faint">
                {parsed.program.source?.measuresTab ? t('Scheda delle misure trovata: “{tab}”.', { tab: parsed.program.source.measuresTab }) : t('Non trovo una scheda delle misure nel foglio.')}
              </p>
              <p className="mt-1 text-sm text-faint">{t("{n} esercizi su {total} collegati alla libreria (foto e muscoli). Gli altri li colleghi dopo: apri l'esercizio e scegli tra le proposte.", { n: matched, total: parsed.exerciseCount })}</p>
            </div>
            {parsed.warnings.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-plate/40 bg-plate/10 p-3 text-sm">{parsed.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            )}
            {parsed.program.days.map((d) => (
              <div key={d.id}>
                <h3 className="font-display text-lg font-semibold">{d.title}</h3>
                <ol className="mt-1 space-y-1 text-sm">
                  {d.exercises.map((e) => (
                    <li key={e.id} className="flex flex-wrap justify-between gap-x-3 rounded-lg bg-panel px-3 py-1.5">
                      <span>{e.name}</span>
                      <span className="tabular-nums text-muted">{e.weeks[1] || '—'}{e.libraryId ? '' : ` · ${t('da collegare')}`}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
            <p className="text-sm text-muted">{t('Gli allenamenti già salvati restano. La scheda attuale viene sostituita, ma puoi sempre rileggerla dal foglio.')}</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}
